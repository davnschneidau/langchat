# Setup Guide

## Prerequisites

- Node.js 18+ installed
- Anthropic API key
- MLflow (optional, for full features)

## Step-by-Step Setup

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` and add your Anthropic API key:

```env
ANTHROPIC_API_KEY=sk-ant-xxxxx
MLFLOW_TRACKING_URI=http://localhost:5000
MLFLOW_EXPERIMENT_NAME=chat-application
MCP_SERVER_PORT=3000
LOG_LEVEL=info
VECTOR_STORE_PATH=./data/vector_store
DATABASE_PATH=./data
```

### 3. Start MLflow (Optional)

If you want to use MLflow for prompt management and tracking:

```bash
# Install MLflow
pip install mlflow

# Start MLflow server
mlflow server --host 0.0.0.0 --port 5000
```

Access MLflow UI at `http://localhost:5000`

### 4. Build the Project

```bash
npm run build
```

### 5. Run Examples

```bash
# Basic chat example
npm run dev examples/basic-chat.ts

# TOON format example
npm run dev examples/toon-format.ts

# Custom tools example
npm run dev examples/custom-tools.ts

# Prompt management example
npm run dev examples/prompt-management.ts

# MCP server example
npm run dev examples/mcp-server.ts

# Observability example
npm run dev examples/observability.ts
```

## Quick Start Without MLflow

If you don't want to set up MLflow, the application will still work but some features will be limited:

```typescript
import { HeadlessChatApplication } from './src';

const app = new HeadlessChatApplication({
  anthropicApiKey: process.env.ANTHROPIC_API_KEY!,
  mlflowTrackingUri: 'http://localhost:5000', // Can be any URL
  mlflowExperimentName: 'chat-demo',
  model: 'claude-sonnet-4-20250514'
});

await app.initialize();

const result = await app.chat('Hello!');
console.log(result.response);

await app.shutdown();
```

## Directory Structure

After setup, your project will have:

```
scaffold_langgraph/
├── src/                    # Source code
│   ├── types/             # Type definitions
│   ├── toon/              # TOON parser
│   ├── mlflow/            # MLflow integration
│   ├── guardrails/        # Guardrails system
│   ├── tools/             # Tool registry
│   ├── memory/            # Memory management
│   ├── observability/     # Audit logging
│   ├── graph/             # LangGraph workflow
│   ├── mcp/               # MCP server
│   └── chat/              # Main application
├── examples/              # Example scripts
├── data/                  # Runtime data (created automatically)
│   ├── vector_store/      # Vector embeddings
│   └── audit.log          # Audit logs
├── dist/                  # Compiled JavaScript (after build)
└── node_modules/          # Dependencies
```

## Troubleshooting

### Issue: "Cannot find module" errors

**Solution**: Run `npm install` to install all dependencies.

### Issue: MLflow connection errors

**Solution**: 
1. Make sure MLflow server is running: `mlflow server --host 0.0.0.0 --port 5000`
2. Check `MLFLOW_TRACKING_URI` in `.env` matches the server address
3. The application will continue to work without MLflow, but some features will be limited

### Issue: Anthropic API errors

**Solution**:
1. Verify your API key is correct in `.env`
2. Check you have credits in your Anthropic account
3. Ensure you're using the correct model name: `claude-sonnet-4-20250514`

### Issue: Vector store errors

**Solution**:
1. Ensure the `data/` directory exists and is writable
2. Delete `data/vector_store/` and let it recreate
3. Check disk space

### Issue: TypeScript compilation errors

**Solution**:
1. Run `npm install` to ensure all type definitions are installed
2. Check Node.js version: `node --version` (should be 18+)
3. Delete `node_modules/` and `package-lock.json`, then run `npm install` again

## Development Workflow

### Running in Development Mode

```bash
npm run dev src/index.ts
```

### Building for Production

```bash
npm run build
npm start
```

### Running Tests

```bash
npm test
```

### Linting and Formatting

```bash
npm run lint
npm run format
```

## Configuration Options

### ChatConfig

```typescript
{
  anthropicApiKey: string;           // Required: Your Anthropic API key
  mlflowTrackingUri: string;         // Required: MLflow server URL
  mlflowExperimentName: string;      // Required: Experiment name
  model: string;                     // Optional: Model name (default: claude-sonnet-4-20250514)
  temperature?: number;              // Optional: 0-1 (default: 0.7)
  maxTokens?: number;                // Optional: Max response tokens (default: 4096)
  vectorStorePath?: string;          // Optional: Path to vector store
  databasePath?: string;             // Optional: Path to database files
}
```

## Next Steps

1. **Explore Examples**: Run the example scripts to see features in action
2. **Read Documentation**: Check `README.md` and `ARCHITECTURE.md`
3. **Customize Tools**: Add your own tools to the registry
4. **Configure Guardrails**: Adjust safety thresholds
5. **Manage Prompts**: Create versioned prompts in MLflow
6. **Monitor**: Use MLflow UI to track experiments

## Production Deployment

### Environment Variables

Set these in your production environment:

```env
NODE_ENV=production
ANTHROPIC_API_KEY=your_production_key
MLFLOW_TRACKING_URI=https://your-mlflow-server.com
LOG_LEVEL=warn
```

### Docker Deployment

```bash
# Build image
docker build -t headless-chat .

# Run container
docker run -p 3000:3000 \
  -e ANTHROPIC_API_KEY=xxx \
  -e MLFLOW_TRACKING_URI=http://mlflow:5000 \
  headless-chat
```

### Health Checks

The MCP server provides a health endpoint:

```bash
curl http://localhost:3000/health
```

## Support

- **Documentation**: See `README.md` and `ARCHITECTURE.md`
- **Examples**: Check the `examples/` directory
- **Issues**: Create an issue on GitHub
- **MLflow UI**: `http://localhost:5000` for experiment tracking

## Additional Resources

- [LangChain Documentation](https://js.langchain.com/)
- [LangGraph Documentation](https://langchain-ai.github.io/langgraphjs/)
- [Anthropic API Documentation](https://docs.anthropic.com/)
- [MLflow Documentation](https://mlflow.org/docs/latest/index.html)
- [TOON Format](https://github.com/toon-format/toon)
- [MCP Protocol](https://modelcontextprotocol.io/)
