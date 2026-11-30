import { describe, expect, it } from 'vitest';
import { DomainError } from '../src/domain/errors';
import { DAY, HOUR, daily, makeSpace, order, seedWorld } from './helpers';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof DomainError) return e.code;
    throw e;
  }
  return 'NO_ERROR';
}

describe('закрепление заданий (claim)', () => {
  it('ORDER на одного исполнителя: второй получает NO_FREE_SLOT, после отказа слот свободен', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order());

    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
    expect(a.status).toBe('ACTIVE');
    expect(code(() => s.svc.claim(task.id, w.master.id, w.mint.id))).toBe('NO_FREE_SLOT');
    expect(code(() => s.svc.claim(task.id, w.rival.id, w.rivalChar.id))).toBe('NO_FREE_SLOT');

    s.svc.release(a.id, w.master.id);
    expect(s.svc.claim(task.id, w.rival.id, w.rivalChar.id).status).toBe('ACTIVE');
  });

  it('ORDER с несколькими исполнителями: slots=2', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order({ slots: 2 }));
    s.svc.claim(task.id, w.master.id, w.lemon.id);
    s.svc.claim(task.id, w.master.id, w.mint.id);
    expect(code(() => s.svc.claim(task.id, w.master.id, w.bun.id))).toBe('NO_FREE_SLOT');
  });

  it('персонаж занят одним заданием; чужого персонажа брать нельзя', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const t1 = s.svc.publishTask(w.air.id, order({ title: 'Первое' }));
    const t2 = s.svc.publishTask(w.air.id, order({ title: 'Второе' }));
    s.svc.claim(t1.id, w.master.id, w.lemon.id);
    expect(code(() => s.svc.claim(t2.id, w.master.id, w.lemon.id))).toBe('CHARACTER_BUSY');
    expect(code(() => s.svc.claim(t2.id, w.rival.id, w.lemon.id))).toBe('FORBIDDEN');
    // другой персонаж того же игрока работает параллельно
    expect(s.svc.claim(t2.id, w.master.id, w.mint.id).status).toBe('ACTIVE');
  });

  it('повторный claim одного и того же задания тем же персонажем отклоняется (ORDER)', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order({ slots: 3, review: 'AUTO' }));
    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
    s.svc.submit(a.id, w.master.id);
    expect(code(() => s.svc.claim(task.id, w.master.id, w.lemon.id))).toBe('CONFLICT');
  });

  it('гонка: два синхронных claim на последний слот — выигрывает ровно один', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order());
    const results = [
      code(() => s.svc.claim(task.id, w.master.id, w.lemon.id)),
      code(() => s.svc.claim(task.id, w.rival.id, w.rivalChar.id)),
    ];
    expect(results.filter((r) => r === 'NO_ERROR')).toHaveLength(1);
    expect(s.kernel.world.occupancy(task.id)).toBe(1);
  });
});

describe('аренда (lease) и пульс', () => {
  it('без пульса слот освобождается по тику, с пульсом — продлевается', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order({ leaseSec: 3600 }));
    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);

    s.clock.advance(50 * 60_000);
    s.svc.progress(a.id, w.master.id, 'черновик готов');
    s.clock.advance(50 * 60_000); // 100 мин от клейма, но 50 от пульса
    s.svc.tick();
    expect(s.kernel.world.assignments.get(a.id)!.status).toBe('ACTIVE');

    s.clock.advance(20 * 60_000); // 70 мин без пульса
    s.svc.tick();
    expect(s.kernel.world.assignments.get(a.id)!.status).toBe('EXPIRED');
    expect(s.kernel.world.characters.get(w.lemon.id)!.expiredStreak).toBe(1);

    // слот снова свободен
    expect(s.svc.claim(task.id, w.rival.id, w.rivalChar.id).status).toBe('ACTIVE');
  });
});

describe('дейлики', () => {
  it('DAILY: раз в день на персонажа; другой персонаж и следующий день доступны', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, daily());

    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
    s.svc.submit(a.id, w.master.id); // AUTO review
    expect(code(() => s.svc.claim(task.id, w.master.id, w.lemon.id))).toBe('ALREADY_DONE_TODAY');
    expect(s.svc.claim(task.id, w.master.id, w.mint.id).status).toBe('ACTIVE');

    s.clock.advance(DAY);
    expect(s.svc.claim(task.id, w.master.id, w.lemon.id).status).toBe('ACTIVE');
    expect(s.kernel.world.tasks.get(task.id)!.status).toBe('OPEN');
  });

  it('UNLIMITED: можно сколько угодно раз в день', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, daily({ repeat: 'UNLIMITED' }));
    for (let i = 0; i < 3; i++) {
      const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
      s.svc.submit(a.id, w.master.id);
    }
    expect(s.kernel.world.tasks.get(task.id)!.completedCount).toBe(3);
  });
});

