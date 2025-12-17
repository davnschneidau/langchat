import { v4 as uuidv4 } from 'uuid';
import { MLflowClient } from '../mlflow';

export interface AgentDefinition {
  id: string;
  name: string;
  version: string;
  role: string;
  description: string;
  systemPrompt: string;
  tools: string[];
  model: string;
  temperature: number;
  maxTokens: number;
  capabilities: string[];
  metadata: Record<string, unknown>;
  createdAt: number;
  createdBy: string;
  mlflowRunId?: string;
  status: 'active' | 'inactive' | 'testing' | 'deprecated';
  performanceMetrics?: {
    avgLatency: number;
    avgTokensUsed: number;
    totalInvocations: number;
    successRate: number;
    avgCost: number;
  };
}

export interface AgentABTest {
  name: string;
  agentA: string;
  agentB: string;
  trafficSplit: number;
  startTime: number;
  endTime?: number;
  metrics: {
    agentA: { invocations: number; avgLatency: number; successRate: number; avgCost: number };
    agentB: { invocations: number; avgLatency: number; successRate: number; avgCost: number };
  };
}

export class AgentRegistry {
  private agents: Map<string, AgentDefinition[]> = new Map();
  private activeAgents: Map<string, string> = new Map();
  private abTests: Map<string, AgentABTest> = new Map();
  private mlflowClient: MLflowClient;
  private agentCache: Map<string, AgentDefinition> = new Map();

  constructor(
    mlflowClient: MLflowClient,
    private experimentName: string = 'agent-registry'
  ) {
    this.mlflowClient = mlflowClient;
  }

  async initialize(): Promise<void> {
    try {
      await this.mlflowClient.initialize();
      await this.loadAgentsFromMLflow();
      console.log('✓ Agent registry initialized from MLflow');
    } catch (error) {
      console.warn('⚠ Agent registry initialization failed, using in-memory only:', error);
    }
  }

  async registerAgent(
    name: string,
    role: string,
    description: string,
    systemPrompt: string,
    tools: string[],
    capabilities: string[],
    createdBy: string,
    options?: {
      model?: string;
      temperature?: number;
      maxTokens?: number;
      metadata?: Record<string, unknown>;
    }
  ): Promise<AgentDefinition> {
    const existingVersions = this.agents.get(name) || [];
    const version = `v${existingVersions.length + 1}`;

    let mlflowRunId: string | undefined;

    if (this.mlflowClient.isMLflowAvailable()) {
      try {
        const run = await this.mlflowClient.createRun(`agent-${name}-${version}`, {
          'agent.name': name,
          'agent.version': version,
          'agent.role': role,
          'agent.created_by': createdBy
        });

        await this.mlflowClient.logBatch(
          run.run_id,
          undefined,
          [
            { key: 'description', value: description },
            { key: 'system_prompt', value: systemPrompt },
            { key: 'tools', value: JSON.stringify(tools) },
            { key: 'capabilities', value: JSON.stringify(capabilities) },
            { key: 'model', value: options?.model || 'claude-sonnet-4-20250514' },
            { key: 'temperature', value: String(options?.temperature ?? 0.7) },
            { key: 'max_tokens', value: String(options?.maxTokens ?? 4096) },
            { key: 'metadata', value: JSON.stringify(options?.metadata || {}) }
          ]
        );

        await this.mlflowClient.setTag(run.run_id, 'agent.status', 'active');
        await this.mlflowClient.endRun(run.run_id);
        mlflowRunId = run.run_id;

        console.log(`✓ Agent ${name} ${version} registered in MLflow`);
      } catch (error) {
        console.warn(`⚠ Failed to register agent in MLflow, continuing in-memory:`, error);
      }
    }

    const agent: AgentDefinition = {
      id: uuidv4(),
      name,
      version,
      role,
      description,
      systemPrompt,
      tools,
      model: options?.model || 'claude-sonnet-4-20250514',
      temperature: options?.temperature ?? 0.7,
      maxTokens: options?.maxTokens ?? 4096,
      capabilities,
      metadata: options?.metadata || {},
      createdAt: Date.now(),
      createdBy,
      mlflowRunId,
      status: 'active'
    };

    existingVersions.push(agent);
    this.agents.set(name, existingVersions);
    this.activeAgents.set(name, agent.id);
    this.agentCache.set(agent.id, agent);

    await this.logAuditEvent('agent_registered', {
      agentName: name,
      version,
      role,
      createdBy,
      agentId: agent.id
    });

    return agent;
  }

