import { Subscription } from 'rxjs';
import { AchievementDef, IssuedAchievement } from '../domain/types';
import { Flow, SpaceKernel } from '../kernel/kernel';

/**
 * TIMER flow: автоматическая активация запланированных эпох при наступлении `startsAt`
 * и завершение активных эпох по истечении `endsAt`.
 */
export class EpochFlow implements Flow {
  readonly name = 'epoch';
  readonly flowType = 'TIMER' as const;

  start(kernel: SpaceKernel): Subscription {
    return kernel.bus.ticks$().subscribe((now) => {
      for (const ep of [...kernel.world.epochs.values()]) {
        if (ep.status === 'SCHEDULED' && ep.startsAt <= now && (ep.endsAt === null || ep.endsAt > now)) {
          kernel.commit('EPOCH_ACTIVATED', { epochId: ep.id });
        } else if (ep.status === 'ACTIVE' && ep.endsAt !== null && ep.endsAt <= now) {
          kernel.commit('EPOCH_ENDED', { epochId: ep.id, reason: 'SCHEDULE_ENDED' });
        }
      }
    });
  }
}

/**
 * PROJECTION flow: простой эмитент автоматических достижений по фактам мира.
 * Идемпотентно: одно и то же кодовое достижение выдаётся персонажу не более одного раза.
 */
export class AchievementFlow implements Flow {
  readonly name = 'achievement-emitter';
  readonly flowType = 'PROJECTION' as const;

  start(kernel: SpaceKernel): Subscription {
    const sub = new Subscription();

    sub.add(
      kernel.bus.events$('SIGNAL_POSTED').subscribe((ev) => {
        if (ev.type !== 'SIGNAL_POSTED' || ev.data.signal.kind !== 'MESSAGE') return;
        const chId = ev.data.signal.actor?.characterId;
        if (!chId) return;
        this.issueIfDefined(kernel, chId, 'first-signal', 'Первый выход на связь в общей шине Космоса');
      }),
    );

    sub.add(
      kernel.bus.events$('PARTICIPANT_JOINED').subscribe((ev) => {
        if (ev.type !== 'PARTICIPANT_JOINED') return;
        this.issueIfDefined(kernel, ev.data.characterId, 'base-pioneer', 'Разместился на станции башни');
      }),
    );

    sub.add(
      kernel.bus.events$('ASSIGNMENT_VERIFIED').subscribe((ev) => {
        if (ev.type !== 'ASSIGNMENT_VERIFIED') return;
        this.issueIfDefined(kernel, ev.data.characterId, 'first-quest', 'Успешно завершил задание в Lemon Space');
        const activeIds = kernel.world.activeEpochIds();
        if (activeIds.includes('epoch-new-year-2026')) {
          this.issueIfDefined(
            kernel,
            ev.data.characterId,
            'cyber-newyear-2026',
            'Выполнил задание на стыке Эпохи Киберпанка и Нового Года 2026',
          );
        }
      }),
    );

    return sub;
  }

  private issueIfDefined(kernel: SpaceKernel, characterId: string, code: string, reason: string): void {
    const ch = kernel.world.characters.get(characterId);
    if (!ch) return;
    if (kernel.world.hasCharacterAchievement(characterId, code)) return;

    const def = this.findDefByCode(kernel, code);
    if (!def) return;

    const achievement: IssuedAchievement = {
      id: `ach-${kernel.newId().slice(0, 10)}`,
      achievementId: def.id,
      code: def.code,
      title: def.title,
      description: def.description,
      icon: def.icon,
      rarity: def.rarity,
      points: def.points,
      characterId: ch.id,
      playerId: ch.playerId,
      recipientName: `${ch.emoji} ${ch.name}`,
      issuer: 'Эмитент Достижений (Auto)',
      sourceProject: 'lemon-space',
      reason,
      epochIds: kernel.world.activeEpochIds(),
      location: { ...ch.mapLocation },
      issuedAt: kernel.clock.now(),
    };
    kernel.commit('ACHIEVEMENT_ISSUED', { achievement });
  }

  private findDefByCode(kernel: SpaceKernel, code: string): AchievementDef | undefined {
    for (const d of kernel.world.achievementDefs.values()) {
      if (d.code === code) return d;
    }
    return undefined;
  }
}
