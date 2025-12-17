import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { MemoryManager } from './vector-store';

export interface MemorySummary {
  conversationId: string;
  summary: string;
  keyPoints: string[];
  entities: string[];
  topics: string[];
  createdAt: number;
  messageCount: number;
}

export interface MemoryDecayConfig {
  enabled: boolean;
  halfLife: number;
  minImportance: number;
}

export class AdvancedMemoryManager {
  private memoryManager: MemoryManager;
  private model: ChatAnthropic;
  private summaries: Map<string, MemorySummary> = new Map();
  private decayConfig: MemoryDecayConfig;

  constructor(
    memoryManager: MemoryManager,
    apiKey: string,
    model: string = 'claude-sonnet-4-20250514',
    decayConfig?: Partial<MemoryDecayConfig>
  ) {
    this.memoryManager = memoryManager;
    this.model = new ChatAnthropic({
      apiKey,
      model,
      temperature: 0.3,
      maxTokens: 2048
    });
    
    this.decayConfig = {
      enabled: decayConfig?.enabled ?? true,
      halfLife: decayConfig?.halfLife ?? 7 * 24 * 60 * 60 * 1000, // 7 days
      minImportance: decayConfig?.minImportance ?? 0.1
    };
  }

  async summarizeConversation(
    conversationId: string,
    messages: Array<{ role: string; content: string }>
  ): Promise<MemorySummary> {
    const conversationText = messages
      .map(m => `${m.role}: ${m.content}`)
      .join('\n\n');

    const summaryPrompt = `Analyze the following conversation and provide a structured summary.

Conversation:
${conversationText}

Provide a JSON response with:
{
  "summary": "A concise 2-3 sentence summary of the conversation",
  "keyPoints": ["Key point 1", "Key point 2", ...],
  "entities": ["Person/organization names mentioned"],
  "topics": ["Main topics discussed"]
}

Only respond with the JSON object.`;

    const response = await this.model.invoke([
      new SystemMessage('You are a conversation analyzer. Respond only with JSON.'),
      new HumanMessage(summaryPrompt)
    ]);

    const jsonMatch = (response.content as string).match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Failed to parse summary response');
    }

    const parsed = JSON.parse(jsonMatch[0]);

    const summary: MemorySummary = {
      conversationId,
      summary: parsed.summary,
      keyPoints: parsed.keyPoints || [],
      entities: parsed.entities || [],
      topics: parsed.topics || [],
      createdAt: Date.now(),
      messageCount: messages.length
    };

    this.summaries.set(conversationId, summary);

    await this.memoryManager.addMemory(
      conversationId,
      `Conversation Summary: ${summary.summary}. Key topics: ${summary.topics.join(', ')}`,
      1.0,
      {
        type: 'summary',
        keyPoints: summary.keyPoints,
        entities: summary.entities,
        topics: summary.topics
      }
    );