describe('приёмка и награда', () => {
  it('AUTO: сдача сразу даёт награду в валюте башни', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, daily({ reward: 7 }));
    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
    s.svc.submit(a.id, w.master.id);
    expect(s.kernel.world.balance(`player:${w.master.id}`, 'BREEZE')).toBe(7);
    expect(s.svc.profile(w.master.id).wallet).toEqual([{ code: 'BREEZE', amount: 7, tower: 'AIR' }]);
  });

  it('MANUAL: до приёмки награды нет; reject возвращает на доработку; verify платит и закрывает ORDER', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.earth.id, order({ reward: 50, review: 'MANUAL' }));
    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);

    s.svc.submit(a.id, w.master.id, { note: 'готово' });
    expect(s.kernel.world.balance(`player:${w.master.id}`, 'CLAY')).toBe(0);
    s.svc.reject(a.id, w.rival.id, 'не хватает README');
    expect(s.kernel.world.assignments.get(a.id)!.status).toBe('ACTIVE');

    s.svc.submit(a.id, w.master.id);
    s.svc.verify(a.id, w.rival.id);
    expect(s.kernel.world.balance(`player:${w.master.id}`, 'CLAY')).toBe(50);
    expect(s.kernel.world.tasks.get(task.id)!.status).toBe('DONE');
    expect(code(() => s.svc.claim(task.id, w.rival.id, w.rivalChar.id))).toBe('TASK_CLOSED');
  });

  it('запрет самоприёмки настраивается', () => {
    const s = makeSpace({ allowSelfReview: false });
    const w = seedWorld(s);
    const task = s.svc.publishTask(w.air.id, order());
    const a = s.svc.claim(task.id, w.master.id, w.lemon.id);
    s.svc.submit(a.id, w.master.id);
    expect(code(() => s.svc.verify(a.id, w.master.id))).toBe('FORBIDDEN');
    s.svc.verify(a.id, w.rival.id);
  });

  it('чужое закрепление нельзя двигать', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const a = s.svc.claim(s.svc.publishTask(w.air.id, order()).id, w.master.id, w.lemon.id);
    expect(code(() => s.svc.progress(a.id, w.rival.id))).toBe('FORBIDDEN');
    expect(code(() => s.svc.release(a.id, w.rival.id))).toBe('FORBIDDEN');
  });
});

describe('усталость персонажа (circuit breaker)', () => {
  it('3 просрочки подряд → пауза; после cooldown claim снова работает, а успех замыкает breaker', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    for (let i = 0; i < 3; i++) {
      const t = s.svc.publishTask(w.air.id, order({ title: `Заказ ${i}`, leaseSec: 60 }));
      s.svc.claim(t.id, w.master.id, w.lemon.id);
      s.clock.advance(2 * 60_000);
      s.svc.tick();
    }
    const fresh = s.svc.publishTask(w.air.id, order({ title: 'Свежий', review: 'AUTO' }));
    expect(code(() => s.svc.claim(fresh.id, w.master.id, w.lemon.id))).toBe('BREAKER_OPEN');
    // другой персонаж не затронут
    expect(s.svc.claim(fresh.id, w.master.id, w.mint.id).status).toBe('ACTIVE');
    s.svc.release([...s.kernel.world.assignments.values()].at(-1)!.id, w.master.id);

    s.clock.advance(HOUR + 1);
    const a = s.svc.claim(fresh.id, w.master.id, w.lemon.id); // half-open
    s.svc.submit(a.id, w.master.id);
    const ch = s.kernel.world.characters.get(w.lemon.id)!;
    expect(ch.breakerOpenUntil).toBeNull();
    expect(ch.expiredStreak).toBe(0);
  });
});

describe('участники базы', () => {
  it('stay оставляет персонажа на базе; на другой базе он недоступен до recall', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    const t1 = s.svc.publishTask(w.air.id, order({ review: 'AUTO' }));
    const a = s.svc.claim(t1.id, w.master.id, w.lemon.id, { stay: true });
    s.svc.submit(a.id, w.master.id);

    expect(s.kernel.world.participantsOf(w.air.id).map((p) => p.characterId)).toEqual([w.lemon.id]);
    expect(s.kernel.world.characters.get(w.lemon.id)!.location).toBe(w.air.id);

    const t2 = s.svc.publishTask(w.earth.id, order({ title: 'Другая база' }));
    expect(code(() => s.svc.claim(t2.id, w.master.id, w.lemon.id))).toBe('CHARACTER_STATIONED');

    s.svc.recall(w.master.id, w.lemon.id);
    expect(s.svc.claim(t2.id, w.master.id, w.lemon.id).status).toBe('ACTIVE');
  });

  it('station нанимает/назначает агента; повторная station переносит персонажа', () => {
    const s = makeSpace();
    const w = seedWorld(s);
    s.svc.station(w.air.id, w.master.id, w.mint.id, 'AGENT');
    s.svc.station(w.earth.id, w.master.id, w.mint.id, 'HIRED');
    expect(s.kernel.world.participantsOf(w.air.id)).toHaveLength(0);
    expect(s.kernel.world.participantsOf(w.earth.id)[0].source).toBe('HIRED');
  });
});