  async getAgent(name: string, version?: string): Promise<AgentDefinition | null> {
    const versions = this.agents.get(name);
    if (!versions || versions.length === 0) {
      return null;
    }

    if (version) {
      return versions.find(a => a.version === version) || null;
    }

    const activeAgentId = this.activeAgents.get(name);
    if (activeAgentId) {
      return versions.find(a => a.id === activeAgentId) || versions[versions.length - 1];
    }

    return versions[versions.length - 1];
  }

  async getAgentById(agentId: string): Promise<AgentDefinition | null> {
    const cached = this.agentCache.get(agentId);
    if (cached) {
      return cached;
    }

    for (const versions of this.agents.values()) {
      const agent = versions.find(a => a.id === agentId);
      if (agent) {
        this.agentCache.set(agentId, agent);
        return agent;
      }
    }

    return null;
  }

  async setActiveAgent(name: string, version: string): Promise<void> {
    const agent = await this.getAgent(name, version);
    if (!agent) {
      throw new Error(`Agent ${name} version ${version} not found`);
    }

    this.activeAgents.set(name, agent.id);

    if (this.mlflowClient.isMLflowAvailable() && agent.mlflowRunId) {
      try {
        await this.mlflowClient.setTag(agent.mlflowRunId, 'agent.active', 'true');
      } catch (error) {
        console.warn('Failed to update active status in MLflow:', error);
      }
    }

    await this.logAuditEvent('agent_activated', {
      agentName: name,
      version,
      agentId: agent.id
    });

    console.log(`✓ Activated agent ${name} ${version}`);
  }

  async deprecateAgent(name: string, version: string, reason: string): Promise<void> {
    const agent = await this.getAgent(name, version);
    if (!agent) {
      throw new Error(`Agent ${name} version ${version} not found`);
    }

    agent.status = 'deprecated';
    agent.metadata.deprecationReason = reason;
    agent.metadata.deprecatedAt = Date.now();

    if (this.mlflowClient.isMLflowAvailable() && agent.mlflowRunId) {
      try {
        await this.mlflowClient.setTag(agent.mlflowRunId, 'agent.status', 'deprecated');
        await this.mlflowClient.setTag(agent.mlflowRunId, 'agent.deprecation_reason', reason);
      } catch (error) {
        console.warn('Failed to update deprecation status in MLflow:', error);
      }
    }

    await this.logAuditEvent('agent_deprecated', {
      agentName: name,
      version,
      agentId: agent.id,
      reason
    });

    console.log(`✓ Deprecated agent ${name} ${version}`);
  }

