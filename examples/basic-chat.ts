import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'chat-demo',
    model: 'claude-sonnet-4-20250514',
    temperature: 0.7,
    maxTokens: 4096,
    vectorStorePath: './data/vector_store',
    databasePath: './data'
  });

  console.log('Initializing chat application...');
  await app.initialize();
  console.log('Chat application initialized!\n');

  const result1 = await app.chat(
    'Hello! Can you help me calculate 25 * 37?'
  );

  console.log('User: Hello! Can you help me calculate 25 * 37?');
  console.log(`Assistant: ${result1.response}`);
  console.log(`Conversation ID: ${result1.conversationId}\n`);

  const result2 = await app.chat(
    'What is the current time?',
    result1.conversationId
  );

  console.log('User: What is the current time?');
  console.log(`Assistant: ${result2.response}\n`);

  const timeline = await app.getConversationTimeline(result1.conversationId);
  console.log(`\nConversation Timeline (${timeline.length} events):`);
  timeline.forEach(event => {
    console.log(`- ${event.eventType} at ${new Date(event.timestamp).toISOString()}`);
  });

  await app.shutdown();
  console.log('\nChat application shut down successfully.');
}

main().catch(console.error);
