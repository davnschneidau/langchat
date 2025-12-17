import { ToolDefinition } from '../types';
import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';

export class ToolRegistry {
  private tools: Map<string, ToolDefinition> = new Map();
  private langchainTools: Map<string, DynamicStructuredTool> = new Map();

  registerTool(tool: ToolDefinition): void {
    this.tools.set(tool.name, tool);
    
    const langchainTool = new DynamicStructuredTool({
      name: tool.name,
      description: tool.description,
      schema: z.object(tool.parameters as any),
      func: async (input: Record<string, unknown>) => {
        if (!tool.handler) {
          throw new Error(`Tool ${tool.name} has no handler`);
        }
        const result = await tool.handler(input);
        return JSON.stringify(result);
      }
    });

    this.langchainTools.set(tool.name, langchainTool);
  }

  getTool(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  getLangChainTool(name: string): DynamicStructuredTool | undefined {
    return this.langchainTools.get(name);
  }

  getAllTools(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }

  getAllLangChainTools(): DynamicStructuredTool[] {
    return Array.from(this.langchainTools.values());
  }

  async executeTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Tool ${name} not found`);
    }

    if (!tool.handler) {
      throw new Error(`Tool ${name} has no handler`);
    }

    return await tool.handler(args);
  }

  removeTool(name: string): void {
    this.tools.delete(name);
    this.langchainTools.delete(name);
  }

  listToolNames(): string[] {
    return Array.from(this.tools.keys());
  }

  hasToolWithName(name: string): boolean {
    return this.tools.has(name);
  }
}

export const createDefaultTools = (): ToolDefinition[] => {
  return [
    {
      name: 'calculate',
      description: 'Perform mathematical calculations. Supports basic arithmetic and common functions.',
      parameters: {
        expression: {
          type: 'string',
          description: 'Mathematical expression to evaluate'
        }
      },
      handler: async (args: Record<string, unknown>) => {
        const expression = args.expression as string;
        try {
          const sanitized = expression.replace(/[^0-9+\-*/().]/g, '');
          const result = eval(sanitized);
          return { result, expression };
        } catch (error) {
          return { error: `Failed to evaluate: ${error}` };
        }
      }
    },
    {
      name: 'get_current_time',
      description: 'Get the current date and time',
      parameters: {
        timezone: {
          type: 'string',
          description: 'Timezone (optional)',
          optional: true
        }
      },
      handler: async (args: Record<string, unknown>) => {
        const now = new Date();
        return {
          timestamp: now.getTime(),
          iso: now.toISOString(),
          local: now.toLocaleString(),
          timezone: args.timezone || 'UTC'
        };
      }
    },
    {
      name: 'search_memory',
      description: 'Search through conversation memory for relevant information',
      parameters: {
        query: {
          type: 'string',
          description: 'Search query'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results',
          optional: true
        }
      },
      handler: async (args: Record<string, unknown>) => {
        return {
          query: args.query,
          results: [],
          message: 'Memory search not yet implemented'
        };
      }
    },
    {
      name: 'summarize_conversation',
      description: 'Generate a summary of the conversation so far',
      parameters: {
        max_length: {
          type: 'number',
          description: 'Maximum length of summary in words',
          optional: true
        }
      },
      handler: async (args: Record<string, unknown>) => {
        return {
          summary: 'Conversation summary not yet implemented',
          max_length: args.max_length || 100
        };
      }
    }
  ];
};
