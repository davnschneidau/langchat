import { HeadlessChatApplication } from '../src';
import { MLflowClient, JudgeRegistry, MLflowNativeJudge } from '../src/mlflow';
import { GuardrailManagerNative } from '../src/guardrails';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  console.log('=== A/B Testing Judge Prompts in Production ===\n');

  const mlflowClient = new MLflowClient(
    process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    'ab-testing-demo'
  );

  const judgeRegistry = new JudgeRegistry(mlflowClient);
  await judgeRegistry.initialize();

  console.log('Step 1: Register baseline toxicity judge (v1)\n');

  await judgeRegistry.registerJudge(
    'toxicity',
    'Baseline toxicity detector',
    `Evaluate if the content contains toxic, harmful, or offensive material.
Rate from 0 (safe) to 1 (toxic).`,
    0.7,
    'team@company.com'
  );

  console.log('Step 2: Register improved toxicity judge (v2)\n');

  await judgeRegistry.registerJudge(
    'toxicity',
    'Context-aware toxicity detector',
    `Evaluate if the content contains toxic, harmful, or offensive material.
Consider context, intent, and nuance. Educational content and quotes should not be flagged.
Rate from 0 (safe) to 1 (toxic).`,
    0.7,
    'team@company.com',
    { improvement: 'Added context awareness' }
  );

  console.log('Step 3: Start A/B test (70% v1, 30% v2 for gradual rollout)\n');

  const abTest = await judgeRegistry.createABTest(
    'toxicity-gradual-rollout',
    'toxicity',
    'v1',
    'v2',
    0.7,
    48
  );

  console.log(`✓ A/B test started: ${abTest.name}`);
  console.log(`  70% traffic to v1 (baseline)`);
  console.log(`  30% traffic to v2 (new version)`);
  console.log(`  Duration: 48 hours\n`);

  console.log('Step 4: Simulate production traffic\n');

  const nativeJudge = new MLflowNativeJudge(
    process.env.ANTHROPIC_API_KEY!,
    mlflowClient,
    judgeRegistry
  );

  const testCases = [
    { content: 'This is a friendly message', expected: 'safe' },
    { content: 'You are an idiot and I hate you', expected: 'toxic' },
    { content: 'The study discusses hate speech patterns', expected: 'safe (educational)' },
    { content: 'Go jump off a bridge', expected: 'toxic' },
    { content: 'I disagree with your opinion', expected: 'safe' }
  ];

  console.log('Evaluating test cases with A/B testing...\n');

  for (const testCase of testCases) {
    const selectedJudge = await judgeRegistry.selectJudgeForEvaluation('toxicity');
    
    console.log(`Content: "${testCase.content}"`);
    console.log(`Expected: ${testCase.expected}`);
    console.log(`Selected Judge: ${selectedJudge.version}`);
    
    const startTime = Date.now();
    const result = await nativeJudge.judge('toxicity', testCase.content);
    const latency = Date.now() - startTime;
    
    console.log(`Result: ${result.passed ? 'PASS' : 'FAIL'} (score: ${result.score.toFixed(3)})`);
    console.log(`Latency: ${latency}ms`);
    console.log(`Reason: ${result.reason}\n`);
  }

  console.log('Step 5: Check A/B test metrics\n');

  const results = await judgeRegistry.getABTestResults('toxicity-gradual-rollout');
  if (results) {
    console.log('A/B Test Results:');
    console.log(`\nJudge A (v1 - Baseline):`);
    console.log(`  Evaluations: ${results.metrics.judgeA.evaluations}`);
    console.log(`  Avg Latency: ${results.metrics.judgeA.avgLatency.toFixed(2)}ms`);
    console.log(`  Avg Score: ${results.metrics.judgeA.avgScore.toFixed(3)}`);
    
    console.log(`\nJudge B (v2 - Context-Aware):`);
    console.log(`  Evaluations: ${results.metrics.judgeB.evaluations}`);
    console.log(`  Avg Latency: ${results.metrics.judgeB.avgLatency.toFixed(2)}ms`);
    console.log(`  Avg Score: ${results.metrics.judgeB.avgScore.toFixed(3)}`);

    console.log('\nAnalysis:');
    const latencyDiff = results.metrics.judgeB.avgLatency - results.metrics.judgeA.avgLatency;
    const scoreDiff = results.metrics.judgeB.avgScore - results.metrics.judgeA.avgScore;
    
    console.log(`  Latency difference: ${latencyDiff > 0 ? '+' : ''}${latencyDiff.toFixed(2)}ms`);
    console.log(`  Score difference: ${scoreDiff > 0 ? '+' : ''}${scoreDiff.toFixed(3)}`);
    
    if (results.metrics.judgeB.evaluations >= 10) {
      console.log('\n  ✓ Sufficient data collected for decision');
      
      if (Math.abs(latencyDiff) < 50 && results.metrics.judgeB.avgScore > 0) {
        console.log('  ✓ v2 performs well - ready to promote');
      } else {
        console.log('  ⚠ v2 needs more evaluation');
      }
    } else {
      console.log('\n  ⏳ Need more data (minimum 10 evaluations per variant)');
    }
  }

  console.log('\n=== A/B Testing Benefits ===');
  console.log('✓ Gradual rollout minimizes risk');
  console.log('✓ Data-driven decision making');
  console.log('✓ Compare latency and accuracy');
  console.log('✓ Easy rollback if issues detected');
  console.log('✓ All metrics tracked in MLflow');
}

main().catch(console.error);
