import { Subscription } from 'rxjs';
import { TOWERS } from '../domain/catalog';
import { DomainEvent } from '../domain/events';
import { Flow, SpaceKernel } from '../kernel/kernel';
import { publishTask } from '../kernel/ops';

/**
 * TCA flow (КОГДА / ЕСЛИ / ЧТО) на уровне базы:
 *  КОГДА в хабе аномалия по теме базы · ЕСЛИ прошёл cooldown реакции ·
 *  ЧТО опубликовать задание из шаблона (например, «написать про C++»).
 */
export class ReactionFlow implements Flow {
  readonly name = 'reaction';
  readonly flowType = 'OBSERVER' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.events$('SIGNAL_POSTED').subscribe((ev) => {
      if (ev.type !== 'SIGNAL_POSTED' || ev.data.signal.kind !== 'ANOMALY') return;
      const now = kernel.clock.now();
      for (const topic of ev.data.signal.topics) {
        for (const base of [...kernel.world.bases.values()]) {
          for (const r of base.reactions) {
            if (r.topic !== topic) continue;
            if (r.lastFiredAt !== null && now - r.lastFiredAt < r.cooldownMs) continue;
            kernel.commit('REACTION_FIRED', { baseId: base.id, reactionId: r.id });
            publishTask(kernel, base.id, r.template);
          }
        }
      }
    });
  }
}

/** OBSERVER flow: заметные события баз и персонажей попадают в «трубу» хаба как сигналы EVENT. */
export class PipeFlow implements Flow {
  readonly name = 'pipe';
  readonly flowType = 'OBSERVER' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus
      .events$(
        'TASK_PUBLISHED',
        'ASSIGNMENT_CLAIMED',
        'ASSIGNMENT_VERIFIED',
        'PARTICIPANT_JOINED',
        'ROTATION_STARTED',
        'BREAKER_OPENED',
        'PROJECT_STEP_DONE',
        'PROJECT_COMPLETED',
        'EPOCH_ACTIVATED',
        'EPOCH_ENDED',
        'ACHIEVEMENT_ISSUED',
      )
      .subscribe((ev) => {
        const line = this.describe(kernel, ev);
        if (!line) return;
        kernel.commit('SIGNAL_POSTED', {
          signal: {
            id: kernel.newId(),
            kind: 'EVENT',
            text: line.text,
            topics: line.topics,
            actor: line.actor ?? null,
            baseId: line.baseId,
            meta: { event: ev.type },
          },
        });
      });
  }

  private describe(kernel: SpaceKernel, ev: DomainEvent) {
    const w = kernel.world;
    const baseName = (id: string) => {
      const b = w.bases.get(id);
      return b ? `${TOWERS[b.tower].emoji} ${b.name}` : id;
    };
    const char = (id: string) => w.characters.get(id)?.name ?? id;
    switch (ev.type) {
      case 'TASK_PUBLISHED': {
        const t = ev.data.task;
        const kind = t.kind === 'ORDER' ? 'заказ' : 'дейлик';
        return {
          text: `${baseName(t.baseId)}: новый ${kind} «${t.title}» (+${t.reward})`,
          topics: t.tags,
          baseId: t.baseId,
        };
      }
      case 'ASSIGNMENT_CLAIMED': {
        const a = ev.data.assignment;
        const t = w.tasks.get(a.taskId);
        return {
          text: `${char(a.characterId)} взялся за «${t?.title ?? a.taskId}»`,
          topics: t?.tags ?? [],
          baseId: a.baseId,
          actor: { playerId: a.playerId, characterId: a.characterId },
        };
      }
      case 'ASSIGNMENT_VERIFIED': {
        const t = w.tasks.get(ev.data.taskId);
        return {
          text: `${char(ev.data.characterId)} выполнил «${t?.title ?? ev.data.taskId}»`,
          topics: t?.tags ?? [],
          baseId: ev.data.baseId,
          actor: { playerId: ev.data.playerId, characterId: ev.data.characterId },
        };
      }
      case 'PARTICIPANT_JOINED':
        return {
          text: `${char(ev.data.characterId)} остался на базе ${baseName(ev.data.baseId)}`,
          topics: [],
          baseId: ev.data.baseId,
        };
      case 'ROTATION_STARTED':
        return {
          text: `${baseName(ev.data.baseId)} сменила витрину: «${ev.data.title}»`,
          topics: [],
          baseId: ev.data.baseId,
        };
      case 'BREAKER_OPENED':
        return { text: `${char(ev.data.characterId)} устал и отдыхает`, topics: [], baseId: null };
      case 'PROJECT_STEP_DONE': {
        const step = w.projects.get(ev.data.projectId)?.steps.find((s) => s.id === ev.data.stepId);
        return {
          text: `${baseName(ev.data.baseId)}: шаг проекта «${step?.title ?? ev.data.stepId}» готов`,
          topics: [],
          baseId: ev.data.baseId,
        };
      }
      case 'PROJECT_COMPLETED': {
        const p = w.projects.get(ev.data.projectId);
        return {
          text: `${baseName(ev.data.baseId)}: проект «${p?.title ?? ev.data.projectId}» завершён`,
          topics: [],
          baseId: ev.data.baseId,
        };
      }
      case 'EPOCH_ACTIVATED': {
        const ep = w.epochs.get(ev.data.epochId);
        return {
          text: ep ? `Наступила эпоха ${ep.emoji} «${ep.title}» (${ep.themes.join(' + ')})` : `Активирована эпоха ${ev.data.epochId}`,
          topics: ep ? ep.tags.slice(0, 3) : [],
          baseId: null,
        };
      }
      case 'EPOCH_ENDED': {
        const ep = w.epochs.get(ev.data.epochId);
        return {
          text: ep ? `Эпоха ${ep.emoji} «${ep.title}» завершена` : `Завершена эпоха ${ev.data.epochId}`,
          topics: [],
          baseId: null,
        };
      }
      case 'ACHIEVEMENT_ISSUED': {
        const a = ev.data.achievement;
        return {
          text: `🏅 ${a.recipientName} получил достижение ${a.icon} «${a.title}» (+${a.points})`,
          topics: ['достижения'],
          baseId: a.location?.baseId ?? null,
          actor: a.playerId ? { playerId: a.playerId, characterId: a.characterId } : null,
        };
      }
      default:
        return null;
    }
  }
}
