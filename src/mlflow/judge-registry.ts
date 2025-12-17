import { v4 as uuidv4 } from 'uuid';
import { MLflowClient } from './client';

export interface JudgeDefinition {
  id: string;
  name: string;
  version: string;
  description: string;
  prompt: string;
  threshold: number;
  model: string;
  temperature: number;
  metadata: Record<string, unknown>;
  createdAt: number;
  createdBy: string;
  mlflowRunId?: string;
  status: 'active' | 'inactive' | 'testing' | 'deprecated';
  performanceMetrics?: {
    avgLatency: number;
    avgScore: number;
    totalEvaluations: number;
    falsePositiveRate?: number;
    falseNegativeRate?: number;
  };
}

export interface JudgeConfig {
  judgeId: string;
  weight: number;
  enabled: boolean;
  abTestGroup?: string;
}

export interface ABTestConfig {
  name: string;
  judgeA: string;
  judgeB: string;
  trafficSplit: number;
  startTime: number;
  endTime?: number;
  metrics: {
    judgeA: { evaluations: number; avgLatency: number; avgScore: number };
    judgeB: { evaluations: number; avgLatency: number; avgScore: number };
  };
}

export class JudgeRegistry {
  private judges: Map<string, JudgeDefinition[]> = new Map();
  private activeJudges: Map<string, string> = new Map();
  private abTests: Map<string, ABTestConfig> = new Map();
  private mlflowClient: MLflowClient;
  private judgeCache: Map<string, JudgeDefinition> = new Map();
  private cacheExpiry: number = 5 * 60 * 1000;

  constructor(
    mlflowClient: MLflowClient,
    private experimentName: string = 'judge-registry'
  ) {
    this.mlflowClient = mlflowClient;
  }

  async initialize(): Promise<void> {
    try {
      await this.mlflowClient.initialize();
      await this.loadJudgesFromMLflow();
      console.log('✓ Judge registry initialized from MLflow');
    } catch (error) {
      console.warn('⚠ Judge registry initialization failed, using in-memory only:', error);
    }
  }

  async registerJudge(
    name: string,
    description: string,
    prompt: string,
    threshold: number,
    createdBy: string,
    metadata?: Record<string, unknown>
  ): Promise<JudgeDefinition> {
    const existingVersions = this.judges.get(name) || [];
    const version = `v${existingVersions.length + 1}`;

    let mlflowRunId: string | undefined;

    if (this.mlflowClient.isMLflowAvailable()) {
      try {
        const run = await this.mlflowClient.createRun(`judge-${name}-${version}`, {
          'judge.name': name,
          'judge.version': version,
          'judge.type': 'llm',
          'judge.created_by': createdBy
        });

        await this.mlflowClient.logBatch(
          run.run_id,
          undefined,
          [
            { key: 'description', value: description },
            { key: 'prompt', value: prompt },
            { key: 'threshold', value: String(threshold) },
            { key: 'metadata', value: JSON.stringify(metadata || {}) }
          ]
        );

        await this.mlflowClient.setTag(run.run_id, 'judge.status', 'active');
        await this.mlflowClient.endRun(run.run_id);
        mlflowRunId = run.run_id;

        console.log(`✓ Judge ${name} ${version} registered in MLflow`);
      } catch (error) {
        console.warn(`⚠ Failed to register judge in MLflow, continuing in-memory:`, error);
      }
    }

    const judge: JudgeDefinition = {
      id: uuidv4(),
      name,
      version,
      description,
      prompt,
      threshold,
      model: 'claude-sonnet-4-20250514',
      temperature: 0,
      metadata: metadata || {},
      createdAt: Date.now(),
      createdBy,
      mlflowRunId,
      status: 'active'
    };

    existingVersions.push(judge);
    this.judges.set(name, existingVersions);
    this.activeJudges.set(name, judge.id);
    this.judgeCache.set(judge.id, judge);

    await this.logAuditEvent('judge_registered', {
      judgeName: name,
      version,
      createdBy,
      judgeId: judge.id
    });

    return judge;
  }

  async getJudge(name: string, version?: string): Promise<JudgeDefinition | null> {
    const versions = this.judges.get(name);
    if (!versions || versions.length === 0) {
      return null;
    }

    if (version) {
      return versions.find(j => j.version === version) || null;
    }

    const activeJudgeId = this.activeJudges.get(name);
    if (activeJudgeId) {
      return versions.find(j => j.id === activeJudgeId) || versions[versions.length - 1];
    }

    return versions[versions.length - 1];
  }

  async getJudgeById(judgeId: string): Promise<JudgeDefinition | null> {
    const cached = this.judgeCache.get(judgeId);
    if (cached) {
      return cached;
    }

    for (const versions of this.judges.values()) {
      const judge = versions.find(j => j.id === judgeId);
      if (judge) {
        this.judgeCache.set(judgeId, judge);
        return judge;
      }
    }

    return null;
  }

