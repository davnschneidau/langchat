import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';

export interface StreamChunk {
  content: string;
  isComplete: boolean;
  metadata?: {
    tokensUsed?: number;
    latency?: number;
  };
}

export class StreamManager {
  private model: ChatAnthropic;

  constructor(apiKey: string, model: string = 'claude-sonnet-4-20250514', temperature: number = 0.7) {
    this.model = new ChatAnthropic({
      apiKey,
      model,
      temperature,
      streaming: true
    });
  }

  async *streamResponse(
    systemPrompt: string,
    userMessage: string,
    context?: Record<string, unknown>
  ): AsyncGenerator<StreamChunk> {
    const startTime = Date.now();
    let totalContent = '';
    let tokenCount = 0;

    const messages = [
      new SystemMessage(systemPrompt),
      new HumanMessage(userMessage)
    ];

    if (context && Object.keys(context).length > 0) {
      messages.push(new SystemMessage(`Context: ${JSON.stringify(context, null, 2)}`));
    }

    try {
      const stream = await this.model.stream(messages);

      for await (const chunk of stream) {
        const content = chunk.content as string;
        totalContent += content;
        tokenCount += Math.ceil(content.length / 4);

        yield {
          content,
          isComplete: false
        };
      }

      const latency = Date.now() - startTime;

      yield {
        content: '',
        isComplete: true,
        metadata: {
          tokensUsed: tokenCount,
          latency
        }
      };
    } catch (error) {
      throw new Error(`Streaming failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async *streamWithTools(
    systemPrompt: string,
    userMessage: string,
    tools: any[],
    context?: Record<string, unknown>
  ): AsyncGenerator<StreamChunk> {
    const boundModel = this.model.bind({ tools });
    const startTime = Date.now();
    let totalContent = '';
    let tokenCount = 0;

    const messages = [
      new SystemMessage(systemPrompt),
      new HumanMessage(userMessage)
    ];

    if (context && Object.keys(context).length > 0) {
      messages.push(new SystemMessage(`Context: ${JSON.stringify(context, null, 2)}`));
    }

    try {
      const stream = await boundModel.stream(messages);

      for await (const chunk of stream) {
        if (chunk.content) {
          const content = chunk.content as string;
          totalContent += content;
          tokenCount += Math.ceil(content.length / 4);

          yield {
            content,
            isComplete: false
          };
        }

        if (chunk.tool_calls && chunk.tool_calls.length > 0) {
          yield {
            content: `\n[Tool calls: ${chunk.tool_calls.map((tc: any) => tc.name).join(', ')}]\n`,
            isComplete: false
          };
        }
      }

      const latency = Date.now() - startTime;

      yield {
        content: '',
        isComplete: true,
        metadata: {
          tokensUsed: tokenCount,
          latency
        }
      };
    } catch (error) {
      throw new Error(`Streaming with tools failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async collectStream(stream: AsyncGenerator<StreamChunk>): Promise<{
    fullContent: string;
    metadata: { tokensUsed: number; latency: number };
  }> {
    let fullContent = '';
    let metadata = { tokensUsed: 0, latency: 0 };

    for await (const chunk of stream) {
      if (!chunk.isComplete) {
        fullContent += chunk.content;
      } else if (chunk.metadata) {
        metadata = chunk.metadata as { tokensUsed: number; latency: number };
      }
    }

    return { fullContent, metadata };
  }
}
