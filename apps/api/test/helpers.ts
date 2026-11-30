import { InMemoryJournal, Journal } from '../src/journal/journal';
import { SpaceConfig } from '../src/kernel/kernel';
import { createSpace } from '../src/kernel/create-space';
import { TaskDraft } from '../src/domain/types';

export const T0 = Date.UTC(2026, 0, 5, 12, 0, 0);
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * HOUR;

export class FakeClock {
  constructor(public t = T0) {}
  now() {
    return this.t;
  }
  advance(ms: number) {
    this.t += ms;
  }
}

export function makeSpace(config: Partial<SpaceConfig> = {}, journal?: Journal) {
  const clock = new FakeClock();
  const space = createSpace({ clock, journal: journal ?? new InMemoryJournal(), config: { tickMs: 0, ...config } });
  return { ...space, clock, svc: space.service };
}

export type TestSpace = ReturnType<typeof makeSpace>;

/** Игрок с несколькими персонажами и базы всех четырёх башен. */
export function seedWorld(s: TestSpace) {
  const master = s.svc.registerPlayer({ handle: 'master' });
  const rival = s.svc.registerPlayer({ handle: 'rival' });
  const lemon = s.svc.createCharacter(master.id, { name: 'Лимон' });
  const mint = s.svc.createCharacter(master.id, { name: 'Мята' });
  const bun = s.svc.createCharacter(master.id, { name: 'Бублик' });
  const rivalChar = s.svc.createCharacter(rival.id, { name: 'Конкурент' });
  const air = s.svc.foundBase({ tower: 'AIR', name: 'Облачная читальня', interests: ['c++', 'воздух'] });
  const earth = s.svc.foundBase({ tower: 'EARTH', name: 'Каменная стройка' });
  return { master, rival, lemon, mint, bun, rivalChar, air, earth };
}

export const order = (over: Partial<TaskDraft> = {}): TaskDraft => ({
  title: 'Сделать лендинг',
  kind: 'ORDER',
  reward: 100,
  leaseSec: 3600,
  ...over,
});

export const daily = (over: Partial<TaskDraft> = {}): TaskDraft => ({
  title: 'Заметка про воздух',
  kind: 'REPEATABLE',
  repeat: 'DAILY',
  reward: 5,
  leaseSec: 3600,
  ...over,
});