  async setActiveJudge(name: string, version: string): Promise<void> {
    const judge = await this.getJudge(name, version);
    if (!judge) {
      throw new Error(`Judge ${name} version ${version} not found`);
    }

    this.activeJudges.set(name, judge.id);

    if (this.mlflowClient.isMLflowAvailable() && judge.mlflowRunId) {
      try {
        await this.mlflowClient.setTag(judge.mlflowRunId, 'judge.active', 'true');
      } catch (error) {
        console.warn('Failed to update active status in MLflow:', error);
      }
    }

    await this.logAuditEvent('judge_activated', {
      judgeName: name,
      version,
      judgeId: judge.id
    });

    console.log(`✓ Activated judge ${name} ${version}`);
  }

  async deprecateJudge(name: string, version: string, reason: string): Promise<void> {
    const judge = await this.getJudge(name, version);
    if (!judge) {
      throw new Error(`Judge ${name} version ${version} not found`);
    }

    judge.status = 'deprecated';
    judge.metadata.deprecationReason = reason;
    judge.metadata.deprecatedAt = Date.now();

    if (this.mlflowClient.isMLflowAvailable() && judge.mlflowRunId) {
      try {
        await this.mlflowClient.setTag(judge.mlflowRunId, 'judge.status', 'deprecated');
        await this.mlflowClient.setTag(judge.mlflowRunId, 'judge.deprecation_reason', reason);
      } catch (error) {
        console.warn('Failed to update deprecation status in MLflow:', error);
      }
    }

    await this.logAuditEvent('judge_deprecated', {
      judgeName: name,
      version,
      judgeId: judge.id,
      reason
    });

    console.log(`✓ Deprecated judge ${name} ${version}`);
  }

  async createABTest(
    name: string,
    criteriaName: string,
    versionA: string,
    versionB: string,
    trafficSplit: number = 0.5,
    durationHours: number = 24
  ): Promise<ABTestConfig> {
    const judgeA = await this.getJudge(criteriaName, versionA);
    const judgeB = await this.getJudge(criteriaName, versionB);

    if (!judgeA || !judgeB) {
      throw new Error(`Both judge versions must exist for A/B testing`);
    }

    judgeA.status = 'testing';
    judgeB.status = 'testing';

    const abTest: ABTestConfig = {
      name,
      judgeA: judgeA.id,
      judgeB: judgeB.id,
      trafficSplit,
      startTime: Date.now(),
      endTime: Date.now() + durationHours * 60 * 60 * 1000,
      metrics: {
        judgeA: { evaluations: 0, avgLatency: 0, avgScore: 0 },
        judgeB: { evaluations: 0, avgLatency: 0, avgScore: 0 }
      }
    };

    this.abTests.set(name, abTest);

    if (this.mlflowClient.isMLflowAvailable()) {
      try {
        const run = await this.mlflowClient.createRun(`ab-test-${name}`, {
          'ab_test.name': name,
          'ab_test.criteria': criteriaName,
          'ab_test.judge_a': versionA,
          'ab_test.judge_b': versionB,
          'ab_test.traffic_split': String(trafficSplit)
        });

        await this.mlflowClient.logParam(run.run_id, 'duration_hours', String(durationHours));
      } catch (error) {
        console.warn('Failed to create A/B test in MLflow:', error);
      }
    }

    await this.logAuditEvent('ab_test_created', {
      testName: name,
      criteriaName,
      versionA,
      versionB,
      trafficSplit
    });

    console.log(`✓ Created A/B test: ${name} (${versionA} vs ${versionB})`);
    return abTest;
  }

  async selectJudgeForEvaluation(criteriaName: string): Promise<JudgeDefinition> {
    const activeABTest = Array.from(this.abTests.values()).find(
      test => {
        const judgeA = this.judgeCache.get(test.judgeA);
        return judgeA?.name === criteriaName && 
               test.endTime && 
               test.endTime > Date.now();
      }
    );

    if (activeABTest) {
      const useA = Math.random() < activeABTest.trafficSplit;
      const selectedId = useA ? activeABTest.judgeA : activeABTest.judgeB;
      const judge = await this.getJudgeById(selectedId);
      if (judge) {
        return judge;
      }
    }

    const judge = await this.getJudge(criteriaName);
    if (!judge) {
      throw new Error(`No active judge found for criteria: ${criteriaName}`);
    }

    return judge;
  }

