import { GuardrailResult, GuardrailConfig } from '../types';
import { MLflowNativeJudge } from '../mlflow/llm-judge-native';
import { JudgeRegistry } from '../mlflow/judge-registry';
import { MLflowClient } from '../mlflow';

export class GuardrailManagerNative {
  private guardrails: Map<string, GuardrailConfig> = new Map();
  private judge: MLflowNativeJudge;
  private judgeRegistry: JudgeRegistry;
  private mlflowClient: MLflowClient;

  constructor(
    apiKey: string,
    mlflowClient: MLflowClient,
    judgeRegistry: JudgeRegistry
  ) {
    this.mlflowClient = mlflowClient;
    this.judgeRegistry = judgeRegistry;
    this.judge = new MLflowNativeJudge(apiKey, mlflowClient, judgeRegistry);
  }

  registerGuardrail(config: GuardrailConfig): void {
    this.guardrails.set(config.name, config);
  }

  async checkInput(content: string, context?: Record<string, unknown>): Promise<{
    passed: boolean;
    results: Record<string, GuardrailResult>;
  }> {
    const inputGuardrails = Array.from(this.guardrails.values())
      .filter(g => g.enabled && (g.type === 'input' || g.type === 'both'));

    const results: Record<string, GuardrailResult> = {};
    let allPassed = true;

    for (const guardrail of inputGuardrails) {
      try {
        const result = await this.judge.judge(guardrail.name, content, context);
        results[guardrail.name] = result;
        
        if (!result.passed) {
          allPassed = false;
        }
      } catch (error) {
        console.warn(`Guardrail ${guardrail.name} failed:`, error);
        results[guardrail.name] = {
          passed: false,
          score: 0,
          reason: `Judge evaluation failed: ${error}`,
          metadata: { error: String(error) }
        };
        allPassed = false;
      }
    }

    return { passed: allPassed, results };
  }

  async checkOutput(content: string, context?: Record<string, unknown>): Promise<{
    passed: boolean;
    results: Record<string, GuardrailResult>;
  }> {
    const outputGuardrails = Array.from(this.guardrails.values())
      .filter(g => g.enabled && (g.type === 'output' || g.type === 'both'));

    const results: Record<string, GuardrailResult> = {};
    let allPassed = true;

    for (const guardrail of outputGuardrails) {
      try {
        const result = await this.judge.judge(guardrail.name, content, context);
        results[guardrail.name] = result;
        
        if (!result.passed) {
          allPassed = false;
        }
      } catch (error) {
        console.warn(`Guardrail ${guardrail.name} failed:`, error);
        results[guardrail.name] = {
          passed: false,
          score: 0,
          reason: `Judge evaluation failed: ${error}`,
          metadata: { error: String(error) }
        };
        allPassed = false;
      }
    }

    return { passed: allPassed, results };
  }

  enableGuardrail(name: string): void {
    const guardrail = this.guardrails.get(name);
    if (guardrail) {
      guardrail.enabled = true;
    }
  }

  disableGuardrail(name: string): void {
    const guardrail = this.guardrails.get(name);
    if (guardrail) {
      guardrail.enabled = false;
    }
  }

  listGuardrails(): GuardrailConfig[] {
    return Array.from(this.guardrails.values());
  }

  removeGuardrail(name: string): void {
    this.guardrails.delete(name);
  }

  getJudgeRegistry(): JudgeRegistry {
    return this.judgeRegistry;
  }

  async getGuardrailJudgeInfo(name: string) {
    return this.judge.getJudgeInfo(name);
  }

  async listAvailableJudges() {
    return this.judge.listAvailableJudges();
  }
}
