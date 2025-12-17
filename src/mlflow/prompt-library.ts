import { v4 as uuidv4 } from 'uuid';
import { PromptVersion } from '../types';
import { MLflowClient } from './client';

export class PromptLibrary {
  private prompts: Map<string, PromptVersion[]> = new Map();
  private mlflowClient: MLflowClient;
  private mlflowEnabled: boolean = true;

  constructor(
    trackingUri: string,
    experimentName: string = 'prompt-library'
  ) {
    this.mlflowClient = new MLflowClient(trackingUri, experimentName);
  }

  async initialize(): Promise<void> {
    try {
      await this.mlflowClient.initialize();
      this.mlflowEnabled = this.mlflowClient.isMLflowAvailable();
      if (this.mlflowEnabled) {
        await this.loadPromptsFromMLflow();
      } else {
        console.warn('PromptLibrary: MLflow unavailable, prompts will only be stored in memory');
      }
    } catch (error) {
      console.warn('PromptLibrary initialization failed, continuing without MLflow:', error);
      this.mlflowEnabled = false;
    }
  }

  async registerPrompt(
    name: string,
    template: string,
    variables: string[],
    metadata?: Record<string, unknown>
  ): Promise<PromptVersion> {
    const existingVersions = this.prompts.get(name) || [];
    const version = `v${existingVersions.length + 1}`;

    let mlflowRunId: string | undefined;

    if (this.mlflowEnabled) {
      try {
        const run = await this.mlflowClient.createRun(`prompt-${name}-${version}`, {
          'prompt.name': name,
          'prompt.version': version,
          'prompt.type': 'template'
        });

        await this.mlflowClient.logParam(run.run_id, 'template', template);
        await this.mlflowClient.logParam(run.run_id, 'variables', JSON.stringify(variables));
        
        if (metadata) {
          await this.mlflowClient.logParam(run.run_id, 'metadata', JSON.stringify(metadata));
        }

        await this.mlflowClient.endRun(run.run_id);
        mlflowRunId = run.run_id;
      } catch (error) {
        console.warn(`Failed to log prompt ${name} to MLflow, continuing without MLflow tracking`);
      }
    }

    const promptVersion: PromptVersion = {
      id: uuidv4(),
      name,
      version,
      template,
      variables,
      metadata,
      createdAt: Date.now(),
      mlflowRunId
    };

    existingVersions.push(promptVersion);
    this.prompts.set(name, existingVersions);

    return promptVersion;
  }

  async getPrompt(name: string, version?: string): Promise<PromptVersion | null> {
    const versions = this.prompts.get(name);
    if (!versions || versions.length === 0) {
      return null;
    }

    if (version) {
      return versions.find(v => v.version === version) || null;
    }

    return versions[versions.length - 1];
  }

  async getAllVersions(name: string): Promise<PromptVersion[]> {
    return this.prompts.get(name) || [];
  }

  async listPrompts(): Promise<string[]> {
    return Array.from(this.prompts.keys());
  }

  renderPrompt(promptVersion: PromptVersion, variables: Record<string, string>): string {
    let rendered = promptVersion.template;

    for (const [key, value] of Object.entries(variables)) {
      const regex = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, 'g');
      rendered = rendered.replace(regex, value);
    }

    const missingVars = promptVersion.variables.filter(v => !variables[v]);
    if (missingVars.length > 0) {
      console.warn(`Missing variables in prompt rendering: ${missingVars.join(', ')}`);
    }

    return rendered;
  }

  async updatePrompt(
    name: string,
    template: string,
    variables: string[],
    metadata?: Record<string, unknown>
  ): Promise<PromptVersion> {
    return this.registerPrompt(name, template, variables, metadata);
  }

  async deletePrompt(name: string, version?: string): Promise<void> {
    if (version) {
      const versions = this.prompts.get(name);
      if (versions) {
        const filtered = versions.filter(v => v.version !== version);
        if (filtered.length > 0) {
          this.prompts.set(name, filtered);
        } else {
          this.prompts.delete(name);
        }
      }
    } else {
      this.prompts.delete(name);
    }
  }

  private async loadPromptsFromMLflow(): Promise<void> {
    try {
      const runs = await this.mlflowClient.searchRuns("tags.`prompt.type` = 'template'");
      
      for (const run of runs) {
        console.log(`Loaded prompt from MLflow run: ${run.run_id}`);
      }
    } catch (error) {
      console.warn('Could not load prompts from MLflow:', error);
    }
  }

  async exportPrompt(name: string, version?: string): Promise<string> {
    const prompt = await this.getPrompt(name, version);
    if (!prompt) {
      throw new Error(`Prompt ${name}${version ? ` version ${version}` : ''} not found`);
    }

    return JSON.stringify(prompt, null, 2);
  }

  async importPrompt(promptJson: string): Promise<PromptVersion> {
    const prompt = JSON.parse(promptJson) as PromptVersion;
    return this.registerPrompt(
      prompt.name,
      prompt.template,
      prompt.variables,
      prompt.metadata
    );
  }
}
