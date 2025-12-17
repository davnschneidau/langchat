# Architecture Documentation

## System Overview

This headless chat application is built with a modular, event-driven architecture that emphasizes observability, safety, and extensibility.

## Core Principles

1. **Separation of Concerns**: Each module has a single, well-defined responsibility
2. **Event Sourcing**: All operations generate audit events for full traceability
3. **Type Safety**: Zod schemas validate all data at runtime
4. **Observability First**: Built-in tracing, logging, and metrics
5. **Extensibility**: Plugin architecture for tools, guardrails, and memory stores

## Module Architecture

### 1. Types & Contracts (`src/types/`)

**Purpose**: Define data structures and validation schemas

**Key Components**:
- `contracts.ts`: Zod schemas for all data types
- `index.ts`: Configuration interfaces

**Design Decisions**:
- Use Zod for runtime validation
- Immutable data structures
- Explicit optional fields

### 2. TOON Parser (`src/toon/`)

**Purpose**: Parse and serialize Token Oriented Object Notation

**Key Components**:
- `parser.ts`: TOON format parser and serializer

**Design Decisions**:
- Support for nested properties
- Type inference for primitives
- Bidirectional conversion (TOON ↔ Messages)

### 3. MLflow Integration (`src/mlflow/`)

**Purpose**: Experiment tracking, prompt management, and LLM judges

**Key Components**:
- `client.ts`: MLflow REST API client
- `prompt-library.ts`: Versioned prompt management
- `llm-judge.ts`: LLM-based content evaluation

**Design Decisions**:
- REST API over Python SDK for portability
- Prompt versioning with automatic incrementing
- Async batch logging for performance

**Flow**:
```
Application → MLflowClient → MLflow Server
                ↓
         PromptLibrary → Versioned Prompts
                ↓
         LLMJudge → Content Evaluation
```

### 4. Guardrails (`src/guardrails/`)

**Purpose**: Content safety and policy enforcement

**Key Components**:
- `guardrail-manager.ts`: Orchestrates guardrail checks

**Design Decisions**:
- Pluggable guardrail system
- Input/output/both modes
- Configurable thresholds
- LLM-based evaluation

**Guardrail Pipeline**:
```
Content → GuardrailManager → LLMJudge → Result
                ↓
         [toxicity, safety, pii, relevance, factuality]
```

### 5. Tools (`src/tools/`)

**Purpose**: Extensible tool execution system

**Key Components**:
- `tool-registry.ts`: Tool registration and execution

**Design Decisions**:
- LangChain tool compatibility
- Async execution
- Error handling with results
- Default tool library

**Tool Lifecycle**:
```
Register → Validate → Store → Execute → Log
```

### 6. Memory (`src/memory/`)

**Purpose**: Conversation memory with vector search

**Key Components**:
- `vector-store.ts`: Vector store abstraction and memory manager

**Design Decisions**:
- Pluggable vector store backends
- Importance-based retention
- Conversation-scoped memory
- Automatic embedding generation

**Memory Flow**:
```
Content → Embed → Store → Search → Retrieve
              ↓
         VectorStore (HNSW)
```

### 7. Observability (`src/observability/`)

**Purpose**: Audit logging and distributed tracing

**Key Components**:
- `audit-logger.ts`: Event logging and span tracking

**Design Decisions**:
- Append-only audit log
- OpenTelemetry-style spans
- File-based persistence
- Async write queue

**Observability Model**:
```
Event → AuditLogger → File
Span → TraceManager → Memory/Export
```

### 8. Graph (`src/graph/`)

**Purpose**: LangGraph workflow orchestration

**Key Components**:
- `state.ts`: State management and annotations
- `nodes.ts`: Workflow node implementations
- `workflow.ts`: Graph construction and compilation

**Design Decisions**:
- Functional state updates
- Conditional edges for tool execution
- Guardrail integration at boundaries
- Memory retrieval before generation

**Workflow Graph**:
```
                    START
                      ↓
            Check Input Guardrails
                      ↓
                [Pass/Fail]
                      ↓
              Retrieve Memory
                      ↓
            Generate Response
                      ↓
              [Has Tool Calls?]
                   ↙    ↘
            Execute Tools  Check Output Guardrails
                   ↓           ↓
            [Loop Back]   Store Memory
                              ↓
                            END
```

### 9. MCP Server (`src/mcp/`)

**Purpose**: Model Context Protocol server implementation

**Key Components**:
- `server.ts`: MCP server with HTTP and stdio transports

**Design Decisions**:
- Dual transport support (HTTP + stdio)
- RESTful HTTP endpoints
- Tool registry integration
- CORS support for web clients

**MCP Architecture**:
```
Client → HTTP/Stdio → MCP Server → Tool Registry
                          ↓
                    [list-tools, call-tool]
```

### 10. Chat Application (`src/chat/`)

**Purpose**: Main application orchestration

**Key Components**:
- `application.ts`: HeadlessChatApplication class

**Design Decisions**:
- Lazy initialization
- Component composition
- Graceful shutdown
- Export/import support

**Application Lifecycle**:
```
Create → Initialize → Chat → Shutdown
           ↓
    [MLflow, Prompts, Tools, Memory, Graph]
```

## Data Flow

### Chat Request Flow

