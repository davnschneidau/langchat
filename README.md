# Headless TypeScript Chat Application

A comprehensive, production-ready headless chat application built with **LangGraph**, **LangChain**, **MLflow**, and **Anthropic Claude Sonnet 4.5**. Features full observability, guardrails, prompt management, tool execution, memory management, TOON format support, and MCP server capabilities.

## 🚀 Features

### Core Capabilities
- **LangGraph State Management**: Full conversational context with stateful workflows
- **Anthropic Claude Sonnet 4.5**: Latest Claude model integration
- **MLflow Integration**: Prompt library, versioning, and LLM judges
- **Guardrails System**: Input/output validation with LLM judges
- **Tool Library**: Extensible tool registry with custom tool support
- **Memory Management**: Vector store-based memory with smart retrieval
- **TOON Format**: Token Oriented Object Notation support
- **MCP Server**: Self-hosted Model Context Protocol server
- **Full Observability**: Audit logging, event tracking, and distributed tracing

### Advanced Features
- **Prompt Versioning**: Track and manage prompt templates with MLflow
- **LLM Judges**: Automated content evaluation for safety, toxicity, PII, etc.
- **Data Contracts**: Zod-based type validation for all data structures
- **Event Sourcing**: Complete audit trail of all operations
- **Distributed Tracing**: OpenTelemetry-style span tracking
- **Vector Store Abstraction**: Easy portability between vector stores
- **Conversation Export/Import**: Full conversation state persistence

## 📦 Installation

```bash
# Clone the repository
cd scaffold_langgraph

# Install dependencies
npm install

# Copy environment variables
cp .env.example .env

# Edit .env with your API keys
# ANTHROPIC_API_KEY=your_key_here
# MLFLOW_TRACKING_URI=http://localhost:5000
```

## 🏗️ Architecture

### System Components

```
┌─────────────────────────────────────────────────────────────┐
│                    Chat Application                          │
├─────────────────────────────────────────────────────────────┤
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │   LangGraph  │  │   Guardrails │  │  Tool Registry│      │
│  │   Workflow   │──│   Manager    │──│              │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
│         │                  │                  │              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐      │
│  │   Memory     │  │   MLflow     │  │  Observability│      │
│  │   Manager    │  │   Client     │  │   Manager    │      │
│  └──────────────┘  └──────────────┘  └──────────────┘      │
└─────────────────────────────────────────────────────────────┘
```

### LangGraph Workflow

```
Input Message
     ↓
Check Input Guardrails
     ↓
Retrieve Memory
     ↓
Generate Response ←──┐
     ↓               │
Execute Tools ───────┘
     ↓
Check Output Guardrails
     ↓
Store Memory
     ↓
Output Response
```

## 🎯 Quick Start

### Basic Chat Example

```typescript
import { HeadlessChatApplication } from './src';

const app = new HeadlessChatApplication({
  anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
  mlflowTrackingUri: 'http://localhost:5000',
  mlflowExperimentName: 'my-chat-app',
  model: 'claude-sonnet-4-20250514'
});

await app.initialize();

const result = await app.chat('Hello! How are you?');
console.log(result.response);

await app.shutdown();
```

### TOON Format Example

```typescript
const toonInput = `@message user_query
:role user
:content What is TypeScript?

@message context
:role system
:content Provide a concise technical answer.`;

const result = await app.chatWithTOON(toonInput);
console.log(result.toonOutput);
```

### Custom Tools Example

```typescript
const toolRegistry = app.getToolRegistry();

toolRegistry.registerTool({
  name: 'weather_lookup',
  description: 'Get current weather for a location',
  parameters: {
    location: {
      type: 'string',
      description: 'City name'
    }
  },
  handler: async (args) => {
    // Your weather API logic here
    return { temperature: 72, conditions: 'Sunny' };
  }
});
```

## 📚 Examples

Run the included examples:

```bash
# Basic chat
npm run dev examples/basic-chat.ts

# TOON format
npm run dev examples/toon-format.ts

# Custom tools
npm run dev examples/custom-tools.ts

# Prompt management
npm run dev examples/prompt-management.ts

# MCP server
npm run dev examples/mcp-server.ts

# Observability
npm run dev examples/observability.ts
```

## 🔧 Configuration

### Environment Variables

```env
ANTHROPIC_API_KEY=your_anthropic_api_key
MLFLOW_TRACKING_URI=http://localhost:5000
MLFLOW_EXPERIMENT_NAME=chat-application
MCP_SERVER_PORT=3000
LOG_LEVEL=info
VECTOR_STORE_PATH=./data/vector_store
DATABASE_PATH=./data/chat.db
```

### MLflow Setup

Start MLflow tracking server:

```bash
mlflow server --host 0.0.0.0 --port 5000
```

Access MLflow UI at `http://localhost:5000`

## 🛡️ Guardrails

The system includes built-in LLM judges for:

- **Toxicity**: Detects harmful or offensive content
- **Safety**: Identifies dangerous advice or policy violations
- **PII**: Checks for personally identifiable information
- **Relevance**: Ensures on-topic responses
- **Factuality**: Validates factual accuracy

