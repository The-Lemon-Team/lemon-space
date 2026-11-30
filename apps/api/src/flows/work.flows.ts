import { Subscription } from 'rxjs';
import { currencyOf } from '../domain/catalog';
import { Flow, SpaceKernel } from '../kernel/kernel';

/**
 * MUTEX flow (lease): исполнитель удерживает слот задания, пока подаёт пульс.
 * Нет пульса до `leaseUntil` → слот освобождается (EXPIRED), счётчик усталости растёт.
 */
export class LeaseFlow implements Flow {
  readonly name = 'lease';
  readonly flowType = 'MUTEX' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.ticks$().subscribe((now) => {
      for (const a of [...kernel.world.assignments.values()]) {
        if (a.status !== 'ACTIVE' || a.leaseUntil > now) continue;
        kernel.commit('ASSIGNMENT_EXPIRED', {
          assignmentId: a.id,
          taskId: a.taskId,
          baseId: a.baseId,
          playerId: a.playerId,
          characterId: a.characterId,
        });
      }
    });
  }
}

/** FSM flow (review): задания с review=AUTO принимаются сразу при сдаче. */
export class AutoReviewFlow implements Flow {
  readonly name = 'auto-review';
  readonly flowType = 'FSM' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.events$('ASSIGNMENT_SUBMITTED').subscribe((ev) => {
      if (ev.type !== 'ASSIGNMENT_SUBMITTED') return;
      const task = kernel.world.tasks.get(ev.data.taskId);
      const a = kernel.world.assignments.get(ev.data.assignmentId);
      if (!task || !a || a.status !== 'SUBMITTED' || task.review !== 'AUTO') return;
      kernel.commit('ASSIGNMENT_VERIFIED', {
        assignmentId: a.id,
        taskId: a.taskId,
        baseId: a.baseId,
        playerId: a.playerId,
        characterId: a.characterId,
        reviewerId: 'system',
      });
    });
  }
}

/** PROJECTION flow (ledger): подтверждённая работа → награда в валюте башни. */
export class RewardFlow implements Flow {
  readonly name = 'reward';
  readonly flowType = 'PROJECTION' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.events$('ASSIGNMENT_VERIFIED').subscribe((ev) => {
      if (ev.type !== 'ASSIGNMENT_VERIFIED') return;
      const task = kernel.world.tasks.get(ev.data.taskId);
      const base = kernel.world.bases.get(ev.data.baseId);
      if (!task || !base || task.reward <= 0) return;
      const currency = currencyOf(base.tower);
      kernel.commit('LEDGER_POSTED', {
        entry: {
          id: kernel.newId(),
          currency,
          from: `mint:${base.tower}`,
          to: `player:${ev.data.playerId}`,
          amount: task.reward,
          reason: 'TASK_REWARD',
          ref: {
            taskId: task.id,
            assignmentId: ev.data.assignmentId,
            characterId: ev.data.characterId,
            baseId: base.id,
          },
        },
      });
    });
  }
}

/** CONTEXT flow: исполнитель с `stay` остаётся участником базы после выполнения. */
export class ParticipantFlow implements Flow {
  readonly name = 'participants';
  readonly flowType = 'CONTEXT' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.events$('ASSIGNMENT_VERIFIED').subscribe((ev) => {
      if (ev.type !== 'ASSIGNMENT_VERIFIED') return;
      const a = kernel.world.assignments.get(ev.data.assignmentId);
      if (!a?.stay) return;
      kernel.commit('PARTICIPANT_JOINED', {
        baseId: a.baseId,
        characterId: a.characterId,
        source: 'QUEST',
        ref: a.taskId,
      });
    });
  }
}

/** CIRCUIT_BREAKER flow: N просрочек подряд — персонаж «устаёт» и не берёт новые задания до cooldown. */
export class BreakerFlow implements Flow {
  readonly name = 'breaker';
  readonly flowType = 'CIRCUIT_BREAKER' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.events$('ASSIGNMENT_EXPIRED', 'ASSIGNMENT_VERIFIED').subscribe((ev) => {
      if (ev.type !== 'ASSIGNMENT_EXPIRED' && ev.type !== 'ASSIGNMENT_VERIFIED') return;
      const c = kernel.world.characters.get(ev.data.characterId);
      if (!c) return;
      const now = kernel.clock.now();
      if (ev.type === 'ASSIGNMENT_VERIFIED') {
        if (c.breakerOpenUntil !== null) kernel.commit('BREAKER_CLOSED', { characterId: c.id });
        return;
      }
      const { threshold, cooldownMs } = kernel.config.breaker;
      const isOpen = c.breakerOpenUntil !== null && c.breakerOpenUntil > now;
      if (c.expiredStreak >= threshold && !isOpen) {
        kernel.commit('BREAKER_OPENED', { characterId: c.id, until: now + cooldownMs, streak: c.expiredStreak });
      }
    });
  }
}
