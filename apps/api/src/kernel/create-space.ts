import { Journal, InMemoryJournal } from '../journal/journal';
import { AnomalyFlow } from '../flows/anomaly.flow';
import { CounterFlow } from '../flows/counter.flow';
import { AchievementFlow, EpochFlow } from '../flows/ecosystem.flows';
import { PipeFlow, ReactionFlow } from '../flows/hub.flows';
import { ProjectFlow, RotationFlow } from '../flows/structure.flows';
import { AutoReviewFlow, BreakerFlow, LeaseFlow, ParticipantFlow, RewardFlow } from '../flows/work.flows';
import { Clock, DEFAULT_CONFIG, SpaceConfig, SpaceKernel, systemClock } from './kernel';
import { SpaceService } from './space.service';

export interface CreateSpaceOptions {
  journal?: Journal;
  clock?: Clock;
  config?: Partial<SpaceConfig>;
  /** false — не запускать реальный таймер и подписки (для тестов вручную: `start()` вызывается всё равно). */
  autostart?: boolean;
}

/** Сборка мира: ядро + набор flows. Порядок регистрации = порядок реакций на одно событие. */
export function createSpace(opts: CreateSpaceOptions = {}) {
  const config: SpaceConfig = { ...DEFAULT_CONFIG, ...opts.config };
  const kernel = new SpaceKernel(opts.journal ?? new InMemoryJournal(), opts.clock ?? systemClock, config);

  const counters = kernel.register(new CounterFlow().bind(kernel));
  kernel.register(new AutoReviewFlow());
  kernel.register(new RewardFlow());
  kernel.register(new ParticipantFlow());
  kernel.register(new BreakerFlow());
  kernel.register(new ProjectFlow());
  kernel.register(new RotationFlow());
  kernel.register(new LeaseFlow());
  kernel.register(new AnomalyFlow(counters));
  kernel.register(new ReactionFlow());
  kernel.register(new EpochFlow());
  kernel.register(new AchievementFlow());
  kernel.register(new PipeFlow());

  kernel.restore();
  if (opts.autostart !== false) kernel.start();

  return { kernel, service: new SpaceService(kernel, counters), counters };
}

export type Space = ReturnType<typeof createSpace>;
