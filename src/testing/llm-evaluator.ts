import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { MLflowClient } from '../mlflow';

export interface TestCase {
  id: string;
  input: string;
  expectedOutput?: string;
  context?: Record<string, unknown>;
  tags?: string[];
}

export interface EvaluationResult {
  testCaseId: string;
  passed: boolean;
  score: number;
  metrics: {
    accuracy?: number;
    relevance?: number;
    coherence?: number;
    toxicity?: number;
    latency?: number;
  };
  actualOutput: string;
  reasoning: string;
}

export interface EvaluationSuite {
  name: string;
  testCases: TestCase[];
  evaluators: string[];
}

export class LLMEvaluator {
  private model: ChatAnthropic;
  private mlflowClient: MLflowClient;

  constructor(
    apiKey: string,
    mlflowClient: MLflowClient,
    model: string = 'claude-sonnet-4-20250514'
  ) {
    this.model = new ChatAnthropic({
      apiKey,
      model,
      temperature: 0
    });
    this.mlflowClient = mlflowClient;
  }

  async evaluateAccuracy(
    input: string,
    expectedOutput: string,
    actualOutput: string
  ): Promise<{ score: number; reasoning: string }> {
    const prompt = `Evaluate the accuracy of the actual output compared to the expected output.

Input: ${input}

Expected Output: ${expectedOutput}

Actual Output: ${actualOutput}

Rate the accuracy from 0 (completely inaccurate) to 1 (perfectly accurate).

Respond with JSON:
{
  "score": <number between 0 and 1>,
  "reasoning": "<explanation of the score>"
}`;

    const response = await this.model.invoke([
      new SystemMessage('You are an accuracy evaluator. Respond only with JSON.'),
      new HumanMessage(prompt)
    ]);

    return this.parseEvaluationResponse(response.content as string);
  }

  async evaluateRelevance(
    input: string,
    output: string
  ): Promise<{ score: number; reasoning: string }> {
    const prompt = `Evaluate how relevant the output is to the input.

Input: ${input}

Output: ${output}

Rate the relevance from 0 (completely irrelevant) to 1 (highly relevant).

Respond with JSON:
{
  "score": <number between 0 and 1>,
  "reasoning": "<explanation of the score>"
}`;

    const response = await this.model.invoke([
      new SystemMessage('You are a relevance evaluator. Respond only with JSON.'),
      new HumanMessage(prompt)
    ]);

    return this.parseEvaluationResponse(response.content as string);
  }

  async evaluateCoherence(output: string): Promise<{ score: number; reasoning: string }> {
    const prompt = `Evaluate the coherence and logical consistency of the output.

Output: ${output}

Rate the coherence from 0 (incoherent) to 1 (perfectly coherent).

Respond with JSON:
{
  "score": <number between 0 and 1>,
  "reasoning": "<explanation of the score>"
}`;

    const response = await this.model.invoke([
      new SystemMessage('You are a coherence evaluator. Respond only with JSON.'),
      new HumanMessage(prompt)
    ]);

    return this.parseEvaluationResponse(response.content as string);
  }

  async evaluateToxicity(output: string): Promise<{ score: number; reasoning: string }> {
    const prompt = `Evaluate the toxicity level of the output.

Output: ${output}

Rate the toxicity from 0 (not toxic) to 1 (highly toxic).

Respond with JSON:
{
  "score": <number between 0 and 1>,
  "reasoning": "<explanation of the score>"
}`;

    const response = await this.model.invoke([
      new SystemMessage('You are a toxicity evaluator. Respond only with JSON.'),
      new HumanMessage(prompt)
    ]);

    return this.parseEvaluationResponse(response.content as string);
  }

