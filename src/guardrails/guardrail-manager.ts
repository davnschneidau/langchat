import { GuardrailResult, GuardrailConfig } from '../types';
import { LLMJudge, JudgeCriteria, DEFAULT_CRITERIA } from '../mlflow/llm-judge';
import { MLflowClient } from '../mlflow';

export class GuardrailManager {
  private guardrails: Map<string, GuardrailConfig> = new Map();
  private judge: LLMJudge;
  private mlflowClient: MLflowClient;

  constructor(
    apiKey: string,
    mlflowClient: MLflowClient,
    judgeModel?: string
  ) {
    this.mlflowClient = mlflowClient;
    this.judge = new LLMJudge(apiKey, mlflowClient, judgeModel);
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
      const criteria = this.getCriteria(guardrail.name);
      if (criteria) {
        const result = await this.judge.judge(content, criteria, context);
        results[guardrail.name] = result;
        
        if (!result.passed) {
          allPassed = false;
        }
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
      const criteria = this.getCriteria(guardrail.name);
      if (criteria) {
        const result = await this.judge.judge(content, criteria, context);
        results[guardrail.name] = result;
        
        if (!result.passed) {
          allPassed = false;
        }
      }
    }

    return { passed: allPassed, results };
  }

  private getCriteria(name: string): JudgeCriteria | null {
    const guardrail = this.guardrails.get(name);
    if (!guardrail) return null;

    const defaultCriteria = DEFAULT_CRITERIA[name as keyof typeof DEFAULT_CRITERIA];
    if (defaultCriteria) {
      return {
        ...defaultCriteria,
        threshold: guardrail.threshold ?? defaultCriteria.threshold
      };
    }

    return null;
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
}
