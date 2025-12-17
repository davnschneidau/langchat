import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'toon-demo',
    model: 'claude-sonnet-4-20250514'
  });

  console.log('Initializing chat application...');
  await app.initialize();
  console.log('Chat application initialized!\n');

  const toonInput = `@message user_query
:role user
:content What are the benefits of using TypeScript over JavaScript?

@message context
:role system
:content Please provide a concise answer focusing on type safety and developer experience.`;

  console.log('TOON Input:');
  console.log(toonInput);
  console.log('\n---\n');

  const result = await app.chatWithTOON(toonInput);

  console.log('TOON Output:');
  console.log(result.toonOutput);
  console.log('\n---\n');
  console.log(`Response: ${result.response}`);

  await app.shutdown();
}

main().catch(console.error);
