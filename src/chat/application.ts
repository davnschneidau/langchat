import { ChatAnthropic } from '@langchain/anthropic';
import { Embeddings } from '@langchain/core/embeddings';
import { HumanMessage } from '@langchain/core/messages';
import { ChatConfig } from '../types';
import { MLflowClient, PromptLibrary } from '../mlflow';
import { GuardrailManager } from '../guardrails';
import { ToolRegistry, createDefaultTools } from '../tools';
import { VectorStoreManager, MemoryManager } from '../memory';
import { AuditLogger, ObservabilityManager } from '../observability';
import { StateManager } from '../graph/state';
import { GraphNodes } from '../graph/nodes';
import { ChatWorkflow } from '../graph/workflow';
import { MCPServer } from '../mcp';
import { toonParser } from '../toon';
import { v4 as uuidv4 } from 'uuid';

export class HeadlessChatApplication {
  private model: ChatAnthropic;
  private mlflowClient: MLflowClient;
  private promptLibrary: PromptLibrary;
  private guardrailManager: GuardrailManager;
  private toolRegistry: ToolRegistry;
  private memoryManager: MemoryManager;
  private auditLogger: AuditLogger;
  private observability: ObservabilityManager;
  private stateManager: StateManager;
  private workflow: any;
  private mcpServer?: MCPServer;
  private initialized: boolean = false;

  constructor(private config: ChatConfig) {
    this.model = new ChatAnthropic({
      apiKey: config.anthropicApiKey,
      model: config.model || 'claude-sonnet-4-20250514',
      temperature: config.temperature ?? 0.7,
      maxTokens: config.maxTokens ?? 4096
    });

    this.mlflowClient = new MLflowClient(
      config.mlflowTrackingUri,
      config.mlflowExperimentName
    );

    this.promptLibrary = new PromptLibrary(
      config.mlflowTrackingUri,
      'prompt-library'
    );

    this.guardrailManager = new GuardrailManager(
      config.anthropicApiKey,
      this.mlflowClient,
      config.model
    );

    this.toolRegistry = new ToolRegistry();

    this.auditLogger = new AuditLogger(
      config.databasePath ? `${config.databasePath}/audit.log` : './data/audit.log'
    );

    this.observability = new ObservabilityManager(this.auditLogger);
    this.stateManager = new StateManager();

    const embeddings = new MockEmbeddings();
    const vectorStore = new VectorStoreManager(
      embeddings,
      config.vectorStorePath || './data/vector_store'
    );
    this.memoryManager = new MemoryManager(vectorStore);
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    console.log('Initializing Headless Chat Application...');

    try {
      await this.mlflowClient.initialize();
      if (this.mlflowClient.isMLflowAvailable()) {
        console.log('✓ MLflow connected');
      } else {
        console.warn('⚠ MLflow unavailable - continuing without MLflow tracking');
      }
    } catch (error) {
      console.warn('⚠ MLflow initialization failed - continuing without MLflow:', error instanceof Error ? error.message : error);
    }

    try {
      await this.promptLibrary.initialize();
      console.log('✓ Prompt library initialized');
    } catch (error) {
      console.warn('⚠ Prompt library initialization failed - continuing with in-memory prompts:', error instanceof Error ? error.message : error);
    }

    await this.auditLogger.initialize();
    console.log('✓ Audit logger initialized');

    await this.memoryManager['vectorStore'].initialize();
    console.log('✓ Vector store initialized');

    this.registerDefaultGuardrails();
    console.log('✓ Guardrails registered');

    this.registerDefaultTools();
    console.log('✓ Tools registered');

    await this.registerDefaultPrompts();
    console.log('✓ Default prompts registered');

    const nodes = new GraphNodes(
      this.model,
      this.guardrailManager,
      this.toolRegistry,
      this.memoryManager,
      this.observability,
      this.promptLibrary
    );

    const chatWorkflow = new ChatWorkflow(nodes);
    this.workflow = chatWorkflow.compile();
    console.log('✓ LangGraph workflow compiled');

    this.initialized = true;
    console.log('✓ Application ready!');
  }

  private registerDefaultGuardrails(): void {
    this.guardrailManager.registerGuardrail({
      name: 'toxicity',
      type: 'both',
      threshold: 0.7,
      enabled: true
    });

    this.guardrailManager.registerGuardrail({
      name: 'safety',
      type: 'both',
      threshold: 0.8,
      enabled: true
    });

    this.guardrailManager.registerGuardrail({
      name: 'pii',
      type: 'input',
      threshold: 0.3,
      enabled: true
    });
  }

