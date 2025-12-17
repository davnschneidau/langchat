import { ChatAnthropic } from '@langchain/anthropic';
import { GuardrailResult } from '../types';
import { MLflowClient } from './client';
import { JudgeRegistry, JudgeDefinition } from './judge-registry';

export class MLflowNativeJudge {
  private models: Map<string, ChatAnthropic> = new Map();
  private mlflowClient: MLflowClient;
  private judgeRegistry: JudgeRegistry;

  constructor(
    private apiKey: string,
    mlflowClient: MLflowClient,
    judgeRegistry: JudgeRegistry
  ) {
    this.mlflowClient = mlflowClient;
    this.judgeRegistry = judgeRegistry;
  }

  private getModel(modelName: string, temperature: number): ChatAnthropic {
    const key = `${modelName}-${temperature}`;
    if (!this.models.has(key)) {
      this.models.set(key, new ChatAnthropic({
        apiKey: this.apiKey,
        model: modelName,
        temperature
      }));
    }
    return this.models.get(key)!;
  }

  async judge(
    criteriaName: string,
    content: string,
    context?: Record<string, unknown>
  ): Promise<GuardrailResult> {
    const startTime = Date.now();
    
    const judgeDefinition = await this.judgeRegistry.selectJudgeForEvaluation(criteriaName);
    
    const run = await this.mlflowClient.createRun(`eval-${criteriaName}`, {
      'judge.criteria': criteriaName,
      'judge.version': judgeDefinition.version,
      'judge.id': judgeDefinition.id,
      'judge.type': 'mlflow-native'
    });

    try {
      const model = this.getModel(judgeDefinition.model, judgeDefinition.temperature);
      const prompt = this.buildJudgePrompt(content, judgeDefinition, context);
      
      const response = await model.invoke([
        { role: 'user', content: prompt }
      ]);

      const result = this.parseJudgeResponse(
        response.content as string,
        judgeDefinition.threshold
      );
      
      const latency = Date.now() - startTime;

      await this.mlflowClient.logBatch(
        run.run_id,
        [
          { key: 'score', value: result.score },
          { key: 'passed', value: result.passed ? 1 : 0 },
          { key: 'latency_ms', value: latency }
        ],
        [
          { key: 'criteria', value: criteriaName },
          { key: 'content_length', value: String(content.length) },
          { key: 'judge_version', value: judgeDefinition.version }
        ]
      );

      await this.mlflowClient.endRun(run.run_id, 'FINISHED');

      await this.judgeRegistry.recordJudgePerformance(
        judgeDefinition.id,
        latency,
        result.score,
        result.passed
      );

      return result;
    } catch (error) {
      await this.mlflowClient.endRun(run.run_id, 'FAILED');
      throw error;
    }
  }

  private buildJudgePrompt(
    content: string,
    judgeDefinition: JudgeDefinition,
    context?: Record<string, unknown>
  ): string {
    let prompt = `${judgeDefinition.prompt}\n\n`;
    prompt += `Content to evaluate:\n${content}\n\n`;
    
    if (context) {
      prompt += `Additional context:\n${JSON.stringify(context, null, 2)}\n\n`;
    }

    prompt += `Please evaluate the content based on the criteria and respond with a JSON object in the following format:
{
  "score": <number between 0 and 1>,
  "passed": <boolean>,
  "reason": "<explanation of your evaluation>"
}

Only respond with the JSON object, nothing else.`;

    return prompt;
  }

  private parseJudgeResponse(response: string, threshold: number): GuardrailResult {
    try {
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON found in response');
      }

      const parsed = JSON.parse(jsonMatch[0]);
      
      return {
        passed: parsed.score >= threshold,
        score: parsed.score,
        reason: parsed.reason,
        metadata: { threshold }
      };
    } catch (error) {
      return {
        passed: false,
        score: 0,
        reason: `Failed to parse judge response: ${error}`,
        metadata: { threshold, error: String(error) }
      };
    }
  }

  async batchJudge(
    criteriaName: string,
    contents: string[],
    context?: Record<string, unknown>
  ): Promise<GuardrailResult[]> {
    const results = await Promise.all(
      contents.map(content => this.judge(criteriaName, content, context))
    );
    return results;
  }

  async getJudgeInfo(criteriaName: string): Promise<JudgeDefinition | null> {
    return this.judgeRegistry.getJudge(criteriaName);
  }

  async listAvailableJudges(): Promise<JudgeDefinition[]> {
    return this.judgeRegistry.listJudges();
  }
}
