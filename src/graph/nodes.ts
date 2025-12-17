import { GraphState } from './state';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { ChatAnthropic } from '@langchain/anthropic';
import { GuardrailManager } from '../guardrails';
import { ToolRegistry } from '../tools';
import { MemoryManager } from '../memory';
import { ObservabilityManager } from '../observability';
import { PromptLibrary } from '../mlflow';

export class GraphNodes {
  constructor(
    private model: ChatAnthropic,
    private guardrailManager: GuardrailManager,
    private toolRegistry: ToolRegistry,
    private memoryManager: MemoryManager,
    private observability: ObservabilityManager,
    private promptLibrary: PromptLibrary
  ) {}

  async checkInputGuardrails(state: GraphState): Promise<Partial<GraphState>> {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage) {
      return state;
    }

    const content = typeof lastMessage.content === 'string' 
      ? lastMessage.content 
      : JSON.stringify(lastMessage.content);

    const result = await this.guardrailManager.checkInput(content, {
      conversationId: state.conversationId,
      messageCount: state.messages.length
    });

    this.observability.logGuardrailCheck(
      state.conversationId,
      'input_guardrails',
      result.passed,
      Object.values(result.results).reduce((sum, r) => sum + r.score, 0) / Object.keys(result.results).length
    );

    if (!result.passed) {
      return {
        guardrailsPassed: false,
        guardrailResults: result.results,
        error: 'Input failed guardrail checks'
      };
    }

    return {
      guardrailsPassed: true,
      guardrailResults: result.results
    };
  }

  async retrieveMemory(state: GraphState): Promise<Partial<GraphState>> {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage) {
      return state;
    }

    const content = typeof lastMessage.content === 'string' 
      ? lastMessage.content 
      : JSON.stringify(lastMessage.content);

    const relevantMemories = await this.memoryManager.searchMemories(
      content,
      state.conversationId,
      5
    );

    const memoryContext = relevantMemories.map(m => m.content).join('\n');

    return {
      context: {
        ...state.context,
        relevantMemories: memoryContext
      }
    };
  }

  async generateResponse(state: GraphState): Promise<Partial<GraphState>> {
    if (!state.guardrailsPassed) {
      return {
        messages: [new AIMessage({
          content: 'I cannot process this request as it failed safety checks.'
        })]
      };
    }

    const systemPrompt = await this.promptLibrary.getPrompt('system_prompt');
    const messages = [...state.messages];

    if (systemPrompt && state.context.relevantMemories) {
      const contextMessage = new SystemMessage({
        content: `Relevant context from memory:\n${state.context.relevantMemories}\n\n${systemPrompt.template}`
      });
      messages.unshift(contextMessage);
    } else if (systemPrompt) {
      messages.unshift(new SystemMessage({ content: systemPrompt.template }));
    }

    const tools = this.toolRegistry.getAllLangChainTools();
    const modelWithTools = tools.length > 0 ? this.model.bindTools(tools) : this.model;

    const response = await modelWithTools.invoke(messages);

    this.observability.logMessage(
      state.conversationId,
      'assistant',
      typeof response.content === 'string' ? response.content : JSON.stringify(response.content)
    );

    return {
      messages: [response]
    };
  }

  async executeTools(state: GraphState): Promise<Partial<GraphState>> {
    const lastMessage = state.messages[state.messages.length - 1];
    
    if (!lastMessage || !('tool_calls' in lastMessage) || !lastMessage.tool_calls) {
      return state;
    }

    const toolResults: Array<{ toolName: string; result: unknown }> = [];

    for (const toolCall of lastMessage.tool_calls) {
      const startTime = Date.now();
      
      try {
        const result = await this.toolRegistry.executeTool(
          toolCall.name,
          toolCall.args as Record<string, unknown>
        );

        toolResults.push({
          toolName: toolCall.name,
          result
        });

        this.observability.logToolExecution(
          state.conversationId,
          toolCall.name,
          toolCall.args as Record<string, unknown>,
          result,
          Date.now() - startTime
        );
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        toolResults.push({
          toolName: toolCall.name,
          result: { error: errorMessage }
        });

        this.observability.logError(
          state.conversationId,
          error instanceof Error ? error : new Error(String(error)),
          { toolName: toolCall.name }
        );
      }
    }

    return {
      toolResults: toolResults
    };
  }

  async checkOutputGuardrails(state: GraphState): Promise<Partial<GraphState>> {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage) {
      return state;
    }

    const content = typeof lastMessage.content === 'string' 
      ? lastMessage.content 
      : JSON.stringify(lastMessage.content);

    const result = await this.guardrailManager.checkOutput(content, {
      conversationId: state.conversationId,
      messageCount: state.messages.length
    });

    this.observability.logGuardrailCheck(
      state.conversationId,
      'output_guardrails',
      result.passed,
      Object.values(result.results).reduce((sum, r) => sum + r.score, 0) / Object.keys(result.results).length
    );

    if (!result.passed) {
      return {
        messages: [new AIMessage({
          content: 'I apologize, but I cannot provide that response as it failed safety checks.'
        })],
        guardrailsPassed: false,
        guardrailResults: result.results
      };
    }

    return {
      guardrailsPassed: true,
      guardrailResults: { ...state.guardrailResults, ...result.results }
    };
  }

  async storeMemory(state: GraphState): Promise<Partial<GraphState>> {
    const lastMessage = state.messages[state.messages.length - 1];
    if (!lastMessage) {
      return state;
    }

    const content = typeof lastMessage.content === 'string' 
      ? lastMessage.content 
      : JSON.stringify(lastMessage.content);

    await this.memoryManager.addMemory(
      state.conversationId,
      content,
      0.5,
      {
        role: lastMessage._getType(),
        timestamp: Date.now()
      }
    );

    return state;
  }

  shouldContinue(state: GraphState): string {
    const lastMessage = state.messages[state.messages.length - 1];
    
    if (!state.guardrailsPassed) {
      return 'end';
    }

    if (lastMessage && 'tool_calls' in lastMessage && lastMessage.tool_calls && lastMessage.tool_calls.length > 0) {
      return 'tools';
    }

    return 'end';
  }
}
