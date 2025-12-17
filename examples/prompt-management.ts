import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'prompt-management-demo',
    model: 'claude-sonnet-4-20250514'
  });

  await app.initialize();

  const promptLibrary = app.getPromptLibrary();

  await promptLibrary.registerPrompt(
    'code_review',
    `You are an expert code reviewer. Review the following code and provide constructive feedback:

Code Language: {{language}}
Code:
{{code}}

Please provide:
1. Overall assessment
2. Potential issues or bugs
3. Suggestions for improvement
4. Best practices recommendations`,
    ['language', 'code'],
    { category: 'development', version: '1.0' }
  );

  await promptLibrary.registerPrompt(
    'creative_writing',
    `You are a creative writing assistant. Help the user with their writing task:

Genre: {{genre}}
Topic: {{topic}}

Please provide creative and engaging content that matches the genre and topic.`,
    ['genre', 'topic'],
    { category: 'creative', version: '1.0' }
  );

  console.log('Registered prompts:');
  const prompts = await promptLibrary.listPrompts();
  console.log(prompts);
  console.log('\n');

  const codeReviewPrompt = await promptLibrary.getPrompt('code_review');
  if (codeReviewPrompt) {
    const rendered = promptLibrary.renderPrompt(codeReviewPrompt, {
      language: 'TypeScript',
      code: `function add(a, b) {
  return a + b;
}`
    });

    console.log('Rendered code review prompt:');
    console.log(rendered);
    console.log('\n');
  }

  const versions = await promptLibrary.getAllVersions('system_prompt');
  console.log(`System prompt versions: ${versions.length}`);
  versions.forEach(v => {
    console.log(`- ${v.version} (created: ${new Date(v.createdAt).toISOString()})`);
  });

  await app.shutdown();
}

main().catch(console.error);
