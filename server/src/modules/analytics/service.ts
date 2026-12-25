// Bounded aggregate process statistics; no message contents, addresses or visitor identity ledger.
export class Analytics {
  private counters = {
    connections: 0,
    matches: 0,
    messages: 0,
    reports: 0,
    rateLimited: 0,
  };
  private hours = new Map<
    string,
    {
      hour: string;
      connections: number;
      matches: number;
      messages: number;
      reports: number;
    }
  >();
  private peak = 0;
  private waitTotalMs = 0;
  private waitSamples = 0;
  readonly since = new Date().toISOString();
  increment(name: keyof Analytics['counters']) {
    this.counters[name] = Math.min(
      Number.MAX_SAFE_INTEGER,
      this.counters[name] + 1,
    );
    const hour = new Date().toISOString().slice(0, 13) + ':00:00Z';
    let bin = this.hours.get(hour);
    if (!bin) {
      bin = { hour, connections: 0, matches: 0, messages: 0, reports: 0 };
      this.hours.set(hour, bin);
      while (this.hours.size > 168)
        this.hours.delete(this.hours.keys().next().value!);
    }
    if (name !== 'rateLimited') bin[name]++;
  }
  observeConcurrency(count: number) {
    this.peak = Math.max(this.peak, count);
  }
  observeWait(ms: number) {
    this.waitTotalMs += Math.max(0, ms);
    this.waitSamples++;
  }
  snapshot() {
    return { ...this.counters };
  }
  details() {
    return {
      hourly: [...this.hours.values()],
      peakConcurrency: this.peak,
      averageWaitSeconds: this.waitSamples
        ? this.waitTotalMs / this.waitSamples / 1000
        : null,
      waitSamples: this.waitSamples,
      since: this.since,
    };
  }
}
