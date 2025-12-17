import { HeadlessChatApplication } from '../src';
import * as dotenv from 'dotenv';

dotenv.config();

async function main() {
  const app = new HeadlessChatApplication({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
    mlflowTrackingUri: process.env.MLFLOW_TRACKING_URI || 'http://localhost:5000',
    mlflowExperimentName: 'mcp-server-demo',
    model: 'claude-sonnet-4-20250514'
  });

  console.log('Initializing chat application...');
  await app.initialize();
  console.log('Chat application initialized!\n');

  const toolRegistry = app.getToolRegistry();
  
  toolRegistry.registerTool({
    name: 'text_transform',
    description: 'Transform text to uppercase, lowercase, or title case',
    parameters: {
      text: {
        type: 'string',
        description: 'Text to transform'
      },
      mode: {
        type: 'string',
        description: 'Transformation mode: uppercase, lowercase, or titlecase'
      }
    },
    handler: async (args) => {
      const text = args.text as string;
      const mode = args.mode as string;

      switch (mode) {
        case 'uppercase':
          return { result: text.toUpperCase() };
        case 'lowercase':
          return { result: text.toLowerCase() };
        case 'titlecase':
          return {
            result: text.replace(/\w\S*/g, (txt) => 
              txt.charAt(0).toUpperCase() + txt.substr(1).toLowerCase()
            )
          };
        default:
          return { error: 'Invalid mode' };
      }
    }
  });

  const port = parseInt(process.env.MCP_SERVER_PORT || '3000');
  console.log(`Starting MCP server on port ${port}...`);
  await app.startMCPServer(port, true);

  console.log('\nMCP Server is running!');
  console.log(`- Health check: http://localhost:${port}/health`);
  console.log(`- List tools: POST http://localhost:${port}/mcp/list-tools`);
  console.log(`- Call tool: POST http://localhost:${port}/mcp/call-tool`);
  console.log('\nPress Ctrl+C to stop the server.');

  process.on('SIGINT', async () => {
    console.log('\n\nShutting down...');
    await app.shutdown();
    process.exit(0);
  });
}

main().catch(console.error);
