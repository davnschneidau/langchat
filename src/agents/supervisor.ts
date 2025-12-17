import { ChatAnthropic } from '@langchain/anthropic';
import { HumanMessage, AIMessage, SystemMessage } from '@langchain/core/messages';
import { AgentRegistry, AgentDefinition } from './agent-registry';
import { ToolRegistry } from '../tools';

export interface AgentTask {
  id: string;
  agentName: string;
  input: string;
  context: Record<string, unknown>;
  status: 'pending' | 'running' | 'completed' | 'failed';
  result?: unknown;
  error?: string;
  startTime?: number;
  endTime?: number;
}

export interface SupervisorConfig {
  model: string;
  temperature: number;
  maxTokens: number;
}

export class SupervisorAgent {
  private model: ChatAnthropic;
  private agentRegistry: AgentRegistry;
  private toolRegistry: ToolRegistry;
  private tasks: Map<string, AgentTask> = new Map();

  constructor(
    apiKey: string,
    agentRegistry: AgentRegistry,
    toolRegistry: ToolRegistry,
    config?: Partial<SupervisorConfig>
  ) {
    this.agentRegistry = agentRegistry;
    this.toolRegistry = toolRegistry;
    
    this.model = new ChatAnthropic({
      apiKey,
      model: config?.model || 'claude-sonnet-4-20250514',
      temperature: config?.temperature ?? 0.3,
      maxTokens: config?.maxTokens ?? 2048
    });
  }

  async routeTask(userInput: string, context?: Record<string, unknown>): Promise<AgentDefinition> {
    const availableAgents = await this.agentRegistry.listAgents();
    const activeAgents = availableAgents.filter(a => a.status === 'active');

    if (activeAgents.length === 0) {
      throw new Error('No active agents available');
    }

    if (activeAgents.length === 1) {
      return activeAgents[0];
    }

    const agentDescriptions = activeAgents.map(agent => 
      `- ${agent.name} (${agent.role}): ${agent.description}\n  Capabilities: ${agent.capabilities.join(', ')}\n  Tools: ${agent.tools.join(', ')}`
    ).join('\n\n');

    const routingPrompt = `You are a supervisor agent that routes tasks to specialized agents.

Available agents:
${agentDescriptions}

User request: "${userInput}"

${context ? `Context: ${JSON.stringify(context, null, 2)}` : ''}

Analyze the user request and determine which agent is best suited to handle it.
Consider:
1. The agent's role and capabilities
2. The tools available to the agent
3. The complexity and requirements of the task

Respond with ONLY the agent name, nothing else.`;

    const response = await this.model.invoke([
      new SystemMessage('You are a routing supervisor. Respond only with the agent name.'),
      new HumanMessage(routingPrompt)
    ]);

    const selectedAgentName = (response.content as string).trim();
    
    const selectedAgent = activeAgents.find(a => 
      a.name.toLowerCase() === selectedAgentName.toLowerCase()
    );

    if (!selectedAgent) {
      console.warn(`Supervisor selected unknown agent: ${selectedAgentName}, using first available`);
      return activeAgents[0];
    }

    return selectedAgent;
  }