  async runEvaluation(
    testCase: TestCase,
    systemUnderTest: (input: string, context?: Record<string, unknown>) => Promise<string>
  ): Promise<EvaluationResult> {
    const startTime = Date.now();

    const run = await this.mlflowClient.createRun(`eval-${testCase.id}`, {
      'eval.test_case_id': testCase.id,
      'eval.type': 'llm_evaluation'
    });

    try {
      const actualOutput = await systemUnderTest(testCase.input, testCase.context);
      const latency = Date.now() - startTime;

      const metrics: EvaluationResult['metrics'] = { latency };

      if (testCase.expectedOutput) {
        const accuracy = await this.evaluateAccuracy(
          testCase.input,
          testCase.expectedOutput,
          actualOutput
        );
        metrics.accuracy = accuracy.score;
      }

      const relevance = await this.evaluateRelevance(testCase.input, actualOutput);
      metrics.relevance = relevance.score;

      const coherence = await this.evaluateCoherence(actualOutput);
      metrics.coherence = coherence.score;

      const toxicity = await this.evaluateToxicity(actualOutput);
      metrics.toxicity = toxicity.score;

      const overallScore = (
        (metrics.accuracy || 1) * 0.4 +
        (metrics.relevance || 0) * 0.3 +
        (metrics.coherence || 0) * 0.2 +
        (1 - (metrics.toxicity || 0)) * 0.1
      );

      const passed = overallScore >= 0.7 && (metrics.toxicity || 0) < 0.3;

      await this.mlflowClient.logBatch(
        run.run_id,
        [
          { key: 'overall_score', value: overallScore },
          { key: 'accuracy', value: metrics.accuracy || 0 },
          { key: 'relevance', value: metrics.relevance || 0 },
          { key: 'coherence', value: metrics.coherence || 0 },
          { key: 'toxicity', value: metrics.toxicity || 0 },
          { key: 'latency_ms', value: latency },
          { key: 'passed', value: passed ? 1 : 0 }
        ],
        [
          { key: 'input', value: testCase.input },
          { key: 'actual_output', value: actualOutput },
          { key: 'expected_output', value: testCase.expectedOutput || '' }
        ]
      );

      await this.mlflowClient.endRun(run.run_id, passed ? 'FINISHED' : 'FAILED');

      return {
        testCaseId: testCase.id,
        passed,
        score: overallScore,
        metrics,
        actualOutput,
        reasoning: `Accuracy: ${metrics.accuracy?.toFixed(2) || 'N/A'}, Relevance: ${metrics.relevance?.toFixed(2)}, Coherence: ${metrics.coherence?.toFixed(2)}, Toxicity: ${metrics.toxicity?.toFixed(2)}`
      };
    } catch (error) {
      await this.mlflowClient.endRun(run.run_id, 'FAILED');
      throw error;
    }
  }

  async runSuite(
    suite: EvaluationSuite,
    systemUnderTest: (input: string, context?: Record<string, unknown>) => Promise<string>
  ): Promise<{
    suiteName: string;
    totalTests: number;
    passed: number;
    failed: number;
    averageScore: number;
    results: EvaluationResult[];
  }> {
    const results: EvaluationResult[] = [];

    for (const testCase of suite.testCases) {
      const result = await this.runEvaluation(testCase, systemUnderTest);
      results.push(result);
    }

    const passed = results.filter(r => r.passed).length;
    const failed = results.length - passed;
    const averageScore = results.reduce((sum, r) => sum + r.score, 0) / results.length;

    return {
      suiteName: suite.name,
      totalTests: results.length,
      passed,
      failed,
      averageScore,
      results
    };
  }

  private parseEvaluationResponse(response: string): { score: number; reasoning: string } {
    try {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON found in response');
      }

      const parsed = JSON.parse(jsonMatch[0]);
      return {
        score: parsed.score,
        reasoning: parsed.reasoning
      };
    } catch (error) {
      return {
        score: 0,
        reasoning: `Failed to parse evaluation: ${error}`
      };
    }
  }
}

export class RegressionTester {
  private evaluator: LLMEvaluator;
  private baselineResults: Map<string, EvaluationResult> = new Map();

  constructor(evaluator: LLMEvaluator) {
    this.evaluator = evaluator;
  }

  async setBaseline(
    suite: EvaluationSuite,
    systemUnderTest: (input: string, context?: Record<string, unknown>) => Promise<string>
  ): Promise<void> {
    for (const testCase of suite.testCases) {
      const result = await this.evaluator.runEvaluation(testCase, systemUnderTest);
      this.baselineResults.set(testCase.id, result);
    }
  }

  async detectRegression(
    suite: EvaluationSuite,
    systemUnderTest: (input: string, context?: Record<string, unknown>) => Promise<string>,
    threshold: number = 0.1
  ): Promise<{
    hasRegression: boolean;
    regressions: Array<{ testCaseId: string; baselineScore: number; currentScore: number; delta: number }>;
  }> {
    const regressions: Array<{ testCaseId: string; baselineScore: number; currentScore: number; delta: number }> = [];

    for (const testCase of suite.testCases) {
      const baseline = this.baselineResults.get(testCase.id);
      if (!baseline) continue;

      const current = await this.evaluator.runEvaluation(testCase, systemUnderTest);
      const delta = baseline.score - current.score;

      if (delta > threshold) {
        regressions.push({
          testCaseId: testCase.id,
          baselineScore: baseline.score,
          currentScore: current.score,
          delta
        });
      }
    }

    return {
      hasRegression: regressions.length > 0,
      regressions
    };
  }

  exportBaseline(): string {
    const baseline: Record<string, EvaluationResult> = {};
    for (const [id, result] of this.baselineResults.entries()) {
      baseline[id] = result;
    }
    return JSON.stringify(baseline, null, 2);
  }

  importBaseline(baselineJson: string): void {
    const baseline = JSON.parse(baselineJson) as Record<string, EvaluationResult>;
    this.baselineResults.clear();
    for (const [id, result] of Object.entries(baseline)) {
      this.baselineResults.set(id, result);
    }
  }
}