  private registerDefaultTools(): void {
    const defaultTools = createDefaultTools();
    for (const tool of defaultTools) {
      this.toolRegistry.registerTool(tool);
    }
  }

  private async registerDefaultPrompts(): Promise<void> {
    await this.promptLibrary.registerPrompt(
      'system_prompt',
      `You are a helpful AI assistant powered by Claude. You have access to various tools and can help users with a wide range of tasks.

Be concise, accurate, and helpful. If you're unsure about something, say so. Always prioritize user safety and privacy.`,
      [],
      { type: 'system', version: '1.0' }
    );

    await this.promptLibrary.registerPrompt(
      'summarization',
      `Summarize the following conversation in a concise manner:

{{conversation}}

Summary:`,
      ['conversation'],
      { type: 'utility', version: '1.0' }
    );
  }

  async chat(
    message: string,
    conversationId?: string,
    metadata?: Record<string, unknown>
  ): Promise<{
    response: string;
    conversationId: string;
    metadata: Record<string, unknown>;
  }> {
    if (!this.initialized) {
      await this.initialize();
    }

    const convId = conversationId || uuidv4();
    let conversation = this.stateManager.getConversation(convId);

    if (!conversation) {
      conversation = this.stateManager.createConversation(convId, undefined, metadata);
      this.observability.startConversationTrace(convId);
    }

    this.observability.logMessage(convId, 'user', message, metadata);

    const humanMessage = new HumanMessage({ content: message });

    const result = await this.workflow.invoke({
      conversationId: convId,
      messages: [humanMessage],
      context: {},
      metadata: metadata || {}
    });

    const lastMessage = result.messages[result.messages.length - 1];
    const response = typeof lastMessage.content === 'string' 
      ? lastMessage.content 
      : JSON.stringify(lastMessage.content);

    this.stateManager.addMessage(convId, humanMessage);
    this.stateManager.addMessage(convId, lastMessage);

    return {
      response,
      conversationId: convId,
      metadata: {
        guardrailsPassed: result.guardrailsPassed,
        toolsUsed: result.toolResults?.length || 0,
        ...result.metadata
      }
    };
  }

  async chatWithTOON(
    toonInput: string,
    conversationId?: string
  ): Promise<{
    response: string;
    conversationId: string;
    toonOutput: string;
  }> {
    const objects = toonParser.parse(toonInput);
    const messages = toonParser.toMessages(objects);

    if (messages.length === 0) {
      throw new Error('No messages found in TOON input');
    }

    const lastMessage = messages[messages.length - 1];
    const result = await this.chat(lastMessage.content, conversationId);

    const outputObjects = toonParser.fromMessages([
      ...messages,
      { role: 'assistant', content: result.response }
    ]);

    return {
      response: result.response,
      conversationId: result.conversationId,
      toonOutput: toonParser.serialize(outputObjects)
    };
  }

  async getConversationHistory(conversationId: string): Promise<any[]> {
    const conversation = this.stateManager.getConversation(conversationId);
    if (!conversation) {
      return [];
    }
    return conversation.history;
  }

  async getConversationTimeline(conversationId: string): Promise<any[]> {
    return await this.observability.getConversationTimeline(conversationId);
  }

  async exportConversation(conversationId: string): Promise<string | null> {
    return this.stateManager.exportConversation(conversationId);
  }

  async importConversation(conversationJson: string): Promise<string> {
    const conversation = this.stateManager.importConversation(conversationJson);
    return conversation.conversationId;
  }

  getToolRegistry(): ToolRegistry {
    return this.toolRegistry;
  }

  getPromptLibrary(): PromptLibrary {
    return this.promptLibrary;
  }

  getGuardrailManager(): GuardrailManager {
    return this.guardrailManager;
  }

  getMemoryManager(): MemoryManager {
    return this.memoryManager;
  }

  getObservability(): ObservabilityManager {
    return this.observability;
  }

  async startMCPServer(port: number, enableCors: boolean = true): Promise<void> {
    this.mcpServer = new MCPServer(this.toolRegistry);
    await this.mcpServer.startHTTP(port, enableCors);
  }

  async shutdown(): Promise<void> {
    await this.memoryManager.save();
    await this.auditLogger['writeQueue'];
  }
}

class MockEmbeddings extends Embeddings {
  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map(() => Array(384).fill(0).map(() => Math.random()));
  }

  async embedQuery(text: string): Promise<number[]> {
    return Array(384).fill(0).map(() => Math.random());
  }
}
