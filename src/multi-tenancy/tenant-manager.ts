export interface TenantConfig {
  id: string;
  name: string;
  tier: 'free' | 'pro' | 'enterprise';
  limits: {
    maxRequestsPerMinute: number;
    maxRequestsPerDay: number;
    maxTokensPerRequest: number;
    maxConcurrentRequests: number;
    maxStorageMB: number;
  };
  features: {
    streaming: boolean;
    advancedGuardrails: boolean;
    customAgents: boolean;
    mlflowIntegration: boolean;
    prioritySupport: boolean;
  };
  billing: {
    costPerRequest: number;
    costPerToken: number;
    monthlyBudget?: number;
  };
  metadata: Record<string, unknown>;
  createdAt: number;
  status: 'active' | 'suspended' | 'trial';
}

export interface TenantUsage {
  tenantId: string;
  period: string;
  requests: number;
  tokens: number;
  cost: number;
  storage: number;
  lastUpdated: number;
}

export class TenantManager {
  private tenants: Map<string, TenantConfig> = new Map();
  private usage: Map<string, TenantUsage> = new Map();

  registerTenant(config: Omit<TenantConfig, 'createdAt'>): TenantConfig {
    const tenant: TenantConfig = {
      ...config,
      createdAt: Date.now()
    };

    this.tenants.set(tenant.id, tenant);

    this.usage.set(tenant.id, {
      tenantId: tenant.id,
      period: this.getCurrentPeriod(),
      requests: 0,
      tokens: 0,
      cost: 0,
      storage: 0,
      lastUpdated: Date.now()
    });

    return tenant;
  }

  getTenant(tenantId: string): TenantConfig | undefined {
    return this.tenants.get(tenantId);
  }

  updateTenant(tenantId: string, updates: Partial<TenantConfig>): TenantConfig {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }

    const updated = { ...tenant, ...updates };
    this.tenants.set(tenantId, updated);
    return updated;
  }

  async checkLimits(tenantId: string): Promise<{
    allowed: boolean;
    violations: string[];
  }> {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      return { allowed: false, violations: ['Tenant not found'] };
    }

    if (tenant.status !== 'active') {
      return { allowed: false, violations: [`Tenant status: ${tenant.status}`] };
    }

    const usage = this.usage.get(tenantId);
    if (!usage) {
      return { allowed: true, violations: [] };
    }

    const violations: string[] = [];

    if (tenant.billing.monthlyBudget && usage.cost >= tenant.billing.monthlyBudget) {
      violations.push('Monthly budget exceeded');
    }

    if (usage.storage > tenant.limits.maxStorageMB) {
      violations.push('Storage limit exceeded');
    }

    return {
      allowed: violations.length === 0,
      violations
    };
  }

  recordUsage(
    tenantId: string,
    requests: number,
    tokens: number,
    cost: number
  ): void {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }

    let usage = this.usage.get(tenantId);
    const currentPeriod = this.getCurrentPeriod();

    if (!usage || usage.period !== currentPeriod) {
      usage = {
        tenantId,
        period: currentPeriod,
        requests: 0,
        tokens: 0,
        cost: 0,
        storage: 0,
        lastUpdated: Date.now()
      };
    }

    usage.requests += requests;
    usage.tokens += tokens;
    usage.cost += cost;
    usage.lastUpdated = Date.now();

    this.usage.set(tenantId, usage);
  }

  getUsage(tenantId: string): TenantUsage | undefined {
    return this.usage.get(tenantId);
  }

  getAllUsage(): Map<string, TenantUsage> {
    return new Map(this.usage);
  }

  suspendTenant(tenantId: string, reason: string): void {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }

    tenant.status = 'suspended';
    tenant.metadata.suspensionReason = reason;
    tenant.metadata.suspendedAt = Date.now();
  }

  reactivateTenant(tenantId: string): void {
    const tenant = this.tenants.get(tenantId);
    if (!tenant) {
      throw new Error(`Tenant ${tenantId} not found`);
    }

    tenant.status = 'active';
    delete tenant.metadata.suspensionReason;
    delete tenant.metadata.suspendedAt;
  }

  listTenants(filters?: {
    tier?: TenantConfig['tier'];
    status?: TenantConfig['status'];
  }): TenantConfig[] {
    let tenants = Array.from(this.tenants.values());

    if (filters) {
      if (filters.tier) {
        tenants = tenants.filter(t => t.tier === filters.tier);
      }
      if (filters.status) {
        tenants = tenants.filter(t => t.status === filters.status);
      }
    }

    return tenants;
  }

  private getCurrentPeriod(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }

  exportTenantData(tenantId: string): {
    config: TenantConfig;
    usage: TenantUsage;
  } {
    const config = this.tenants.get(tenantId);
    const usage = this.usage.get(tenantId);

    if (!config) {
      throw new Error(`Tenant ${tenantId} not found`);
    }

    return {
      config,
      usage: usage || {
        tenantId,
        period: this.getCurrentPeriod(),
        requests: 0,
        tokens: 0,
        cost: 0,
        storage: 0,
        lastUpdated: Date.now()
      }
    };
  }
}

export class TenantIsolation {
  private tenantData: Map<string, Map<string, any>> = new Map();

  setData(tenantId: string, key: string, value: any): void {
    if (!this.tenantData.has(tenantId)) {
      this.tenantData.set(tenantId, new Map());
    }
    this.tenantData.get(tenantId)!.set(key, value);
  }

  getData(tenantId: string, key: string): any {
    return this.tenantData.get(tenantId)?.get(key);
  }

  deleteData(tenantId: string, key: string): boolean {
    return this.tenantData.get(tenantId)?.delete(key) || false;
  }

  clearTenantData(tenantId: string): void {
    this.tenantData.delete(tenantId);
  }

  getTenantDataKeys(tenantId: string): string[] {
    const data = this.tenantData.get(tenantId);
    return data ? Array.from(data.keys()) : [];
  }
}