  async delegateTask(
    agentName: string,
    input: string,
    context?: Record<string, unknown>
  ): Promise<AgentTask> {
    const agent = await this.agentRegistry.selectAgentForExecution(agentName);
    
    const task: AgentTask = {
      id: `task-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      agentName: agent.name,
      input,
      context: context || {},
      status: 'pending'
    };

    this.tasks.set(task.id, task);
    return task;
  }

  async executeTask(taskId: string): Promise<unknown> {
    const task = this.tasks.get(taskId);
    if (!task) {
      throw new Error(`Task ${taskId} not found`);
    }

    task.status = 'running';
    task.startTime = Date.now();

    try {
      const agent = await this.agentRegistry.selectAgentForExecution(task.agentName);
      
      const agentModel = new ChatAnthropic({
        apiKey: this.model.apiKey,
        model: agent.model,
        temperature: agent.temperature,
        maxTokens: agent.maxTokens
      });

      const tools = this.toolRegistry.getToolsByNames(agent.tools);
      const boundModel = agentModel.bind({ tools });

      const messages = [
        new SystemMessage(agent.systemPrompt),
        new HumanMessage(task.input)
      ];

      if (Object.keys(task.context).length > 0) {
        messages.push(new SystemMessage(`Context: ${JSON.stringify(task.context, null, 2)}`));
      }

      const response = await boundModel.invoke(messages);
      
      task.result = response.content;
      task.status = 'completed';
      task.endTime = Date.now();

      const latency = task.endTime - task.startTime;
      const tokensUsed = (response.content as string).length / 4;
      const cost = this.estimateCost(agent.model, tokensUsed);

      await this.agentRegistry.recordAgentPerformance(
        agent.id,
        latency,
        tokensUsed,
        true,
        cost
      );

      return task.result;
    } catch (error) {
      task.status = 'failed';
      task.error = error instanceof Error ? error.message : String(error);
      task.endTime = Date.now();

      const agent = await this.agentRegistry.getAgent(task.agentName);
      if (agent && task.startTime) {
        const latency = task.endTime - task.startTime;
        await this.agentRegistry.recordAgentPerformance(
          agent.id,
          latency,
          0,
          false,
          0
        );
      }

      throw error;
    }
  }

  async orchestrate(userInput: string, context?: Record<string, unknown>): Promise<{
    result: unknown;
    agentUsed: string;
    taskId: string;
    latency: number;
  }> {
    const startTime = Date.now();

    const selectedAgent = await this.routeTask(userInput, context);
    console.log(`✓ Supervisor routed task to: ${selectedAgent.name} (${selectedAgent.role})`);

    const task = await this.delegateTask(selectedAgent.name, userInput, context);
    const result = await this.executeTask(task.id);

    const latency = Date.now() - startTime;

    return {
      result,
      agentUsed: selectedAgent.name,
      taskId: task.id,
      latency
    };
  }

  async collaborativeTask(
    userInput: string,
    agentSequence: string[],
    context?: Record<string, unknown>
  ): Promise<{
    results: Array<{ agent: string; result: unknown }>;
    finalResult: unknown;
    totalLatency: number;
  }> {
    const startTime = Date.now();
    const results: Array<{ agent: string; result: unknown }> = [];
    let currentContext = { ...context };

    for (const agentName of agentSequence) {
      console.log(`✓ Executing agent: ${agentName}`);
      
      const task = await this.delegateTask(agentName, userInput, currentContext);
      const result = await this.executeTask(task.id);
      
      results.push({ agent: agentName, result });
      
      currentContext = {
        ...currentContext,
        [`${agentName}_result`]: result
      };
    }

    const finalResult = results[results.length - 1].result;
    const totalLatency = Date.now() - startTime;

    return {
      results,
      finalResult,
      totalLatency
    };
  }

  async parallelExecution(
    tasks: Array<{ agent: string; input: string; context?: Record<string, unknown> }>
  ): Promise<Array<{ agent: string; result: unknown; error?: string }>> {
    const taskPromises = tasks.map(async (t) => {
      try {
        const task = await this.delegateTask(t.agent, t.input, t.context);
        const result = await this.executeTask(task.id);
        return { agent: t.agent, result };
      } catch (error) {
        return {
          agent: t.agent,
          result: null,
          error: error instanceof Error ? error.message : String(error)
        };
      }
    });

    return Promise.all(taskPromises);
  }

  getTask(taskId: string): AgentTask | undefined {
    return this.tasks.get(taskId);
  }

  listTasks(status?: AgentTask['status']): AgentTask[] {
    const allTasks = Array.from(this.tasks.values());
    if (status) {
      return allTasks.filter(t => t.status === status);
    }
    return allTasks;
  }

  private estimateCost(model: string, tokens: number): number {
    const costPer1MTokens: Record<string, number> = {
      'claude-sonnet-4-20250514': 3.0,
      'claude-3-5-sonnet-20241022': 3.0,
      'claude-3-opus-20240229': 15.0,
      'claude-3-haiku-20240307': 0.25
    };

    const cost = costPer1MTokens[model] || 3.0;
    return (tokens / 1000000) * cost;
  }
}