  async createABTest(
    name: string,
    agentName: string,
    versionA: string,
    versionB: string,
    trafficSplit: number = 0.5,
    durationHours: number = 24
  ): Promise<AgentABTest> {
    const agentA = await this.getAgent(agentName, versionA);
    const agentB = await this.getAgent(agentName, versionB);

    if (!agentA || !agentB) {
      throw new Error(`Both agent versions must exist for A/B testing`);
    }

    agentA.status = 'testing';
    agentB.status = 'testing';

    const abTest: AgentABTest = {
      name,
      agentA: agentA.id,
      agentB: agentB.id,
      trafficSplit,
      startTime: Date.now(),
      endTime: Date.now() + durationHours * 60 * 60 * 1000,
      metrics: {
        agentA: { invocations: 0, avgLatency: 0, successRate: 1.0, avgCost: 0 },
        agentB: { invocations: 0, avgLatency: 0, successRate: 1.0, avgCost: 0 }
      }
    };

    this.abTests.set(name, abTest);

    if (this.mlflowClient.isMLflowAvailable()) {
      try {
        const run = await this.mlflowClient.createRun(`ab-test-${name}`, {
          'ab_test.name': name,
          'ab_test.agent': agentName,
          'ab_test.agent_a': versionA,
          'ab_test.agent_b': versionB,
          'ab_test.traffic_split': String(trafficSplit)
        });

        await this.mlflowClient.logParam(run.run_id, 'duration_hours', String(durationHours));
      } catch (error) {
        console.warn('Failed to create A/B test in MLflow:', error);
      }
    }

    await this.logAuditEvent('ab_test_created', {
      testName: name,
      agentName,
      versionA,
      versionB,
      trafficSplit
    });

    console.log(`✓ Created A/B test: ${name} (${versionA} vs ${versionB})`);
    return abTest;
  }

  async selectAgentForExecution(agentName: string): Promise<AgentDefinition> {
    const activeABTest = Array.from(this.abTests.values()).find(
      test => {
        const agentA = this.agentCache.get(test.agentA);
        return agentA?.name === agentName && 
               test.endTime && 
               test.endTime > Date.now();
      }
    );

    if (activeABTest) {
      const useA = Math.random() < activeABTest.trafficSplit;
      const selectedId = useA ? activeABTest.agentA : activeABTest.agentB;
      const agent = await this.getAgentById(selectedId);
      if (agent) {
        return agent;
      }
    }

    const agent = await this.getAgent(agentName);
    if (!agent) {
      throw new Error(`No active agent found: ${agentName}`);
    }

    return agent;
  }

  async recordAgentPerformance(
    agentId: string,
    latency: number,
    tokensUsed: number,
    success: boolean,
    cost: number
  ): Promise<void> {
    const agent = await this.getAgentById(agentId);
    if (!agent) return;

    if (!agent.performanceMetrics) {
      agent.performanceMetrics = {
        avgLatency: 0,
        avgTokensUsed: 0,
        totalInvocations: 0,
        successRate: 1.0,
        avgCost: 0
      };
    }

    const metrics = agent.performanceMetrics;
    const n = metrics.totalInvocations;
    metrics.avgLatency = (metrics.avgLatency * n + latency) / (n + 1);
    metrics.avgTokensUsed = (metrics.avgTokensUsed * n + tokensUsed) / (n + 1);
    metrics.avgCost = (metrics.avgCost * n + cost) / (n + 1);
    metrics.successRate = (metrics.successRate * n + (success ? 1 : 0)) / (n + 1);
    metrics.totalInvocations += 1;

    const activeABTest = Array.from(this.abTests.values()).find(
      test => test.agentA === agentId || test.agentB === agentId
    );

    if (activeABTest) {
      const isA = activeABTest.agentA === agentId;
      const testMetrics = isA ? activeABTest.metrics.agentA : activeABTest.metrics.agentB;
      const tn = testMetrics.invocations;
      testMetrics.avgLatency = (testMetrics.avgLatency * tn + latency) / (tn + 1);
      testMetrics.avgCost = (testMetrics.avgCost * tn + cost) / (tn + 1);
      testMetrics.successRate = (testMetrics.successRate * tn + (success ? 1 : 0)) / (tn + 1);
      testMetrics.invocations += 1;
    }

    if (this.mlflowClient.isMLflowAvailable() && agent.mlflowRunId) {
      try {
        await this.mlflowClient.logMetric(
          agent.mlflowRunId,
          'avg_latency',
          metrics.avgLatency,
          Date.now(),
          metrics.totalInvocations
        );
        await this.mlflowClient.logMetric(
          agent.mlflowRunId,
          'success_rate',
          metrics.successRate,
          Date.now(),
          metrics.totalInvocations
        );
        await this.mlflowClient.logMetric(
          agent.mlflowRunId,
          'avg_cost',
          metrics.avgCost,
          Date.now(),
          metrics.totalInvocations
        );
      } catch (error) {
        // Silent fail
      }
    }
  }

