import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'custom-tools-demo',
    model: 'claude-sonnet-4-20250514'
  });

  await app.initialize();

  const toolRegistry = app.getToolRegistry();

  toolRegistry.registerTool({
    name: 'weather_lookup',
    description: 'Get the current weather for a location',
    parameters: {
      location: {
        type: 'string',
        description: 'City name or location'
      },
      units: {
        type: 'string',
        description: 'Temperature units (celsius or fahrenheit)',
        optional: true
      }
    },
    handler: async (args) => {
      const location = args.location as string;
      const units = (args.units as string) || 'celsius';
      
      return {
        location,
        temperature: Math.floor(Math.random() * 30) + 10,
        units,
        conditions: 'Partly cloudy',
        humidity: Math.floor(Math.random() * 40) + 40
      };
    }
  });

  toolRegistry.registerTool({
    name: 'database_query',
    description: 'Query a mock database',
    parameters: {
      query: {
        type: 'string',
        description: 'SQL-like query string'
      }
    },
    handler: async (args) => {
      return {
        query: args.query,
        results: [
          { id: 1, name: 'Alice', role: 'Engineer' },
          { id: 2, name: 'Bob', role: 'Designer' }
        ],
        rowCount: 2
      };
    }
  });

  console.log('Registered custom tools:');
  console.log(toolRegistry.listToolNames());
  console.log('\n');

  const result = await app.chat(
    'What is the weather like in San Francisco? Also, can you query the database for all users?'
  );

  console.log('User: What is the weather like in San Francisco? Also, can you query the database for all users?');
  console.log(`\nAssistant: ${result.response}`);
  console.log(`\nTools used: ${result.metadata.toolsUsed}`);

  await app.shutdown();
}

main().catch(console.error);
