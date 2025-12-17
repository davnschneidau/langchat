import { v4 as uuidv4 } from 'uuid';
import { AuditEvent, TraceSpan } from '../types';
import * as fs from 'fs/promises';
import * as path from 'path';

export class AuditLogger {
  private events: AuditEvent[] = [];
  private traces: Map<string, TraceSpan[]> = new Map();
  private logFilePath: string;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(logFilePath: string = './data/audit.log') {
    this.logFilePath = logFilePath;
  }

  async initialize(): Promise<void> {
    const dir = path.dirname(this.logFilePath);
    await fs.mkdir(dir, { recursive: true });
  }

  logEvent(
    eventType: AuditEvent['eventType'],
    conversationId: string,
    data: Record<string, unknown>,
    metadata?: Record<string, unknown>
  ): AuditEvent {
    const event: AuditEvent = {
      id: uuidv4(),
      eventType,
      conversationId,
      timestamp: Date.now(),
      data,
      metadata
    };

    this.events.push(event);
    this.writeToFile(event);

    return event;
  }

  startSpan(
    name: string,
    traceId: string,
    parentSpanId?: string,
    attributes?: Record<string, unknown>
  ): TraceSpan {
    const span: TraceSpan = {
      spanId: uuidv4(),
      traceId,
      parentSpanId,
      name,
      startTime: Date.now(),
      attributes,
      events: []
    };

    const spans = this.traces.get(traceId) || [];
    spans.push(span);
    this.traces.set(traceId, spans);

    return span;
  }

  endSpan(spanId: string, traceId: string): void {
    const spans = this.traces.get(traceId);
    if (!spans) return;

    const span = spans.find(s => s.spanId === spanId);
    if (span) {
      span.endTime = Date.now();
    }
  }

  addSpanEvent(
    spanId: string,
    traceId: string,
    eventName: string,
    attributes?: Record<string, unknown>
  ): void {
    const spans = this.traces.get(traceId);
    if (!spans) return;

    const span = spans.find(s => s.spanId === spanId);
    if (span && span.events) {
      span.events.push({
        name: eventName,
        timestamp: Date.now(),
        attributes
      });
    }
  }

  getTrace(traceId: string): TraceSpan[] {
    return this.traces.get(traceId) || [];
  }

  getEvents(conversationId?: string, eventType?: AuditEvent['eventType']): AuditEvent[] {
    let filtered = this.events;

    if (conversationId) {
      filtered = filtered.filter(e => e.conversationId === conversationId);
    }

    if (eventType) {
      filtered = filtered.filter(e => e.eventType === eventType);
    }

    return filtered;
  }

  async getEventsFromFile(
    conversationId?: string,
    eventType?: AuditEvent['eventType']
  ): Promise<AuditEvent[]> {
    try {
      const content = await fs.readFile(this.logFilePath, 'utf-8');
      const lines = content.split('\n').filter(line => line.trim());
      
      let events = lines.map(line => {
        try {
          return JSON.parse(line) as AuditEvent;
        } catch {
          return null;
        }
      }).filter(e => e !== null) as AuditEvent[];

      if (conversationId) {
        events = events.filter(e => e.conversationId === conversationId);
      }

      if (eventType) {
        events = events.filter(e => e.eventType === eventType);
      }

      return events;
    } catch (error) {
      return [];
    }
  }

  private writeToFile(event: AuditEvent): void {
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        const line = JSON.stringify(event) + '\n';
        await fs.appendFile(this.logFilePath, line, 'utf-8');
      } catch (error) {
        console.error('Failed to write audit log:', error);
      }
    });
  }

  async exportTrace(traceId: string): Promise<string> {
    const spans = this.getTrace(traceId);
    return JSON.stringify(spans, null, 2);
  }

  async exportEvents(conversationId?: string): Promise<string> {
    const events = this.getEvents(conversationId);
    return JSON.stringify(events, null, 2);
  }

  clearMemoryEvents(): void {
    this.events = [];
  }

  clearMemoryTraces(): void {
    this.traces.clear();
  }

  getEventCount(): number {
    return this.events.length;
  }

  getTraceCount(): number {
    return this.traces.size;
  }
}

export class ObservabilityManager {
  private auditLogger: AuditLogger;
  private activeTraces: Map<string, string> = new Map();

  constructor(auditLogger: AuditLogger) {
    this.auditLogger = auditLogger;
  }

  startConversationTrace(conversationId: string): string {
    const traceId = uuidv4();
    this.activeTraces.set(conversationId, traceId);
    
    this.auditLogger.logEvent(
      'conversation_started',
      conversationId,
      { traceId },
      { timestamp: Date.now() }
    );

    return traceId;
  }

  getTraceId(conversationId: string): string | undefined {
    return this.activeTraces.get(conversationId);
  }

  logMessage(
    conversationId: string,
    role: string,
    content: string,
    metadata?: Record<string, unknown>
  ): void {
    const eventType = role === 'user' ? 'message_sent' : 'message_received';
    
    this.auditLogger.logEvent(
      eventType,
      conversationId,
      { role, content, contentLength: content.length },
      metadata
    );
  }

  logToolExecution(
    conversationId: string,
    toolName: string,
    args: Record<string, unknown>,
    result: unknown,
    duration: number
  ): void {
    this.auditLogger.logEvent(
      'tool_executed',
      conversationId,
      {
        toolName,
        args,
        result,
        duration
      }
    );
  }

  logGuardrailCheck(
    conversationId: string,
    guardrailName: string,
    passed: boolean,
    score: number,
    reason?: string
  ): void {
    this.auditLogger.logEvent(
      'guardrail_checked',
      conversationId,
      {
        guardrailName,
        passed,
        score,
        reason
      }
    );
  }

  logError(
    conversationId: string,
    error: Error,
    context?: Record<string, unknown>
  ): void {
    this.auditLogger.logEvent(
      'error_occurred',
      conversationId,
      {
        error: error.message,
        stack: error.stack,
        ...context
      }
    );
  }

  async getConversationTimeline(conversationId: string): Promise<AuditEvent[]> {
    return this.auditLogger.getEvents(conversationId);
  }

  async getFullTrace(conversationId: string): Promise<{
    events: AuditEvent[];
    spans: TraceSpan[];
  }> {
    const traceId = this.activeTraces.get(conversationId);
    const events = this.auditLogger.getEvents(conversationId);
    const spans = traceId ? this.auditLogger.getTrace(traceId) : [];

    return { events, spans };
  }
}
