import { HNSWLib } from '@langchain/community/vectorstores/hnswlib';
import { Embeddings } from '@langchain/core/embeddings';
import { Document } from '@langchain/core/documents';
import { MemoryEntry } from '../types';
import { v4 as uuidv4 } from 'uuid';

export interface VectorStoreInterface {
  addDocuments(documents: Document[]): Promise<void>;
  similaritySearch(query: string, k: number): Promise<Document[]>;
  save(path: string): Promise<void>;
  load(path: string): Promise<void>;
}

export class VectorStoreManager {
  private store: HNSWLib | null = null;
  private embeddings: Embeddings;
  private storePath: string;
  private memoryEntries: Map<string, MemoryEntry> = new Map();

  constructor(embeddings: Embeddings, storePath: string) {
    this.embeddings = embeddings;
    this.storePath = storePath;
  }

  async initialize(): Promise<void> {
    try {
      this.store = await HNSWLib.load(this.storePath, this.embeddings);
    } catch (error) {
      this.store = await HNSWLib.fromDocuments([], this.embeddings);
    }
  }

  async addMemory(entry: MemoryEntry): Promise<void> {
    if (!this.store) {
      throw new Error('Vector store not initialized');
    }

    const document = new Document({
      pageContent: entry.content,
      metadata: {
        id: entry.id,
        conversationId: entry.conversationId,
        timestamp: entry.timestamp,
        importance: entry.importance,
        ...entry.metadata
      }
    });

    await this.store.addDocuments([document]);
    this.memoryEntries.set(entry.id, entry);
  }

  async searchMemories(
    query: string,
    conversationId?: string,
    k: number = 5
  ): Promise<MemoryEntry[]> {
    if (!this.store) {
      throw new Error('Vector store not initialized');
    }

    const results = await this.store.similaritySearch(query, k * 2);
    
    let filteredResults = results;
    if (conversationId) {
      filteredResults = results.filter(
        doc => doc.metadata.conversationId === conversationId
      );
    }

    return filteredResults.slice(0, k).map(doc => {
      const entry = this.memoryEntries.get(doc.metadata.id);
      if (entry) {
        return entry;
      }
      
      return {
        id: doc.metadata.id || uuidv4(),
        conversationId: doc.metadata.conversationId,
        content: doc.pageContent,
        timestamp: doc.metadata.timestamp,
        importance: doc.metadata.importance,
        metadata: doc.metadata
      };
    });
  }

  async save(): Promise<void> {
    if (!this.store) {
      throw new Error('Vector store not initialized');
    }
    await this.store.save(this.storePath);
  }

  async getMemoryById(id: string): Promise<MemoryEntry | null> {
    return this.memoryEntries.get(id) || null;
  }

  async deleteMemory(id: string): Promise<void> {
    this.memoryEntries.delete(id);
  }

  async clear(): Promise<void> {
    this.store = await HNSWLib.fromDocuments([], this.embeddings);
    this.memoryEntries.clear();
  }

  getMemoryCount(): number {
    return this.memoryEntries.size;
  }

  async exportMemories(): Promise<MemoryEntry[]> {
    return Array.from(this.memoryEntries.values());
  }

  async importMemories(entries: MemoryEntry[]): Promise<void> {
    for (const entry of entries) {
      await this.addMemory(entry);
    }
  }
}

export class MemoryManager {
  private vectorStore: VectorStoreManager;
  private conversationMemories: Map<string, MemoryEntry[]> = new Map();
  private maxMemoriesPerConversation: number = 100;

  constructor(vectorStore: VectorStoreManager, maxMemoriesPerConversation: number = 100) {
    this.vectorStore = vectorStore;
    this.maxMemoriesPerConversation = maxMemoriesPerConversation;
  }

  async addMemory(
    conversationId: string,
    content: string,
    importance: number = 0.5,
    metadata?: Record<string, unknown>
  ): Promise<MemoryEntry> {
    const entry: MemoryEntry = {
      id: uuidv4(),
      conversationId,
      content,
      timestamp: Date.now(),
      importance,
      metadata
    };

    await this.vectorStore.addMemory(entry);

    const memories = this.conversationMemories.get(conversationId) || [];
    memories.push(entry);
    
    if (memories.length > this.maxMemoriesPerConversation) {
      memories.sort((a, b) => (b.importance || 0) - (a.importance || 0));
      const toRemove = memories.splice(this.maxMemoriesPerConversation);
      for (const mem of toRemove) {
        await this.vectorStore.deleteMemory(mem.id);
      }
    }

    this.conversationMemories.set(conversationId, memories);

    return entry;
  }

  async searchMemories(
    query: string,
    conversationId?: string,
    k: number = 5
  ): Promise<MemoryEntry[]> {
    return await this.vectorStore.searchMemories(query, conversationId, k);
  }

  async getConversationMemories(conversationId: string): Promise<MemoryEntry[]> {
    return this.conversationMemories.get(conversationId) || [];
  }

  async clearConversationMemories(conversationId: string): Promise<void> {
    const memories = this.conversationMemories.get(conversationId) || [];
    for (const memory of memories) {
      await this.vectorStore.deleteMemory(memory.id);
    }
    this.conversationMemories.delete(conversationId);
  }

  async save(): Promise<void> {
    await this.vectorStore.save();
  }

  async summarizeMemories(conversationId: string): Promise<string> {
    const memories = await this.getConversationMemories(conversationId);
    if (memories.length === 0) {
      return 'No memories found for this conversation.';
    }

    const sortedMemories = memories.sort((a, b) => b.timestamp - a.timestamp);
    const recentMemories = sortedMemories.slice(0, 10);
    
    return recentMemories.map(m => m.content).join('\n');
  }
}