  async finalizeABTest(testName: string, winningAgent: 'A' | 'B'): Promise<void> {
    const test = this.abTests.get(testName);
    if (!test) {
      throw new Error(`A/B test ${testName} not found`);
    }

    const winningAgentId = winningAgent === 'A' ? test.agentA : test.agentB;
    const winningAgentDef = await this.getAgentById(winningAgentId);

    if (!winningAgentDef) {
      throw new Error('Winning agent not found');
    }

    await this.setActiveAgent(winningAgentDef.name, winningAgentDef.version);

    const losingAgentId = winningAgent === 'A' ? test.agentB : test.agentA;
    const losingAgentDef = await this.getAgentById(losingAgentId);
    if (losingAgentDef) {
      losingAgentDef.status = 'inactive';
    }

    this.abTests.delete(testName);

    await this.logAuditEvent('ab_test_finalized', {
      testName,
      winningAgent,
      winningVersion: winningAgentDef.version,
      metricsA: test.metrics.agentA,
      metricsB: test.metrics.agentB
    });

    console.log(`✓ A/B test ${testName} finalized - winner: Agent ${winningAgent}`);
  }

  async listAgents(agentName?: string): Promise<AgentDefinition[]> {
    if (agentName) {
      return this.agents.get(agentName) || [];
    }

    const allAgents: AgentDefinition[] = [];
    for (const versions of this.agents.values()) {
      allAgents.push(...versions);
    }
    return allAgents;
  }

  async getAgentHistory(agentName: string): Promise<AgentDefinition[]> {
    return this.agents.get(agentName) || [];
  }

  async exportAgent(agentId: string): Promise<string> {
    const agent = await this.getAgentById(agentId);
    if (!agent) {
      throw new Error(`Agent ${agentId} not found`);
    }
    return JSON.stringify(agent, null, 2);
  }

  async importAgent(agentJson: string, importedBy: string): Promise<AgentDefinition> {
    const agent = JSON.parse(agentJson) as AgentDefinition;
    return this.registerAgent(
      agent.name,
      agent.role,
      agent.description,
      agent.systemPrompt,
      agent.tools,
      agent.capabilities,
      importedBy,
      {
        model: agent.model,
        temperature: agent.temperature,
        maxTokens: agent.maxTokens,
        metadata: { ...agent.metadata, importedFrom: agent.id }
      }
    );
  }

  private async loadAgentsFromMLflow(): Promise<void> {
    if (!this.mlflowClient.isMLflowAvailable()) {
      return;
    }

    try {
      const runs = await this.mlflowClient.searchRuns("tags.`agent.name` != ''");
      console.log(`Found ${runs.length} agent definitions in MLflow`);
    } catch (error) {
      console.warn('Could not load agents from MLflow:', error);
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
        // Silent fail
      }
    }
  }

  clearCache(): void {
    this.agentCache.clear();
  }

  getActiveAgents(): Map<string, string> {
    return new Map(this.activeAgents);
  }

  getActiveABTests(): AgentABTest[] {
    return Array.from(this.abTests.values()).filter(
      test => !test.endTime || test.endTime > Date.now()
    );
  }

  async getAgentsByCapability(capability: string): Promise<AgentDefinition[]> {
    const allAgents = await this.listAgents();
    return allAgents.filter(agent => 
      agent.capabilities.includes(capability) && agent.status === 'active'
    );
  }

  async getAgentsByRole(role: string): Promise<AgentDefinition[]> {
    const allAgents = await this.listAgents();
    return allAgents.filter(agent => 
      agent.role === role && agent.status === 'active'
    );
  }
}