    return summary;
  }

  async getSummary(conversationId: string): Promise<MemorySummary | null> {
    return this.summaries.get(conversationId) || null;
  }

  async deduplicateMemories(conversationId: string, threshold: number = 0.95): Promise<number> {
    const memories = await this.memoryManager.searchMemories('', conversationId, 1000);
    
    const duplicates: Set<string> = new Set();
    
    for (let i = 0; i < memories.length; i++) {
      if (duplicates.has(memories[i].id)) continue;
      
      for (let j = i + 1; j < memories.length; j++) {
        if (duplicates.has(memories[j].id)) continue;
        
        const similarity = this.calculateSimilarity(
          memories[i].content,
          memories[j].content
        );
        
        if (similarity > threshold) {
          const keepIndex = memories[i].importance >= memories[j].importance ? i : j;
          const removeIndex = keepIndex === i ? j : i;
          duplicates.add(memories[removeIndex].id);
        }
      }
    }

    return duplicates.size;
  }

  async applyMemoryDecay(conversationId: string): Promise<number> {
    if (!this.decayConfig.enabled) {
      return 0;
    }

    const memories = await this.memoryManager.searchMemories('', conversationId, 1000);
    const now = Date.now();
    let decayedCount = 0;

    for (const memory of memories) {
      const age = now - memory.timestamp;
      const decayFactor = Math.exp(-age / this.decayConfig.halfLife);
      const decayedImportance = memory.importance * decayFactor;

      if (decayedImportance < this.decayConfig.minImportance) {
        decayedCount++;
      }
    }

    return decayedCount;
  }

  async extractKeyInformation(
    conversationId: string,
    messages: Array<{ role: string; content: string }>
  ): Promise<{
    facts: string[];
    preferences: string[];
    decisions: string[];
    actionItems: string[];
  }> {
    const conversationText = messages
      .map(m => `${m.role}: ${m.content}`)
      .join('\n\n');

    const extractionPrompt = `Extract key information from this conversation.

Conversation:
${conversationText}

Provide a JSON response with:
{
  "facts": ["Factual statements or information shared"],
  "preferences": ["User preferences or opinions expressed"],
  "decisions": ["Decisions made during the conversation"],
  "actionItems": ["Action items or next steps mentioned"]
}

Only respond with the JSON object.`;

    const response = await this.model.invoke([
      new SystemMessage('You are an information extractor. Respond only with JSON.'),
      new HumanMessage(extractionPrompt)
    ]);

    const jsonMatch = (response.content as string).match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('Failed to parse extraction response');
    }

    const parsed = JSON.parse(jsonMatch[0]);

    for (const fact of parsed.facts || []) {
      await this.memoryManager.addMemory(
        conversationId,
        `Fact: ${fact}`,
        0.9,
        { type: 'fact' }
      );
    }

    for (const pref of parsed.preferences || []) {
      await this.memoryManager.addMemory(
        conversationId,
        `Preference: ${pref}`,
        0.95,
        { type: 'preference' }
      );
    }

    for (const decision of parsed.decisions || []) {
      await this.memoryManager.addMemory(
        conversationId,
        `Decision: ${decision}`,
        1.0,
        { type: 'decision' }
      );
    }

    for (const action of parsed.actionItems || []) {
      await this.memoryManager.addMemory(
        conversationId,
        `Action Item: ${action}`,
        1.0,
        { type: 'action_item' }
      );
    }

    return parsed;
  }

  async consolidateMemories(
    conversationId: string,
    maxMemories: number = 50
  ): Promise<void> {
    const memories = await this.memoryManager.searchMemories('', conversationId, 1000);
    
    if (memories.length <= maxMemories) {
      return;
    }

    memories.sort((a, b) => {
      const scoreA = a.importance * (1 - (Date.now() - a.timestamp) / (30 * 24 * 60 * 60 * 1000));
      const scoreB = b.importance * (1 - (Date.now() - b.timestamp) / (30 * 24 * 60 * 60 * 1000));
      return scoreB - scoreA;
    });

    const toKeep = memories.slice(0, maxMemories);
    const toConsolidate = memories.slice(maxMemories);

    if (toConsolidate.length > 0) {
      const consolidatedText = toConsolidate
        .map(m => m.content)
        .join('. ');

      const consolidationPrompt = `Consolidate the following memories into a single concise summary:

${consolidatedText}

Provide a 2-3 sentence summary that captures the essential information.`;

      const response = await this.model.invoke([
        new HumanMessage(consolidationPrompt)
      ]);

      await this.memoryManager.addMemory(
        conversationId,
        `Consolidated Memory: ${response.content}`,
        0.8,
        { type: 'consolidated', originalCount: toConsolidate.length }
      );
    }
  }

  async getCrossConversationMemories(
    userId: string,
    query: string,
    limit: number = 5
  ): Promise<Array<{ conversationId: string; content: string; relevance: number }>> {
    return [];
  }

  private calculateSimilarity(text1: string, text2: string): number {
    const words1 = new Set(text1.toLowerCase().split(/\s+/));
    const words2 = new Set(text2.toLowerCase().split(/\s+/));
    
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    
    return intersection.size / union.size;
  }

  getDecayConfig(): MemoryDecayConfig {
    return { ...this.decayConfig };
  }

  updateDecayConfig(config: Partial<MemoryDecayConfig>): void {
    this.decayConfig = { ...this.decayConfig, ...config };
  }
}
