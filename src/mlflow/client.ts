import axios, { AxiosInstance } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { PromptVersion } from '../types';

export interface MLflowExperiment {
  experiment_id: string;
  name: string;
  artifact_location: string;
  lifecycle_stage: string;
}

export interface MLflowRun {
  run_id: string;
  experiment_id: string;
  status: string;
  start_time: number;
  end_time?: number;
  artifact_uri: string;
}

export class MLflowClient {
  private client: AxiosInstance;
  private experimentId: string | null = null;
  private isAvailable: boolean = true;

  constructor(
    private trackingUri: string,
    private experimentName: string
  ) {
    this.client = axios.create({
      baseURL: trackingUri,
      headers: {
        'Content-Type': 'application/json'
      }
    });
  }

  async initialize(): Promise<void> {
    try {
      const experiment = await this.getOrCreateExperiment(this.experimentName);
      this.experimentId = experiment.experiment_id;
      this.isAvailable = true;
    } catch (error) {
      console.warn('MLflow unavailable - continuing without MLflow tracking:', error instanceof Error ? error.message : error);
      this.isAvailable = false;
    }
  }

  private async getOrCreateExperiment(name: string): Promise<MLflowExperiment> {
    try {
      const response = await this.client.post('/api/2.0/mlflow/experiments/get-by-name', {
        experiment_name: name
      });
      return response.data.experiment;
    } catch (error) {
      const createResponse = await this.client.post('/api/2.0/mlflow/experiments/create', {
        name,
        artifact_location: `mlruns/${name}`
      });
      const experimentId = createResponse.data.experiment_id;
      
      const getResponse = await this.client.get('/api/2.0/mlflow/experiments/get', {
        params: { experiment_id: experimentId }
      });
      return getResponse.data.experiment;
    }
  }

  async createRun(runName: string, tags?: Record<string, string>): Promise<MLflowRun> {
    if (!this.isAvailable) {
      return this.createMockRun(runName);
    }

    if (!this.experimentId) {
      await this.initialize();
      if (!this.isAvailable) {
        return this.createMockRun(runName);
      }
    }

    try {
      const tagsArray = tags ? Object.entries(tags).map(([key, value]) => ({ key, value })) : [];
      
      const response = await this.client.post('/api/2.0/mlflow/runs/create', {
        experiment_id: this.experimentId,
        run_name: runName,
        tags: tagsArray,
        start_time: Date.now()
      });

      return response.data.run;
    } catch (error) {
      console.warn('MLflow createRun failed, using mock run');
      this.isAvailable = false;
      return this.createMockRun(runName);
    }
  }

  private createMockRun(runName: string): MLflowRun {
    return {
      run_id: `mock-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      experiment_id: 'mock-experiment',
      status: 'RUNNING',
      start_time: Date.now(),
      artifact_uri: 'mock://artifacts'
    };
  }

  async logParam(runId: string, key: string, value: string): Promise<void> {
    if (!this.isAvailable || runId.startsWith('mock-')) {
      return;
    }

    try {
      await this.client.post('/api/2.0/mlflow/runs/log-parameter', {
        run_id: runId,
        key,
        value: String(value)
      });
    } catch (error) {
      console.warn('MLflow logParam failed, continuing without logging');
    }
  }

  async logMetric(runId: string, key: string, value: number, timestamp?: number, step?: number): Promise<void> {
    if (!this.isAvailable || runId.startsWith('mock-')) {
      return;
    }

    try {
      await this.client.post('/api/2.0/mlflow/runs/log-metric', {
        run_id: runId,
        key,
        value,
        timestamp: timestamp || Date.now(),
        step: step || 0
      });
    } catch (error) {
      console.warn('MLflow logMetric failed, continuing without logging');
    }
  }

  async logBatch(runId: string, metrics?: Array<{ key: string; value: number; timestamp?: number; step?: number }>, params?: Array<{ key: string; value: string }>): Promise<void> {
    if (!this.isAvailable || runId.startsWith('mock-')) {
      return;
    }

    try {
      const metricsFormatted = metrics?.map(m => ({
        key: m.key,
        value: m.value,
        timestamp: m.timestamp || Date.now(),
        step: m.step || 0
      })) || [];

      const paramsFormatted = params?.map(p => ({
        key: p.key,
        value: String(p.value)
      })) || [];

      await this.client.post('/api/2.0/mlflow/runs/log-batch', {
        run_id: runId,
        metrics: metricsFormatted,
        params: paramsFormatted
      });
    } catch (error) {
      console.warn('MLflow logBatch failed, continuing without logging');
    }
  }

  async endRun(runId: string, status: 'FINISHED' | 'FAILED' | 'KILLED' = 'FINISHED'): Promise<void> {
    if (!this.isAvailable || runId.startsWith('mock-')) {
      return;
    }

    try {
      await this.client.post('/api/2.0/mlflow/runs/update', {
        run_id: runId,
        status,
        end_time: Date.now()
      });
    } catch (error) {
      console.warn('MLflow endRun failed, continuing without logging');
    }
  }

  async searchRuns(filter?: string, maxResults: number = 100): Promise<MLflowRun[]> {
    if (!this.isAvailable) {
      return [];
    }

    if (!this.experimentId) {
      await this.initialize();
      if (!this.isAvailable) {
        return [];
      }
    }

    try {
      const response = await this.client.post('/api/2.0/mlflow/runs/search', {
        experiment_ids: [this.experimentId],
        filter,
        max_results: maxResults
      });

      return response.data.runs || [];
    } catch (error) {
      console.warn('MLflow searchRuns failed, returning empty results');
      return [];
    }
  }

  async setTag(runId: string, key: string, value: string): Promise<void> {
    if (!this.isAvailable || runId.startsWith('mock-')) {
      return;
    }

    try {
      await this.client.post('/api/2.0/mlflow/runs/set-tag', {
        run_id: runId,
        key,
        value
      });
    } catch (error) {
      console.warn('MLflow setTag failed, continuing without logging');
    }
  }

  getExperimentId(): string | null {
    return this.experimentId;
  }

  isMLflowAvailable(): boolean {
    return this.isAvailable;
  }
}
