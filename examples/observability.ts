import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'observability-demo',
    model: 'claude-sonnet-4-20250514'
  });

  await app.initialize();

  console.log('Starting conversation with full observability...\n');

  const result1 = await app.chat('Hello! Tell me a fun fact about TypeScript.');
  console.log(`User: Hello! Tell me a fun fact about TypeScript.`);
  console.log(`Assistant: ${result1.response}\n`);

  const result2 = await app.chat(
    'Can you calculate 123 * 456?',
    result1.conversationId
  );
  console.log(`User: Can you calculate 123 * 456?`);
  console.log(`Assistant: ${result2.response}\n`);

  const observability = app.getObservability();
  const fullTrace = await observability.getFullTrace(result1.conversationId);

  console.log('=== OBSERVABILITY REPORT ===\n');

  console.log(`Total Events: ${fullTrace.events.length}`);
  console.log(`Total Spans: ${fullTrace.spans.length}\n`);

  console.log('Event Timeline:');
  fullTrace.events.forEach((event, idx) => {
    const time = new Date(event.timestamp).toISOString();
    console.log(`${idx + 1}. [${time}] ${event.eventType}`);
    
    if (event.eventType === 'tool_executed') {
      console.log(`   Tool: ${event.data.toolName}`);
      console.log(`   Duration: ${event.data.duration}ms`);
    }
    
    if (event.eventType === 'guardrail_checked') {
      console.log(`   Guardrail: ${event.data.guardrailName}`);
      console.log(`   Passed: ${event.data.passed}`);
      console.log(`   Score: ${event.data.score}`);
    }
  });

  console.log('\nSpan Information:');
  fullTrace.spans.forEach((span, idx) => {
    const duration = span.endTime ? span.endTime - span.startTime : 'ongoing';
    console.log(`${idx + 1}. ${span.name}`);
    console.log(`   Span ID: ${span.spanId}`);
    console.log(`   Duration: ${duration}ms`);
    if (span.events && span.events.length > 0) {
      console.log(`   Events: ${span.events.length}`);
    }
  });

  const exported = await app.exportConversation(result1.conversationId);
  if (exported) {
    console.log('\n=== EXPORTED CONVERSATION ===');
    console.log(exported.substring(0, 500) + '...');
  }

  await app.shutdown();
}

main().catch(console.error);
