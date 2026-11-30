import { randomUUID } from 'node:crypto';
import { FlowType } from '@lemon/core-combinator';
import { Subscription } from 'rxjs';
import { SpaceBus } from '../bus/space-bus';
import { DomainEvent, EventMap, EventType } from '../domain/events';
import { World } from '../domain/world';
import { Journal } from '../journal/journal';

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

export interface SpaceConfig {
  /** Смещение «игрового дня» относительно UTC, минут (для дейликов). */
  dayOffsetMin: number;
  /** Размер корзины счётчиков. */
  bucketMs: number;
  /** Окно анализа аномалий. */
  windowMs: number;
  /** Сколько прошлых окон формируют базовую линию. */
  baselineWindows: number;
  anomaly: { minCount: number; growth: number; cooldownMs: number };
  breaker: { threshold: number; cooldownMs: number };
  /** В прототипе мастер играет за всех: разрешаем самому принимать свою работу. */
  allowSelfReview: boolean;
  defaultLeaseSec: { ORDER: number; REPEATABLE: number };
  /** Период реального таймера, мс (0 — не запускать). */
  tickMs: number;
}

export const DEFAULT_CONFIG: SpaceConfig = {
  dayOffsetMin: 180,
  bucketMs: 5 * 60_000,
  windowMs: 60 * 60_000,
  baselineWindows: 24,
  anomaly: { minCount: 5, growth: 3, cooldownMs: 6 * 60 * 60_000 },
  breaker: { threshold: 3, cooldownMs: 60 * 60_000 },
  allowSelfReview: true,
  defaultLeaseSec: { ORDER: 3 * 24 * 3600, REPEATABLE: 24 * 3600 },
  tickMs: 15_000,
};

/**
 * Flow — реактивный блок поверх шины Core Combinator.
 *  - `fold` — чистая проекция (вызывается и при replay журнала);
 *  - `start` — подписка на поток; реакции порождают новые факты через `kernel.commit`.
 */
export interface Flow {
  readonly name: string;
  readonly flowType: FlowType;
  fold?(ev: DomainEvent): void;
  start(kernel: SpaceKernel): Subscription;
}

export class SpaceKernel {
  readonly world = new World();
  readonly bus = new SpaceBus();
  private readonly flows: Flow[] = [];
  private subs: Subscription[] = [];
  private timer: NodeJS.Timeout | null = null;

  constructor(
    readonly journal: Journal,
    readonly clock: Clock = systemClock,
    readonly config: SpaceConfig = DEFAULT_CONFIG,
  ) {}

  register<T extends Flow>(flow: T): T {
    this.flows.push(flow);
    return flow;
  }

  newId(): string {
    return randomUUID();
  }

  /** Единственная точка записи: журнал → состояние → шина (flows реагируют). */
  commit<K extends EventType>(type: K, data: EventMap[K]): DomainEvent<K> {
    const ev = this.journal.append({ at: this.clock.now(), type, data }) as DomainEvent<K>;
    this.world.apply(ev);
    this.bus.publish(ev);
    return ev;
  }

  /** Восстановление состояния и проекций из журнала (без побочных эффектов). */
  restore(): number {
    const all = this.journal.readAll();
    for (const ev of all) {
      this.world.apply(ev);
      for (const f of this.flows) f.fold?.(ev);
    }
    return all.length;
  }

  start(): void {
    this.subs = this.flows.map((f) => f.start(this));
    if (this.config.tickMs > 0) {
      this.timer = setInterval(() => this.tick(), this.config.tickMs);
      this.timer.unref?.();
    }
  }

  stop(): void {
    for (const s of this.subs) s.unsubscribe();
    this.subs = [];
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  tick(): void {
    this.bus.publishTick(this.clock.now());
  }
}
