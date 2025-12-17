import { StateGraph, END } from '@langchain/langgraph';
import { GraphStateAnnotation, GraphState } from './state';
import { GraphNodes } from './nodes';

export class ChatWorkflow {
  private graph: StateGraph<typeof GraphStateAnnotation>;
  private nodes: GraphNodes;

  constructor(nodes: GraphNodes) {
    this.nodes = nodes;
    this.graph = new StateGraph(GraphStateAnnotation);
    this.buildGraph();
  }

  private buildGraph(): void {
    this.graph.addNode('check_input_guardrails', async (state: GraphState) => 
      await this.nodes.checkInputGuardrails(state)
    );

    this.graph.addNode('retrieve_memory', async (state: GraphState) => 
      await this.nodes.retrieveMemory(state)
    );

    this.graph.addNode('generate_response', async (state: GraphState) => 
      await this.nodes.generateResponse(state)
    );

    this.graph.addNode('execute_tools', async (state: GraphState) => 
      await this.nodes.executeTools(state)
    );

    this.graph.addNode('check_output_guardrails', async (state: GraphState) => 
      await this.nodes.checkOutputGuardrails(state)
    );

    this.graph.addNode('store_memory', async (state: GraphState) => 
      await this.nodes.storeMemory(state)
    );

    this.graph.setEntryPoint('check_input_guardrails');

    this.graph.addConditionalEdges(
      'check_input_guardrails',
      (state: GraphState) => state.guardrailsPassed ? 'continue' : 'end',
      {
        continue: 'retrieve_memory',
        end: END
      }
    );

    this.graph.addEdge('retrieve_memory', 'generate_response');

    this.graph.addConditionalEdges(
      'generate_response',
      (state: GraphState) => this.nodes.shouldContinue(state),
      {
        tools: 'execute_tools',
        end: 'check_output_guardrails'
      }
    );

    this.graph.addEdge('execute_tools', 'generate_response');

    this.graph.addEdge('check_output_guardrails', 'store_memory');

    this.graph.addEdge('store_memory', END);
  }

  compile() {
    return this.graph.compile();
  }
}
