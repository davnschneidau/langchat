import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool
} from '@modelcontextprotocol/sdk/types.js';
import { ToolRegistry } from '../tools';
import express, { Express } from 'express';
import cors from 'cors';

export class MCPServer {
  private server: Server;
  private toolRegistry: ToolRegistry;
  private app?: Express;
  private port?: number;

  constructor(
    toolRegistry: ToolRegistry,
    serverName: string = 'headless-chat-mcp',
    version: string = '1.0.0'
  ) {
    this.toolRegistry = toolRegistry;
    
    this.server = new Server(
      {
        name: serverName,
        version: version
      },
      {
        capabilities: {
          tools: {}
        }
      }
    );

    this.setupHandlers();
  }

  private setupHandlers(): void {
    this.server.setRequestHandler(ListToolsRequestSchema, async () => {
      const tools = this.toolRegistry.getAllTools();
      
      return {
        tools: tools.map(tool => ({
          name: tool.name,
          description: tool.description,
          inputSchema: {
            type: 'object',
            properties: tool.parameters,
            required: Object.keys(tool.parameters).filter(
              key => !(tool.parameters[key] as any).optional
            )
          }
        } as Tool))
      };
    });

    this.server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;

      try {
        const result = await this.toolRegistry.executeTool(
          name,
          args as Record<string, unknown>
        );

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2)
            }
          ]
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Error executing tool: ${error instanceof Error ? error.message : String(error)}`
            }
          ],
          isError: true
        };
      }
    });
  }

  async startStdio(): Promise<void> {
    const transport = new StdioServerTransport();
    await this.server.connect(transport);
    console.error('MCP Server running on stdio');
  }

  async startHTTP(port: number, enableCors: boolean = true): Promise<void> {
    this.port = port;
    this.app = express();

    if (enableCors) {
      this.app.use(cors());
    }

    this.app.use(express.json());

    this.app.post('/mcp/list-tools', async (req, res) => {
      try {
        const tools = this.toolRegistry.getAllTools();
        res.json({
          tools: tools.map(tool => ({
            name: tool.name,
            description: tool.description,
            inputSchema: {
              type: 'object',
              properties: tool.parameters,
              required: Object.keys(tool.parameters).filter(
                key => !(tool.parameters[key] as any).optional
              )
            }
          }))
        });
      } catch (error) {
        res.status(500).json({
          error: error instanceof Error ? error.message : String(error)
        });
      }
    });

    this.app.post('/mcp/call-tool', async (req, res) => {
      try {
        const { name, arguments: args } = req.body;
        
        const result = await this.toolRegistry.executeTool(
          name,
          args as Record<string, unknown>
        );

        res.json({
          content: [
            {
              type: 'text',
              text: JSON.stringify(result, null, 2)
            }
          ]
        });
      } catch (error) {
        res.status(500).json({
          content: [
            {
              type: 'text',
              text: `Error executing tool: ${error instanceof Error ? error.message : String(error)}`
            }
          ],
          isError: true
        });
      }
    });

    this.app.get('/health', (req, res) => {
      res.json({ status: 'healthy', tools: this.toolRegistry.listToolNames() });
    });

    return new Promise((resolve) => {
      this.app!.listen(port, () => {
        console.log(`MCP Server running on HTTP at http://localhost:${port}`);
        resolve();
      });
    });
  }

  getServer(): Server {
    return this.server;
  }

  getExpressApp(): Express | undefined {
    return this.app;
  }
}

export class MCPClientConnector {
  private connectedServers: Map<string, any> = new Map();

  async connectToServer(
    name: string,
    url: string
  ): Promise<void> {
    this.connectedServers.set(name, { url, connected: true });
  }

  async listTools(serverName: string): Promise<any[]> {
    const server = this.connectedServers.get(serverName);
    if (!server) {
      throw new Error(`Server ${serverName} not connected`);
    }

    return [];
  }

  async callTool(
    serverName: string,
    toolName: string,
    args: Record<string, unknown>
  ): Promise<unknown> {
    const server = this.connectedServers.get(serverName);
    if (!server) {
      throw new Error(`Server ${serverName} not connected`);
    }

    return { result: 'Not implemented' };
  }

  listConnectedServers(): string[] {
    return Array.from(this.connectedServers.keys());
  }

  disconnectServer(name: string): void {
    this.connectedServers.delete(name);
  }
}
