import { Subscription } from 'rxjs';
import { DomainEvent } from '../domain/events';
import { Flow, SpaceKernel } from '../kernel/kernel';
import { CounterFlow } from './counter.flow';

/**
 * TIMER + PROJECTION flow: на каждом тике сравнивает окно с базовой линией.
 * Рост ≥ `growth` и не меньше `minCount` сообщений → сигнал ANOMALY в хаб.
 * На сигнал могут реагировать базы (см. ReactionFlow).
 */
export class AnomalyFlow implements Flow {
  readonly name = 'anomaly';
  readonly flowType = 'TIMER' as const;
  private readonly lastAt = new Map<string, number>();

  constructor(private readonly counters: CounterFlow) {}

  fold(ev: DomainEvent): void {
    if (ev.type === 'SIGNAL_POSTED' && ev.data.signal.kind === 'ANOMALY') {
      for (const t of ev.data.signal.topics) this.lastAt.set(t, ev.at);
    }
  }

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.ticks$().subscribe((now) => {
      const { anomaly, windowMs } = kernel.config;
      for (const key of this.counters.keys('hub', 'topic:')) {
        const topic = key.slice('topic:'.length);
        const row = this.counters.compare('hub', key, now);
        if (row.current < anomaly.minCount || row.growth < anomaly.growth) continue;
        const last = this.lastAt.get(topic);
        if (last !== undefined && now - last < anomaly.cooldownMs) continue;
        this.lastAt.set(topic, now);
        const mins = Math.round(windowMs / 60_000);
        kernel.commit('SIGNAL_POSTED', {
          signal: {
            id: kernel.newId(),
            kind: 'ANOMALY',
            text: `Аномалия: #${topic} — ${row.current} за ${mins} мин (обычно ≈${row.baseline.toFixed(1)})`,
            topics: [topic],
            actor: null,
            baseId: null,
            meta: { current: row.current, baseline: row.baseline, growth: row.growth },
          },
        });
      }
    });
  }
}