Configure guardrails:

```typescript
const guardrailManager = app.getGuardrailManager();

guardrailManager.registerGuardrail({
  name: 'custom_check',
  type: 'both', // 'input', 'output', or 'both'
  threshold: 0.7,
  enabled: true
});
```

## 📝 Prompt Management

Manage prompts with versioning:

```typescript
const promptLibrary = app.getPromptLibrary();

await promptLibrary.registerPrompt(
  'code_review',
  `Review this {{language}} code:\n{{code}}`,
  ['language', 'code'],
  { category: 'development' }
);

const prompt = await promptLibrary.getPrompt('code_review');
const rendered = promptLibrary.renderPrompt(prompt, {
  language: 'TypeScript',
  code: 'function add(a, b) { return a + b; }'
});
```

## 🧠 Memory Management

Smart memory retrieval with vector stores:

```typescript
const memoryManager = app.getMemoryManager();

await memoryManager.addMemory(
  conversationId,
  'Important information to remember',
  0.9, // importance score
  { category: 'user_preference' }
);

const memories = await memoryManager.searchMemories(
  'What did I say about preferences?',
  conversationId,
  5 // top 5 results
);
```

## 🔍 Observability

Full audit trail and tracing:

```typescript
const observability = app.getObservability();

// Get conversation timeline
const timeline = await observability.getConversationTimeline(conversationId);

// Get full trace with spans
const trace = await observability.getFullTrace(conversationId);

console.log(`Events: ${trace.events.length}`);
console.log(`Spans: ${trace.spans.length}`);
```

## 🌐 MCP Server

Start the MCP server:

```typescript
await app.startMCPServer(3000, true);

// Server endpoints:
// GET  /health
// POST /mcp/list-tools
// POST /mcp/call-tool
```

Test with curl:

```bash
# Health check
curl http://localhost:3000/health

# List tools
curl -X POST http://localhost:3000/mcp/list-tools

# Call tool
curl -X POST http://localhost:3000/mcp/call-tool \
  -H "Content-Type: application/json" \
  -d '{"name":"calculate","arguments":{"expression":"2+2"}}'
```

## 🏛️ Data Contracts

All data structures are validated with Zod schemas:

- `Message`: Chat messages with metadata
- `ConversationState`: Full conversation context
- `PromptVersion`: Versioned prompt templates
- `ToolDefinition`: Tool specifications
- `GuardrailResult`: Guardrail evaluation results
- `AuditEvent`: Audit log entries
- `TraceSpan`: Distributed tracing spans
- `MemoryEntry`: Memory store entries

## 🔄 State Management

LangGraph manages conversation state with:

- **Messages**: Full message history
- **Context**: Conversation metadata
- **Tool Results**: Executed tool outputs
- **Guardrail Results**: Safety check outcomes
- **Trace ID**: Distributed tracing identifier

## 📊 MLflow Integration

Track everything in MLflow:

- **Experiments**: Organize runs by experiment
- **Runs**: Individual conversation sessions
- **Parameters**: Model configuration
- **Metrics**: Performance metrics
- **Artifacts**: Conversation exports
- **Tags**: Metadata and categorization

## 🧪 Testing

```bash
# Run tests
npm test

# Run with coverage
npm run test:coverage

# Lint code
npm run lint

# Format code
npm run format
```

## 🚀 Production Deployment

### Build

```bash
npm run build
```

### Run

```bash
npm start
```

### Docker (Optional)

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY dist ./dist
CMD ["node", "dist/index.js"]
```

## 📈 Performance

- **Async/Await**: Non-blocking operations
- **Batch Processing**: Efficient MLflow logging
- **Vector Store**: Fast similarity search
- **Connection Pooling**: Optimized database access
- **Streaming**: Support for streaming responses (extensible)

## 🔐 Security

- **API Key Management**: Environment variable configuration
- **Input Validation**: Zod schema validation
- **Guardrails**: Multi-layer content filtering
- **PII Detection**: Automated sensitive data detection
- **Audit Logging**: Complete operation tracking

## 🤝 Contributing

Contributions welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Add tests for new features
4. Submit a pull request

## 📄 License

MIT License - see LICENSE file for details

## 🙏 Acknowledgments

- **LangChain**: Framework for LLM applications
- **LangGraph**: Stateful workflow orchestration
- **Anthropic**: Claude AI models
- **MLflow**: ML lifecycle management
- **TOON Format**: Token-oriented notation

## 📞 Support

For issues and questions:
- GitHub Issues: [Create an issue]
- Documentation: See `/examples` directory
- MLflow UI: `http://localhost:5000`

## 🗺️ Roadmap

- [ ] Streaming response support
- [ ] Multi-model support (OpenAI, etc.)
- [ ] Advanced vector store backends (Pinecone, Weaviate)
- [ ] Real-time collaboration features
- [ ] GraphQL API
- [ ] Web UI dashboard
- [ ] Kubernetes deployment configs
- [ ] Advanced prompt optimization
- [ ] A/B testing framework
- [ ] Enhanced MCP client capabilities

---

Built with ❤️ using TypeScript, LangGraph, LangChain, and MLflow
