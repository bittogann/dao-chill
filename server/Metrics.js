// Bộ đếm đơn giản, xuất theo định dạng văn bản của Prometheus.
export class Metrics {
  constructor() {
    this.counters = new Map();
    this.startedAt = Date.now();
  }

  count(name, n = 1) { this.counters.set(name, (this.counters.get(name) ?? 0) + n); }

  snapshot() { return Object.fromEntries(this.counters); }

  /** @param {Record<string, number>} gauges giá trị tại thời điểm hiện tại (người online, số đảo…) */
  render(gauges = {}) {
    const lines = [];
    for (const [name, value] of Object.entries(gauges)) lines.push(`# TYPE daochill_${name} gauge`, `daochill_${name} ${value}`);
    for (const [name, value] of this.counters) lines.push(`# TYPE daochill_${name}_total counter`, `daochill_${name}_total ${value}`);
    lines.push('# TYPE daochill_uptime_seconds gauge', `daochill_uptime_seconds ${Math.round((Date.now() - this.startedAt) / 1000)}`);
    return `${lines.join('\n')}\n`;
  }
}
