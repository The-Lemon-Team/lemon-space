import { Subscription } from 'rxjs';
import { DomainEvent, eventBaseId } from '../domain/events';
import { Flow, SpaceKernel } from '../kernel/kernel';

const RETENTION_BUCKETS_FACTOR = 4; // храним baseline*window*4 назад

export interface CounterRow {
  key: string;
  current: number;
  baseline: number;
  growth: number;
}

/**
 * PROJECTION flow: учёт событий по корзинам времени.
 *  - scope `hub`   — все сообщения в космос по темам (`topic:<t>`), общее число сообщений;
 *  - scope `base:<id>` — только то, чем интересуется база (`topic:<t>` по её интересам)
 *    и её собственные события (`event:<type>`).
 * Одна и та же `fold` работает вживую (через шину) и при replay журнала.
 */
export class CounterFlow implements Flow {
  readonly name = 'counters';
  readonly flowType = 'PROJECTION' as const;
  private readonly data = new Map<string, Map<string, Map<number, number>>>();
  private kernel!: SpaceKernel;

  bind(kernel: SpaceKernel): this {
    this.kernel = kernel;
    return this;
  }

  start(kernel: SpaceKernel): Subscription {
    this.kernel = kernel;
    return kernel.bus.events$().subscribe((ev) => this.fold(ev));
  }

  fold(ev: DomainEvent): void {
    const world = this.kernel.world;
    if (ev.type === 'SIGNAL_POSTED') {
      const s = ev.data.signal;
      if (s.kind === 'MESSAGE') {
        this.hit('hub', 'messages', ev.at);
        for (const t of s.topics) {
          this.hit('hub', `topic:${t}`, ev.at);
          for (const b of world.bases.values()) {
            if (b.interests.includes(t)) this.hit(`base:${b.id}`, `topic:${t}`, ev.at);
          }
        }
      }
      return;
    }
    const baseId = eventBaseId(ev);
    if (baseId) this.hit(`base:${baseId}`, `event:${ev.type.toLowerCase()}`, ev.at);
  }

  private hit(scope: string, key: string, at: number, n = 1): void {
    const idx = Math.floor(at / this.kernel.config.bucketMs);
    const keys = this.data.get(scope) ?? new Map<string, Map<number, number>>();
    const buckets = keys.get(key) ?? new Map<number, number>();
    buckets.set(idx, (buckets.get(idx) ?? 0) + n);
    keys.set(key, buckets);
    this.data.set(scope, keys);
    this.prune(buckets, idx);
  }

  private prune(buckets: Map<number, number>, nowIdx: number): void {
    const cfg = this.kernel.config;
    const keep = (cfg.windowMs / cfg.bucketMs) * (cfg.baselineWindows + 1) * RETENTION_BUCKETS_FACTOR;
    if (buckets.size < keep * 2) return;
    for (const idx of buckets.keys()) if (idx < nowIdx - keep) buckets.delete(idx);
  }

  private sum(scope: string, key: string, fromIdx: number, toIdx: number): number {
    const buckets = this.data.get(scope)?.get(key);
    if (!buckets) return 0;
    let total = 0;
    for (const [idx, n] of buckets) if (idx >= fromIdx && idx <= toIdx) total += n;
    return total;
  }

  /** Сколько раз `key` произошло в последние `windows` окон (по умолчанию 1 окно). */
  count(scope: string, key: string, now: number, windows = 1): number {
    const { bucketMs, windowMs } = this.kernel.config;
    const nowIdx = Math.floor(now / bucketMs);
    const w = windowMs / bucketMs;
    return this.sum(scope, key, nowIdx - w * windows + 1, nowIdx);
  }

  /** Текущее окно против средней базовой линии предыдущих окон. */
  compare(scope: string, key: string, now: number): CounterRow {
    const { bucketMs, windowMs, baselineWindows } = this.kernel.config;
    const nowIdx = Math.floor(now / bucketMs);
    const w = windowMs / bucketMs;
    const current = this.sum(scope, key, nowIdx - w + 1, nowIdx);
    const past = this.sum(scope, key, nowIdx - w * (baselineWindows + 1) + 1, nowIdx - w);
    const baseline = past / baselineWindows;
    return { key, current, baseline, growth: current / Math.max(baseline, 1) };
  }

  keys(scope: string, prefix = ''): string[] {
    return [...(this.data.get(scope)?.keys() ?? [])].filter((k) => k.startsWith(prefix));
  }

  /** Топ тем / событий за текущее окно. */
  top(scope: string, prefix: string, now: number, limit = 10): CounterRow[] {
    return this.keys(scope, prefix)
      .map((k) => this.compare(scope, k, now))
      .filter((r) => r.current > 0)
      .sort((a, b) => b.current - a.current)
      .slice(0, limit);
  }
}
