export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  keyGenerator?: (identifier: string) => string;
}

export interface RateLimitInfo {
  allowed: boolean;
  remaining: number;
  resetTime: number;
  retryAfter?: number;
}

export class RateLimiter {
  private requests: Map<string, number[]> = new Map();
  private config: RateLimitConfig;

  constructor(config: RateLimitConfig) {
    this.config = {
      keyGenerator: (id) => id,
      ...config
    };

    setInterval(() => this.cleanup(), this.config.windowMs);
  }

  async checkLimit(identifier: string): Promise<RateLimitInfo> {
    const key = this.config.keyGenerator!(identifier);
    const now = Date.now();
    const windowStart = now - this.config.windowMs;

    let timestamps = this.requests.get(key) || [];
    timestamps = timestamps.filter(t => t > windowStart);

    const allowed = timestamps.length < this.config.maxRequests;
    const remaining = Math.max(0, this.config.maxRequests - timestamps.length);

    if (allowed) {
      timestamps.push(now);
      this.requests.set(key, timestamps);
    }

    const oldestTimestamp = timestamps[0] || now;
    const resetTime = oldestTimestamp + this.config.windowMs;
    const retryAfter = allowed ? undefined : Math.ceil((resetTime - now) / 1000);

    return {
      allowed,
      remaining,
      resetTime,
      retryAfter
    };
  }

  async consume(identifier: string): Promise<void> {
    const info = await this.checkLimit(identifier);
    if (!info.allowed) {
      throw new RateLimitError(
        `Rate limit exceeded. Retry after ${info.retryAfter} seconds.`,
        info
      );
    }
  }

  reset(identifier: string): void {
    const key = this.config.keyGenerator!(identifier);
    this.requests.delete(key);
  }

  private cleanup(): void {
    const now = Date.now();
    const windowStart = now - this.config.windowMs;

    for (const [key, timestamps] of this.requests.entries()) {
      const validTimestamps = timestamps.filter(t => t > windowStart);
      if (validTimestamps.length === 0) {
        this.requests.delete(key);
      } else {
        this.requests.set(key, validTimestamps);
      }
    }
  }

  getStats(identifier: string): {
    requestCount: number;
    remaining: number;
    resetTime: number;
  } {
    const key = this.config.keyGenerator!(identifier);
    const now = Date.now();
    const windowStart = now - this.config.windowMs;

    const timestamps = (this.requests.get(key) || []).filter(t => t > windowStart);
    const oldestTimestamp = timestamps[0] || now;

    return {
      requestCount: timestamps.length,
      remaining: Math.max(0, this.config.maxRequests - timestamps.length),
      resetTime: oldestTimestamp + this.config.windowMs
    };
  }
}

export class RateLimitError extends Error {
  constructor(message: string, public info: RateLimitInfo) {
    super(message);
    this.name = 'RateLimitError';
  }
}

export class CostTracker {
  private costs: Map<string, number> = new Map();
  private usage: Map<string, { requests: number; tokens: number }> = new Map();

  recordCost(identifier: string, cost: number, tokens: number): void {
    const currentCost = this.costs.get(identifier) || 0;
    this.costs.set(identifier, currentCost + cost);

    const currentUsage = this.usage.get(identifier) || { requests: 0, tokens: 0 };
    this.usage.set(identifier, {
      requests: currentUsage.requests + 1,
      tokens: currentUsage.tokens + tokens
    });
  }

  getCost(identifier: string): number {
    return this.costs.get(identifier) || 0;
  }

  getUsage(identifier: string): { requests: number; tokens: number; cost: number } {
    const usage = this.usage.get(identifier) || { requests: 0, tokens: 0 };
    const cost = this.costs.get(identifier) || 0;
    return { ...usage, cost };
  }

  getAllUsage(): Map<string, { requests: number; tokens: number; cost: number }> {
    const result = new Map<string, { requests: number; tokens: number; cost: number }>();
    
    for (const [identifier, usage] of this.usage.entries()) {
      const cost = this.costs.get(identifier) || 0;
      result.set(identifier, { ...usage, cost });
    }

    return result;
  }

  reset(identifier: string): void {
    this.costs.delete(identifier);
    this.usage.delete(identifier);
  }

  resetAll(): void {
    this.costs.clear();
    this.usage.clear();
  }

  exportStats(): {
    totalCost: number;
    totalRequests: number;
    totalTokens: number;
    byIdentifier: Record<string, { requests: number; tokens: number; cost: number }>;
  } {
    let totalCost = 0;
    let totalRequests = 0;
    let totalTokens = 0;
    const byIdentifier: Record<string, { requests: number; tokens: number; cost: number }> = {};

    for (const [identifier, usage] of this.usage.entries()) {
      const cost = this.costs.get(identifier) || 0;
      totalCost += cost;
      totalRequests += usage.requests;
      totalTokens += usage.tokens;
      byIdentifier[identifier] = { ...usage, cost };
    }

    return {
      totalCost,
      totalRequests,
      totalTokens,
      byIdentifier
    };
  }
}