  async recordJudgePerformance(
    judgeId: string,
    latency: number,
    score: number,
    passed: boolean
  ): Promise<void> {
    const judge = await this.getJudgeById(judgeId);
    if (!judge) return;

    if (!judge.performanceMetrics) {
      judge.performanceMetrics = {
        avgLatency: 0,
        avgScore: 0,
        totalEvaluations: 0
      };
    }

    const metrics = judge.performanceMetrics;
    const n = metrics.totalEvaluations;
    metrics.avgLatency = (metrics.avgLatency * n + latency) / (n + 1);
    metrics.avgScore = (metrics.avgScore * n + score) / (n + 1);
    metrics.totalEvaluations += 1;

    const activeABTest = Array.from(this.abTests.values()).find(
      test => test.judgeA === judgeId || test.judgeB === judgeId
    );

    if (activeABTest) {
      const isA = activeABTest.judgeA === judgeId;
      const testMetrics = isA ? activeABTest.metrics.judgeA : activeABTest.metrics.judgeB;
      const tn = testMetrics.evaluations;
      testMetrics.avgLatency = (testMetrics.avgLatency * tn + latency) / (tn + 1);
      testMetrics.avgScore = (testMetrics.avgScore * tn + score) / (tn + 1);
      testMetrics.evaluations += 1;
    }

    if (this.mlflowClient.isMLflowAvailable() && judge.mlflowRunId) {
      try {
        await this.mlflowClient.logMetric(
          judge.mlflowRunId,
          'avg_latency',
          metrics.avgLatency,
          Date.now(),
          metrics.totalEvaluations
        );
        await this.mlflowClient.logMetric(
          judge.mlflowRunId,
          'avg_score',
          metrics.avgScore,
          Date.now(),
          metrics.totalEvaluations
        );
      } catch (error) {
        // Silent fail for performance tracking
      }
    }
  }

  async getABTestResults(testName: string): Promise<ABTestConfig | null> {
    return this.abTests.get(testName) || null;
  }

  async finalizeABTest(testName: string, winningJudge: 'A' | 'B'): Promise<void> {
    const test = this.abTests.get(testName);
    if (!test) {
      throw new Error(`A/B test ${testName} not found`);
    }

    const winningJudgeId = winningJudge === 'A' ? test.judgeA : test.judgeB;
    const winningJudgeDef = await this.getJudgeById(winningJudgeId);

    if (!winningJudgeDef) {
      throw new Error('Winning judge not found');
    }

    await this.setActiveJudge(winningJudgeDef.name, winningJudgeDef.version);

    const losingJudgeId = winningJudge === 'A' ? test.judgeB : test.judgeA;
    const losingJudgeDef = await this.getJudgeById(losingJudgeId);
    if (losingJudgeDef) {
      losingJudgeDef.status = 'inactive';
    }

    this.abTests.delete(testName);

    await this.logAuditEvent('ab_test_finalized', {
      testName,
      winningJudge,
      winningVersion: winningJudgeDef.version,
      metricsA: test.metrics.judgeA,
      metricsB: test.metrics.judgeB
    });

    console.log(`✓ A/B test ${testName} finalized - winner: Judge ${winningJudge}`);
  }

  async listJudges(criteriaName?: string): Promise<JudgeDefinition[]> {
    if (criteriaName) {
      return this.judges.get(criteriaName) || [];
    }

    const allJudges: JudgeDefinition[] = [];
    for (const versions of this.judges.values()) {
      allJudges.push(...versions);
    }
    return allJudges;
  }

  async getJudgeHistory(criteriaName: string): Promise<JudgeDefinition[]> {
    return this.judges.get(criteriaName) || [];
  }

  async exportJudge(judgeId: string): Promise<string> {
    const judge = await this.getJudgeById(judgeId);
    if (!judge) {
      throw new Error(`Judge ${judgeId} not found`);
    }
    return JSON.stringify(judge, null, 2);
  }

  async importJudge(judgeJson: string, importedBy: string): Promise<JudgeDefinition> {
    const judge = JSON.parse(judgeJson) as JudgeDefinition;
    return this.registerJudge(
      judge.name,
      judge.description,
      judge.prompt,
      judge.threshold,
      importedBy,
      { ...judge.metadata, importedFrom: judge.id }
    );
  }

  private async loadJudgesFromMLflow(): Promise<void> {
    if (!this.mlflowClient.isMLflowAvailable()) {
      return;
    }

    try {
      const runs = await this.mlflowClient.searchRuns("tags.`judge.type` = 'llm'");
      console.log(`Found ${runs.length} judge definitions in MLflow`);
    } catch (error) {
      console.warn('Could not load judges from MLflow:', error);
    }
  }

  private async logAuditEvent(eventType: string, data: Record<string, unknown>): Promise<void> {
    if (this.mlflowClient.isMLflowAvailable()) {
      try {
        const run = await this.mlflowClient.createRun(`audit-${eventType}`, {
          'audit.event_type': eventType,
          'audit.timestamp': String(Date.now())
        });

        await this.mlflowClient.logParam(run.run_id, 'event_data', JSON.stringify(data));
        await this.mlflowClient.endRun(run.run_id);
      } catch (error) {
        // Silent fail for audit logging
      }
    }
  }

  clearCache(): void {
    this.judgeCache.clear();
  }

  getActiveJudges(): Map<string, string> {
    return new Map(this.activeJudges);
  }

  getActiveABTests(): ABTestConfig[] {
    return Array.from(this.abTests.values()).filter(
      test => !test.endTime || test.endTime > Date.now()
    );
  }
}
