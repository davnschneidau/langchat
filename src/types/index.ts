export * from './contracts';

export interface ChatConfig {
  anthropicApiKey: string;
  mlflowTrackingUri: string;
  mlflowExperimentName: string;
  model: string;
  temperature?: number;
  maxTokens?: number;
  vectorStorePath?: string;
  databasePath?: string;
}

export interface VectorStoreConfig {
  dimension: number;
  maxElements: number;
  efConstruction?: number;
  M?: number;
  storePath: string;
}

export interface MCPServerConfig {
  port: number;
  host?: string;
  enableCors?: boolean;
}

export interface PromptLibraryConfig {
  mlflowTrackingUri: string;
  experimentName: string;
}

export interface GuardrailConfig {
  name: string;
  type: 'input' | 'output' | 'both';
  judgeModel?: string;
  threshold?: number;
  enabled: boolean;
}
