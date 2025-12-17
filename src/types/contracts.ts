import { z } from 'zod';

export const MessageRoleSchema = z.enum(['user', 'assistant', 'system', 'tool']);
export type MessageRole = z.infer<typeof MessageRoleSchema>;

export const MessageSchema = z.object({
  id: z.string().uuid(),
  role: MessageRoleSchema,
  content: z.string(),
  timestamp: z.number(),
  metadata: z.record(z.unknown()).optional(),
  toolCalls: z.array(z.object({
    id: z.string(),
    name: z.string(),
    arguments: z.record(z.unknown())
  })).optional(),
  toolResults: z.array(z.object({
    toolCallId: z.string(),
    result: z.unknown(),
    error: z.string().optional()
  })).optional()
});
export type Message = z.infer<typeof MessageSchema>;

export const ConversationStateSchema = z.object({
  conversationId: z.string().uuid(),
  messages: z.array(MessageSchema),
  metadata: z.record(z.unknown()).optional(),
  summary: z.string().optional(),
  createdAt: z.number(),
  updatedAt: z.number()
});
export type ConversationState = z.infer<typeof ConversationStateSchema>;

export const PromptVersionSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  version: z.string(),
  template: z.string(),
  variables: z.array(z.string()),
  metadata: z.record(z.unknown()).optional(),
  createdAt: z.number(),
  mlflowRunId: z.string().optional()
});
export type PromptVersion = z.infer<typeof PromptVersionSchema>;

export const ToolDefinitionSchema = z.object({
  name: z.string(),
  description: z.string(),
  parameters: z.record(z.unknown()),
  handler: z.function().args(z.record(z.unknown())).returns(z.promise(z.unknown())).optional(),
  metadata: z.record(z.unknown()).optional()
});
export type ToolDefinition = z.infer<typeof ToolDefinitionSchema>;

export const GuardrailResultSchema = z.object({
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  reason: z.string().optional(),
  metadata: z.record(z.unknown()).optional()
});
export type GuardrailResult = z.infer<typeof GuardrailResultSchema>;

export const AuditEventSchema = z.object({
  id: z.string().uuid(),
  eventType: z.enum([
    'conversation_started',
    'message_sent',
    'message_received',
    'tool_executed',
    'guardrail_checked',
    'prompt_loaded',
    'error_occurred',
    'state_updated'
  ]),
  conversationId: z.string().uuid(),
  timestamp: z.number(),
  data: z.record(z.unknown()),
  metadata: z.record(z.unknown()).optional()
});
export type AuditEvent = z.infer<typeof AuditEventSchema>;

export const TraceSpanSchema = z.object({
  spanId: z.string().uuid(),
  traceId: z.string().uuid(),
  parentSpanId: z.string().uuid().optional(),
  name: z.string(),
  startTime: z.number(),
  endTime: z.number().optional(),
  attributes: z.record(z.unknown()).optional(),
  events: z.array(z.object({
    name: z.string(),
    timestamp: z.number(),
    attributes: z.record(z.unknown()).optional()
  })).optional()
});
export type TraceSpan = z.infer<typeof TraceSpanSchema>;

export const MemoryEntrySchema = z.object({
  id: z.string().uuid(),
  conversationId: z.string().uuid(),
  content: z.string(),
  embedding: z.array(z.number()).optional(),
  metadata: z.record(z.unknown()).optional(),
  timestamp: z.number(),
  importance: z.number().min(0).max(1).optional()
});
export type MemoryEntry = z.infer<typeof MemoryEntrySchema>;

export const TOONObjectSchema = z.object({
  type: z.string(),
  properties: z.record(z.unknown()),
  metadata: z.record(z.unknown()).optional()
});
export type TOONObject = z.infer<typeof TOONObjectSchema>;
