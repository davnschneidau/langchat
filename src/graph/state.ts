import { Annotation } from '@langchain/langgraph';
import { BaseMessage } from '@langchain/core/messages';
import { v4 as uuidv4 } from 'uuid';

export const GraphStateAnnotation = Annotation.Root({
  conversationId: Annotation<string>({
    reducer: (current, update) => update ?? current,
    default: () => uuidv4()
  }),
  messages: Annotation<BaseMessage[]>({
    reducer: (current, update) => current.concat(update),
    default: () => []
  }),
  summary: Annotation<string | null>({
    reducer: (current, update) => update ?? current,
    default: () => null
  }),
  context: Annotation<Record<string, unknown>>({
    reducer: (current, update) => ({ ...current, ...update }),
    default: () => ({})
  }),
  toolResults: Annotation<Array<{ toolName: string; result: unknown }>>({
    reducer: (current, update) => current.concat(update),
    default: () => []
  }),
  guardrailsPassed: Annotation<boolean>({
    reducer: (current, update) => update ?? current,
    default: () => true
  }),
  guardrailResults: Annotation<Record<string, unknown>>({
    reducer: (current, update) => ({ ...current, ...update }),
    default: () => ({})
  }),
  metadata: Annotation<Record<string, unknown>>({
    reducer: (current, update) => ({ ...current, ...update }),
    default: () => ({})
  }),
  traceId: Annotation<string>({
    reducer: (current, update) => update ?? current,
    default: () => uuidv4()
  }),
  error: Annotation<string | null>({
    reducer: (current, update) => update ?? current,
    default: () => null
  })
});

export type GraphState = typeof GraphStateAnnotation.State;

export interface ConversationContext {
  conversationId: string;
  userId?: string;
  sessionId?: string;
  preferences?: Record<string, unknown>;
  history: BaseMessage[];
  summary?: string;
  metadata?: Record<string, unknown>;
}

export class StateManager {
  private conversations: Map<string, ConversationContext> = new Map();
  private maxHistoryLength: number = 50;

  constructor(maxHistoryLength: number = 50) {
    this.maxHistoryLength = maxHistoryLength;
  }

  createConversation(
    conversationId?: string,
    userId?: string,
    metadata?: Record<string, unknown>
  ): ConversationContext {
    const id = conversationId || uuidv4();
    
    const context: ConversationContext = {
      conversationId: id,
      userId,
      sessionId: uuidv4(),
      history: [],
      metadata
    };

    this.conversations.set(id, context);
    return context;
  }

  getConversation(conversationId: string): ConversationContext | null {
    return this.conversations.get(conversationId) || null;
  }

  updateConversation(
    conversationId: string,
    updates: Partial<ConversationContext>
  ): void {
    const conversation = this.conversations.get(conversationId);
    if (conversation) {
      Object.assign(conversation, updates);
      
      if (conversation.history.length > this.maxHistoryLength) {
        conversation.history = conversation.history.slice(-this.maxHistoryLength);
      }
    }
  }

  addMessage(conversationId: string, message: BaseMessage): void {
    const conversation = this.conversations.get(conversationId);
    if (conversation) {
      conversation.history.push(message);
      
      if (conversation.history.length > this.maxHistoryLength) {
        conversation.history = conversation.history.slice(-this.maxHistoryLength);
      }
    }
  }

  deleteConversation(conversationId: string): void {
    this.conversations.delete(conversationId);
  }

  listConversations(userId?: string): ConversationContext[] {
    const conversations = Array.from(this.conversations.values());
    
    if (userId) {
      return conversations.filter(c => c.userId === userId);
    }
    
    return conversations;
  }

  getConversationCount(): number {
    return this.conversations.size;
  }

  clearAll(): void {
    this.conversations.clear();
  }

  exportConversation(conversationId: string): string | null {
    const conversation = this.conversations.get(conversationId);
    if (!conversation) return null;
    
    return JSON.stringify(conversation, null, 2);
  }

  importConversation(conversationJson: string): ConversationContext {
    const conversation = JSON.parse(conversationJson) as ConversationContext;
    this.conversations.set(conversation.conversationId, conversation);
    return conversation;
  }
}
