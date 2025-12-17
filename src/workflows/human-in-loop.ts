export interface ApprovalRequest {
  id: string;
  type: 'content' | 'action' | 'decision';
  content: string;
  context: Record<string, unknown>;
  requestedAt: number;
  requestedBy: string;
  status: 'pending' | 'approved' | 'rejected' | 'timeout';
  reviewedAt?: number;
  reviewedBy?: string;
  feedback?: string;
  timeoutMs?: number;
}

export interface WorkflowStep {
  id: string;
  name: string;
  type: 'automated' | 'human_review' | 'conditional';
  execute: (input: any) => Promise<any>;
  requiresApproval?: boolean;
  approvalCriteria?: (input: any, output: any) => boolean;
}

export class HumanInLoopManager {
  private approvalRequests: Map<string, ApprovalRequest> = new Map();
  private approvalCallbacks: Map<string, (approved: boolean, feedback?: string) => void> = new Map();

  async requestApproval(
    type: ApprovalRequest['type'],
    content: string,
    context: Record<string, unknown>,
    requestedBy: string,
    timeoutMs: number = 5 * 60 * 1000
  ): Promise<{ approved: boolean; feedback?: string }> {
    const request: ApprovalRequest = {
      id: `approval-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      type,
      content,
      context,
      requestedAt: Date.now(),
      requestedBy,
      status: 'pending',
      timeoutMs
    };

    this.approvalRequests.set(request.id, request);

    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        const req = this.approvalRequests.get(request.id);
        if (req && req.status === 'pending') {
          req.status = 'timeout';
          resolve({ approved: false, feedback: 'Approval request timed out' });
        }
      }, timeoutMs);

      this.approvalCallbacks.set(request.id, (approved, feedback) => {
        clearTimeout(timeout);
        resolve({ approved, feedback });
      });
    });
  }

  async approve(requestId: string, reviewedBy: string, feedback?: string): Promise<void> {
    const request = this.approvalRequests.get(requestId);
    if (!request) {
      throw new Error(`Approval request ${requestId} not found`);
    }

    if (request.status !== 'pending') {
      throw new Error(`Approval request ${requestId} is not pending`);
    }

    request.status = 'approved';
    request.reviewedAt = Date.now();
    request.reviewedBy = reviewedBy;
    request.feedback = feedback;

    const callback = this.approvalCallbacks.get(requestId);
    if (callback) {
      callback(true, feedback);
      this.approvalCallbacks.delete(requestId);
    }
  }

  async reject(requestId: string, reviewedBy: string, feedback?: string): Promise<void> {
    const request = this.approvalRequests.get(requestId);
    if (!request) {
      throw new Error(`Approval request ${requestId} not found`);
    }

    if (request.status !== 'pending') {
      throw new Error(`Approval request ${requestId} is not pending`);
    }

    request.status = 'rejected';
    request.reviewedAt = Date.now();
    request.reviewedBy = reviewedBy;
    request.feedback = feedback;

    const callback = this.approvalCallbacks.get(requestId);
    if (callback) {
      callback(false, feedback);
      this.approvalCallbacks.delete(requestId);
    }
  }

  getPendingApprovals(): ApprovalRequest[] {
    return Array.from(this.approvalRequests.values())
      .filter(r => r.status === 'pending');
  }

  getApprovalRequest(requestId: string): ApprovalRequest | undefined {
    return this.approvalRequests.get(requestId);
  }

  getApprovalHistory(filters?: {
    type?: ApprovalRequest['type'];
    status?: ApprovalRequest['status'];
    requestedBy?: string;
    reviewedBy?: string;
  }): ApprovalRequest[] {
    let requests = Array.from(this.approvalRequests.values());

    if (filters) {
      if (filters.type) {
        requests = requests.filter(r => r.type === filters.type);
      }
      if (filters.status) {
        requests = requests.filter(r => r.status === filters.status);
      }
      if (filters.requestedBy) {
        requests = requests.filter(r => r.requestedBy === filters.requestedBy);
      }
      if (filters.reviewedBy) {
        requests = requests.filter(r => r.reviewedBy === filters.reviewedBy);
      }
    }

    return requests.sort((a, b) => b.requestedAt - a.requestedAt);
  }
}

export class WorkflowOrchestrator {
  private hitlManager: HumanInLoopManager;
  private workflows: Map<string, WorkflowStep[]> = new Map();

  constructor(hitlManager: HumanInLoopManager) {
    this.hitlManager = hitlManager;
  }

  registerWorkflow(name: string, steps: WorkflowStep[]): void {
    this.workflows.set(name, steps);
  }

  async executeWorkflow(
    workflowName: string,
    input: any,
    userId: string
  ): Promise<{
    success: boolean;
    output: any;
    steps: Array<{ stepName: string; status: string; output?: any; error?: string }>;
  }> {
    const workflow = this.workflows.get(workflowName);
    if (!workflow) {
      throw new Error(`Workflow ${workflowName} not found`);
    }

    const stepResults: Array<{ stepName: string; status: string; output?: any; error?: string }> = [];
    let currentInput = input;

    for (const step of workflow) {
      try {
        let output = await step.execute(currentInput);

        if (step.requiresApproval) {
          const needsApproval = step.approvalCriteria 
            ? step.approvalCriteria(currentInput, output)
            : true;

          if (needsApproval) {
            const approval = await this.hitlManager.requestApproval(
              'action',
              `Step: ${step.name}\nOutput: ${JSON.stringify(output, null, 2)}`,
              { workflowName, stepName: step.name, input: currentInput, output },
              userId
            );

            if (!approval.approved) {
              stepResults.push({
                stepName: step.name,
                status: 'rejected',
                output,
                error: approval.feedback || 'Approval rejected'
              });
              return { success: false, output: null, steps: stepResults };
            }
          }
        }

        stepResults.push({
          stepName: step.name,
          status: 'completed',
          output
        });

        currentInput = output;
      } catch (error) {
        stepResults.push({
          stepName: step.name,
          status: 'failed',
          error: error instanceof Error ? error.message : String(error)
        });
        return { success: false, output: null, steps: stepResults };
      }
    }

    return { success: true, output: currentInput, steps: stepResults };
  }

  getWorkflow(name: string): WorkflowStep[] | undefined {
    return this.workflows.get(name);
  }

  listWorkflows(): string[] {
    return Array.from(this.workflows.keys());
  }
}