```
1. User Input
   ↓
2. Create/Get Conversation
   ↓
3. Log User Message (Observability)
   ↓
4. Invoke LangGraph Workflow
   ├─ Check Input Guardrails
   ├─ Retrieve Relevant Memory
   ├─ Generate Response (Claude)
   ├─ Execute Tools (if needed)
   ├─ Check Output Guardrails
   └─ Store Memory
   ↓
5. Update State Manager
   ↓
6. Return Response
```

### Tool Execution Flow

```
1. LLM generates tool call
   ↓
2. Extract tool name and args
   ↓
3. Validate against registry
   ↓
4. Execute handler
   ↓
5. Log execution (Observability)
   ↓
6. Return result to LLM
   ↓
7. LLM generates final response
```

### Guardrail Check Flow

```
1. Content to check
   ↓
2. Get active guardrails
   ↓
3. For each guardrail:
   ├─ Get criteria
   ├─ Build judge prompt
   ├─ Call LLM judge
   ├─ Parse result
   └─ Log to MLflow
   ↓
4. Aggregate results
   ↓
5. Return pass/fail
```

## State Management

### Conversation State

```typescript
{
  conversationId: string,
  messages: BaseMessage[],
  summary: string | null,
  context: Record<string, unknown>,
  toolResults: Array<{toolName, result}>,
  guardrailsPassed: boolean,
  guardrailResults: Record<string, unknown>,
  metadata: Record<string, unknown>,
  traceId: string,
  error: string | null
}
```

### State Reducers

- **Messages**: Concatenate new messages
- **Context**: Merge objects
- **Tool Results**: Append results
- **Guardrails**: Override with latest
- **Metadata**: Merge objects

## Error Handling

### Strategy

1. **Graceful Degradation**: Continue operation when possible
2. **Error Logging**: All errors logged to observability
3. **User Feedback**: Safe error messages to users
4. **MLflow Tracking**: Failed runs marked in MLflow

### Error Flow

```
Error Occurs
    ↓
Log to Observability
    ↓
Mark MLflow Run as Failed
    ↓
Return Safe Error Message
    ↓
Continue or Abort
```

## Performance Considerations

### Optimizations

1. **Async Operations**: All I/O is non-blocking
2. **Batch Logging**: MLflow logs batched
3. **Vector Search**: HNSW for fast similarity search
4. **Memory Limits**: Configurable history truncation
5. **Write Queue**: Async audit log writes

### Bottlenecks

1. **LLM Calls**: Slowest operation (1-5s)
2. **Vector Search**: O(log n) but can be slow with large datasets
3. **File I/O**: Audit logging to disk
4. **Network**: MLflow API calls

### Scaling Strategies

1. **Horizontal**: Multiple application instances
2. **Caching**: Prompt and embedding caching
3. **Async Processing**: Background jobs for non-critical tasks
4. **Database**: Replace file-based storage with DB

## Security Architecture

### Layers

1. **Input Validation**: Zod schemas
2. **Guardrails**: Content filtering
3. **API Keys**: Environment variables
4. **Audit Logging**: Complete trail
5. **PII Detection**: Automated scanning

### Threat Model

- **Prompt Injection**: Mitigated by guardrails
- **Data Leakage**: PII detection
- **API Abuse**: Rate limiting (to be added)
- **Unauthorized Access**: API key validation

## Extensibility Points

### Adding Custom Tools

```typescript
toolRegistry.registerTool({
  name: 'my_tool',
  description: '...',
  parameters: {...},
  handler: async (args) => {...}
});
```

### Adding Custom Guardrails

```typescript
guardrailManager.registerGuardrail({
  name: 'custom_check',
  type: 'both',
  threshold: 0.7,
  enabled: true
});
```

### Custom Vector Stores

Implement `VectorStoreInterface`:
```typescript
interface VectorStoreInterface {
  addDocuments(docs: Document[]): Promise<void>;
  similaritySearch(query: string, k: number): Promise<Document[]>;
  save(path: string): Promise<void>;
  load(path: string): Promise<void>;
}
```

### Custom Embeddings

Extend `Embeddings` class:
```typescript
class CustomEmbeddings extends Embeddings {
  async embedDocuments(texts: string[]): Promise<number[][]> {...}
  async embedQuery(text: string): Promise<number[]> {...}
}
```

## Testing Strategy

### Unit Tests
- Individual module functions
- Mock external dependencies
- Zod schema validation

### Integration Tests
- Component interactions
- MLflow integration
- Database operations

### End-to-End Tests
- Full conversation flows
- Tool execution
- Guardrail checks

## Deployment Architecture

### Single Instance
```
Application
    ↓
MLflow Server (localhost:5000)
    ↓
Vector Store (file)
    ↓
Audit Log (file)
```

### Production
```
Load Balancer
    ↓
Application Instances (N)
    ↓
MLflow Server (dedicated)
    ↓
Vector DB (Pinecone/Weaviate)
    ↓
Database (PostgreSQL)
    ↓
Object Storage (S3)
```

## Future Enhancements

1. **Streaming**: Real-time response streaming
2. **Caching**: Redis for prompt/embedding cache
3. **Queue**: Message queue for async processing
4. **Monitoring**: Prometheus metrics
5. **Multi-tenancy**: User isolation
6. **API Gateway**: Rate limiting and auth
7. **WebSockets**: Real-time updates
8. **GraphQL**: Flexible API queries

## Conclusion

This architecture prioritizes:
- **Observability**: Know what's happening
- **Safety**: Guardrails and validation
- **Extensibility**: Easy to add features
- **Performance**: Async and optimized
- **Maintainability**: Clear separation of concerns
