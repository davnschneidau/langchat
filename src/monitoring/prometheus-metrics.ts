export interface MetricValue {
  value: number;
  labels: Record<string, string>;
  timestamp: number;
}

export class Counter {
  private value: number = 0;
  private values: Map<string, number> = new Map();

  constructor(private name: string, private help: string, private labelNames: string[] = []) {}

  inc(labels?: Record<string, string>, amount: number = 1): void {
    if (labels && this.labelNames.length > 0) {
      const key = this.serializeLabels(labels);
      this.values.set(key, (this.values.get(key) || 0) + amount);
    } else {
      this.value += amount;
    }
  }

  get(labels?: Record<string, string>): number {
    if (labels) {
      const key = this.serializeLabels(labels);
      return this.values.get(key) || 0;
    }
    return this.value;
  }

  reset(): void {
    this.value = 0;
    this.values.clear();
  }

  toPrometheus(): string {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} counter\n`;

    if (this.labelNames.length === 0) {
      output += `${this.name} ${this.value}\n`;
    } else {
      for (const [key, value] of this.values.entries()) {
        output += `${this.name}{${key}} ${value}\n`;
      }
    }

    return output;
  }

  private serializeLabels(labels: Record<string, string>): string {
    return this.labelNames
      .map(name => `${name}="${labels[name] || ''}"`)
      .join(',');
  }
}

export class Gauge {
  private value: number = 0;
  private values: Map<string, number> = new Map();

  constructor(private name: string, private help: string, private labelNames: string[] = []) {}

  set(value: number, labels?: Record<string, string>): void {
    if (labels && this.labelNames.length > 0) {
      const key = this.serializeLabels(labels);
      this.values.set(key, value);
    } else {
      this.value = value;
    }
  }

  inc(labels?: Record<string, string>, amount: number = 1): void {
    if (labels && this.labelNames.length > 0) {
      const key = this.serializeLabels(labels);
      this.values.set(key, (this.values.get(key) || 0) + amount);
    } else {
      this.value += amount;
    }
  }

  dec(labels?: Record<string, string>, amount: number = 1): void {
    this.inc(labels, -amount);
  }

  get(labels?: Record<string, string>): number {
    if (labels) {
      const key = this.serializeLabels(labels);
      return this.values.get(key) || 0;
    }
    return this.value;
  }

  toPrometheus(): string {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} gauge\n`;

    if (this.labelNames.length === 0) {
      output += `${this.name} ${this.value}\n`;
    } else {
      for (const [key, value] of this.values.entries()) {
        output += `${this.name}{${key}} ${value}\n`;
      }
    }

    return output;
  }

  private serializeLabels(labels: Record<string, string>): string {
    return this.labelNames
      .map(name => `${name}="${labels[name] || ''}"`)
      .join(',');
  }
}

export class Histogram {
  private buckets: number[];
  private counts: Map<string, number[]> = new Map();
  private sums: Map<string, number> = new Map();
  private totalCounts: Map<string, number> = new Map();

  constructor(
    private name: string,
    private help: string,
    private labelNames: string[] = [],
    buckets: number[] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10]
  ) {
    this.buckets = [...buckets, Infinity];
  }

  observe(value: number, labels?: Record<string, string>): void {
    const key = labels ? this.serializeLabels(labels) : '';

    if (!this.counts.has(key)) {
      this.counts.set(key, new Array(this.buckets.length).fill(0));
      this.sums.set(key, 0);
      this.totalCounts.set(key, 0);
    }

    const counts = this.counts.get(key)!;
    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]) {
        counts[i]++;
      }
    }

    this.sums.set(key, this.sums.get(key)! + value);
    this.totalCounts.set(key, this.totalCounts.get(key)! + 1);
  }

  toPrometheus(): string {
    let output = `# HELP ${this.name} ${this.help}\n`;
    output += `# TYPE ${this.name} histogram\n`;

    for (const [key, counts] of this.counts.entries()) {
      const labelStr = key ? `{${key}}` : '';

      for (let i = 0; i < this.buckets.length; i++) {
        const le = this.buckets[i] === Infinity ? '+Inf' : this.buckets[i].toString();
        output += `${this.name}_bucket${labelStr.replace('}', `,le="${le}"}`)} ${counts[i]}\n`;
      }

      output += `${this.name}_sum${labelStr} ${this.sums.get(key)}\n`;
      output += `${this.name}_count${labelStr} ${this.totalCounts.get(key)}\n`;
    }

    return output;
  }

  private serializeLabels(labels: Record<string, string>): string {
    return this.labelNames
      .map(name => `${name}="${labels[name] || ''}"`)
      .join(',');
  }
}

export class MetricsRegistry {
  private counters: Map<string, Counter> = new Map();
  private gauges: Map<string, Gauge> = new Map();
  private histograms: Map<string, Histogram> = new Map();

  registerCounter(name: string, help: string, labelNames?: string[]): Counter {
    const counter = new Counter(name, help, labelNames);
    this.counters.set(name, counter);
    return counter;
  }

  registerGauge(name: string, help: string, labelNames?: string[]): Gauge {
    const gauge = new Gauge(name, help, labelNames);
    this.gauges.set(name, gauge);
    return gauge;
  }

  registerHistogram(name: string, help: string, labelNames?: string[], buckets?: number[]): Histogram {
    const histogram = new Histogram(name, help, labelNames, buckets);
    this.histograms.set(name, histogram);
    return histogram;
  }

  getCounter(name: string): Counter | undefined {
    return this.counters.get(name);
  }

  getGauge(name: string): Gauge | undefined {
    return this.gauges.get(name);
  }

  getHistogram(name: string): Histogram | undefined {
    return this.histograms.get(name);
  }

  metrics(): string {
    let output = '';

    for (const counter of this.counters.values()) {
      output += counter.toPrometheus() + '\n';
    }

    for (const gauge of this.gauges.values()) {
      output += gauge.toPrometheus() + '\n';
    }

    for (const histogram of this.histograms.values()) {
      output += histogram.toPrometheus() + '\n';
    }

    return output;
  }

  reset(): void {
    for (const counter of this.counters.values()) {
      counter.reset();
    }
  }
}

export class ApplicationMetrics {
  private registry: MetricsRegistry;

  public requestsTotal: Counter;
  public requestDuration: Histogram;
  public activeRequests: Gauge;
  public llmCallsTotal: Counter;
  public llmTokensTotal: Counter;
  public llmCostTotal: Counter;
  public cacheHits: Counter;
  public cacheMisses: Counter;
  public guardrailChecks: Counter;
  public guardrailFailures: Counter;
  public agentInvocations: Counter;
  public circuitBreakerState: Gauge;
  public rateLimitExceeded: Counter;

  constructor() {
    this.registry = new MetricsRegistry();

    this.requestsTotal = this.registry.registerCounter(
      'chat_requests_total',
      'Total number of chat requests',
      ['status', 'user_id']
    );

    this.requestDuration = this.registry.registerHistogram(
      'chat_request_duration_seconds',
      'Duration of chat requests in seconds',
      ['status'],
      [0.1, 0.5, 1, 2, 5, 10, 30]
    );

    this.activeRequests = this.registry.registerGauge(
      'chat_active_requests',
      'Number of active chat requests'
    );

    this.llmCallsTotal = this.registry.registerCounter(
      'llm_calls_total',
      'Total number of LLM API calls',
      ['model', 'status']
    );

    this.llmTokensTotal = this.registry.registerCounter(
      'llm_tokens_total',
      'Total number of tokens used',
      ['model', 'type']
    );

    this.llmCostTotal = this.registry.registerCounter(
      'llm_cost_total',
      'Total cost of LLM calls in USD',
      ['model', 'user_id']
    );

    this.cacheHits = this.registry.registerCounter(
      'cache_hits_total',
      'Total number of cache hits',
      ['cache_type']
    );

    this.cacheMisses = this.registry.registerCounter(
      'cache_misses_total',
      'Total number of cache misses',
      ['cache_type']
    );

    this.guardrailChecks = this.registry.registerCounter(
      'guardrail_checks_total',
      'Total number of guardrail checks',
      ['guardrail_name', 'type']
    );

    this.guardrailFailures = this.registry.registerCounter(
      'guardrail_failures_total',
      'Total number of guardrail failures',
      ['guardrail_name']
    );

    this.agentInvocations = this.registry.registerCounter(
      'agent_invocations_total',
      'Total number of agent invocations',
      ['agent_name', 'status']
    );

    this.circuitBreakerState = this.registry.registerGauge(
      'circuit_breaker_state',
      'Circuit breaker state (0=closed, 1=open, 2=half-open)',
      ['service']
    );

    this.rateLimitExceeded = this.registry.registerCounter(
      'rate_limit_exceeded_total',
      'Total number of rate limit exceeded errors',
      ['user_id']
    );
  }

  getMetrics(): string {
    return this.registry.metrics();
  }

  reset(): void {
    this.registry.reset();
  }
}
