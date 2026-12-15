import { Inject, Injectable } from '@nestjs/common';
import {
  HeroContributionRole,
  computeLevelFromXp,
  normalizeTowerElement,
  xpForNextLevel,
} from '@lemon/contracts';
import type { HeroZonePresenceDto, PathRewardDto } from '@lemon/space-sdk';
import { AchievementsService } from '../achievements/achievements.service';
import { SPACE_TOKEN } from '../api/space.controller';
import { DomainError } from '../domain/errors';
import { GodModeXpAdjustmentRecord } from '../domain/types';
import { HeroicPathService } from '../heroic-path/heroic-path.service';
import { Space } from '../kernel/create-space';

export interface GodModeXpInput {
  actorId: string;
  xpDelta?: number;
  targetLevel?: number;
  skillIds?: string[];
  towerElement?: string | null;
  reason?: string;
  issuer?: string;
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface GodModeSimulateTasksInput {
  actorId: string;
  stationId: string;
  count: number;
  xpPerTask?: number;
  apPerTask?: number;
  titlePrefix?: string;
  skillIds?: string[];
  towerElement?: string | null;
  role?: HeroContributionRole;
  moveMode?: 'add' | 'teleport';
  isTest?: boolean;
  testSessionId?: string | null;
  issuer?: string;
}

export interface SpaceTestSessionSummary {
  sessionId: string;
  status: 'ACTIVE' | 'REVERTED';
  waypointsCount: number;
  rewardsCount: number;
  xpAdjustmentsCount: number;
  achievementsCount: number;
  zonesCount: number;
  affectedActorIds: string[];
  revertedAt: string | null;
  revertReason: string | null;
}

@Injectable()
export class GodModeService {
  constructor(
    @Inject(SPACE_TOKEN) private readonly space: Space,
    @Inject(HeroicPathService) private readonly heroicPath: HeroicPathService,
    @Inject(AchievementsService) private readonly achievements: AchievementsService,
  ) {}

  private get kernel() {
    return this.space.kernel;
  }

  private get world() {
    return this.space.kernel.world;
  }

  private xpRequiredForLevel(targetLevel: number): number {
    const clamped = Math.max(1, Math.min(100, Math.floor(targetLevel)));
    let needed = 0;
    for (let lvl = 1; lvl < clamped; lvl += 1) {
      needed += xpForNextLevel(lvl);
    }
    return needed;
  }

  adjustHeroXp(input: GodModeXpInput) {
    const actorId = String(input.actorId ?? '').trim();
    if (!actorId) throw new DomainError('VALIDATION', 'actorId обязателен');

    const isTest = input.isTest !== false;
    const testSessionId = isTest ? input.testSessionId?.trim() || 'default-test-session' : null;
    const prevTotalXp = this.world.totalXpOfActor(actorId, isTest);
    const prevState = computeLevelFromXp(prevTotalXp);

    let xpDelta = Number.isFinite(input.xpDelta) ? Math.round(Number(input.xpDelta)) : 0;
    if (Number.isFinite(input.targetLevel) && Number(input.targetLevel) >= 1) {
      const targetXp = this.xpRequiredForLevel(Number(input.targetLevel));
      xpDelta = targetXp - prevTotalXp;
    }

    if (xpDelta === 0) {
      return {
        actorId,
        xpDelta: 0,
        isTest,
        testSessionId,
        before: prevState,
        after: prevState,
      };
    }

    const adjustment: GodModeXpAdjustmentRecord = {
      id: `gmxp-${this.kernel.newId().slice(0, 10)}`,
      actorId,
      xpDelta,
      skillIds: Array.from(new Set((input.skillIds ?? []).map((s) => String(s).trim()).filter(Boolean))),
      towerElement: normalizeTowerElement(input.towerElement ?? null),
      reason: input.reason?.trim() || (input.targetLevel ? `GodMode set level -> ${input.targetLevel}` : `GodMode XP ${xpDelta >= 0 ? '+' : ''}${xpDelta}`),
      issuer: input.issuer?.trim() || 'lemon-forge-godmode',
      isTest,
      testSessionId,
      createdAt: this.kernel.clock.now(),
    };

    this.kernel.commit('GODMODE_XP_ADJUSTED', { adjustment });

    const nextTotalXp = this.world.totalXpOfActor(actorId, isTest);
    const nextState = computeLevelFromXp(nextTotalXp);

    if (!isTest && nextState.level > prevState.level) {
      this.kernel.commit('HERO_LEVELED_UP', {
        actorId,
        prevLevel: prevState.level,
        newLevel: nextState.level,
        totalXp: nextTotalXp,
        triggerKind: 'GODMODE_XP',
        triggerId: adjustment.id,
        triggerTitle: adjustment.reason,
      });
    }

    return {
      actorId,
      adjustmentId: adjustment.id,
      xpDelta,
      isTest,
      testSessionId,
      before: prevState,
      after: nextState,
    };
  }

  placeHero(input: {
    actorId: string;
    stationId: string;
    role?: string;
    currentWorkSummary?: string;
    towerElement?: string | null;
    moveMode?: 'add' | 'teleport';
    isTest?: boolean;
    testSessionId?: string | null;
  }): HeroZonePresenceDto[] {
    const actorId = String(input.actorId ?? '').trim();
    const stationId = String(input.stationId ?? '').trim();
    if (!actorId || !stationId) {
      throw new DomainError('VALIDATION', 'actorId и stationId обязательны');
    }

    const isTest = input.isTest !== false;
    const testSessionId = isTest ? input.testSessionId?.trim() || 'default-test-session' : null;

    if (input.moveMode === 'teleport') {
      const currentZones = this.world.zonesOfActor(actorId, true);
      for (const z of currentZones) {
        if (z.zoneId !== stationId) {
          // Only remove zones belonging to this test session when in test mode so real zones stay intact!
          if (!isTest || z.testSessionId === testSessionId) {
            this.heroicPath.leaveHeroZone(actorId, z.zoneId);
          }
        }
      }
    }

    return this.heroicPath.upsertHeroZone(actorId, {
      zoneId: stationId,
      towerElement: normalizeTowerElement(input.towerElement ?? null),
      role: input.role ?? 'PERFORMER',
      currentWorkSummary:
        input.currentWorkSummary ??
        `${isTest ? '🧪 Тестовое размещение' : '⚡ Размещение'} на станции ${stationId}`,
      isTest,
      testSessionId,
    });
  }

  simulateStationTasks(input: GodModeSimulateTasksInput) {
    const actorId = String(input.actorId ?? '').trim();
    const stationId = String(input.stationId ?? '').trim();
    const count = Math.min(50, Math.max(1, Math.floor(Number(input.count ?? 1))));
    if (!actorId || !stationId) {
      throw new DomainError('VALIDATION', 'actorId и stationId обязательны');
    }

    const isTest = input.isTest !== false;
    const testSessionId = isTest ? input.testSessionId?.trim() || 'default-test-session' : null;
    const xpPerTask = Math.max(10, Math.round(Number(input.xpPerTask ?? 100)));
    const apPerTask = Math.max(0, Math.round(Number(input.apPerTask ?? 25)));
    const role: HeroContributionRole = input.role ?? 'PERFORMER';
    const station = this.world.stationNodes.get(stationId);
    const towerElement = normalizeTowerElement(input.towerElement ?? station?.towerElement ?? null);
    const prevState = computeLevelFromXp(this.world.totalXpOfActor(actorId, isTest));

    const zones = this.placeHero({
      actorId,
      stationId,
      role,
      towerElement,
      moveMode: input.moveMode ?? 'add',
      currentWorkSummary: `${isTest ? '🧪 ' : ''}Симуляция ${count} задач на ${station?.title ?? stationId}`,
      isTest,
      testSessionId,
    });

    const activeZone = zones.find((z) => z.zoneId === stationId);
    const baseX = activeZone?.x ?? station?.x ?? 0;
    const baseY = activeZone?.y ?? station?.y ?? 0;

    const createdWaypointIds: string[] = [];
    const createdRewards: PathRewardDto[] = [];
    const prefix = input.titlePrefix?.trim() || `Тестовая задача @ ${station?.title ?? stationId}`;
    const runTag = this.kernel.newId().slice(0, 6);

    for (let idx = 1; idx <= count; idx += 1) {
      const wpId = `wp-gm-${runTag}-${idx}`;
      const angle = ((idx * 137.5) % 360) * (Math.PI / 180);
      const radius = 56 + ((idx * 17) % 48);
      const x = Math.round(baseX + Math.cos(angle) * radius);
      const y = Math.round(baseY + Math.sin(angle) * radius);
      const now = this.kernel.clock.now();
      const taskId = `gm-task-${runTag}-${idx}`;
      const title = `${isTest ? '🧪 ' : ''}${prefix} #${idx}`;

      this.kernel.commit('WAYPOINT_CREATED', {
        waypoint: {
          id: wpId,
          title,
          subtitle: `GodMode · ${stationId} (${idx}/${count})`,
          emoji: isTest ? '🧪' : '⚡',
          x,
          y,
          stage: 'done',
          parentId: null,
          originStationId: station?.id ?? null,
          zoneId: stationId,
          rationale: `Сгенерировано через Lemon Forge GodMode (session: ${testSessionId ?? 'live'})`,
          curatorActorId: actorId,
          curatorName: actorId,
          participantActorIds: [actorId],
          skillIds: input.skillIds ?? [],
          approvals: [],
          tasksBoardId: null,
          attachedTaskIds: [taskId],
          lemonBoardsSlug: null,
          localNotes: [],
          promotedStationId: null,
          archivedInHallOfFame: false,
          isTest,
          testSessionId,
          createdAt: now,
          updatedAt: now,
        },
      });
      createdWaypointIds.push(wpId);

      const { reward } = this.heroicPath.issuePathReward({
        sourceRef: `gm:${testSessionId ?? 'live'}:${runTag}:${idx}:${actorId}`,
        title,
        summary: `Симуляция выполнения задачи #${idx}/${count} на станции ${stationId}`,
        taskId,
        zoneId: stationId,
        pointId: wpId,
        towerElement,
        recipientActorIds: [actorId],
        recipientRoles: { [actorId]: role },
        apReward: apPerTask,
        basePointsOverride: xpPerTask,
        skillIds: input.skillIds ?? [],
        issuedBy: input.issuer?.trim() || 'lemon-forge-godmode',
        isTest,
        testSessionId,
      });
      createdRewards.push(reward);
    }

    const nextState = computeLevelFromXp(this.world.totalXpOfActor(actorId, isTest));

    return {
      actorId,
      stationId,
      count,
      isTest,
      testSessionId,
      createdWaypointIds,
      createdRewardIds: createdRewards.map((r) => r.id),
      totalXpAwarded: nextState.totalXp - prevState.totalXp,
      before: prevState,
      after: nextState,
      activeZonesCount: zones.length,
    };
  }

  rollbackTestSession(sessionId: string, reason?: string, revertedBy = 'lemon-forge-godmode') {
    const sid = String(sessionId ?? '').trim();
    if (!sid) throw new DomainError('VALIDATION', 'sessionId обязателен');

    const alreadyReverted = this.world.revertedTestSessions.has(sid);
    if (!alreadyReverted) {
      this.kernel.commit('GODMODE_SESSION_REVERTED', {
        sessionId: sid,
        reason: reason?.trim() || `Откат тестовой сессии ${sid}`,
        revertedBy,
      });
    }

    const summary = this.listTestSessions().find((s) => s.sessionId === sid) ?? null;
    return {
      sessionId: sid,
      alreadyReverted,
      reverted: true,
      summary,
    };
  }

  listTestSessions(): SpaceTestSessionSummary[] {
    const map = new Map<
      string,
      {
        waypointsCount: number;
        rewardsCount: number;
        xpAdjustmentsCount: number;
        achievementsCount: number;
        zonesCount: number;
        actors: Set<string>;
      }
    >();

    const touch = (sid?: string | null) => {
      const clean = sid?.trim();
      if (!clean) return null;
      let bucket = map.get(clean);
      if (!bucket) {
        bucket = {
          waypointsCount: 0,
          rewardsCount: 0,
          xpAdjustmentsCount: 0,
          achievementsCount: 0,
          zonesCount: 0,
          actors: new Set<string>(),
        };
        map.set(clean, bucket);
      }
      return bucket;
    };

    for (const wp of this.world.waypoints.values()) {
      const b = touch(wp.testSessionId);
      if (!b) continue;
      b.waypointsCount += 1;
      if (wp.curatorActorId) b.actors.add(wp.curatorActorId);
      for (const a of wp.participantActorIds ?? []) b.actors.add(a);
    }
    for (const r of this.world.pathRewards) {
      const b = touch(r.testSessionId);
      if (!b) continue;
      b.rewardsCount += 1;
      for (const a of r.recipientActorIds) b.actors.add(a);
    }
    for (const adj of this.world.godModeXpAdjustments) {
      const b = touch(adj.testSessionId);
      if (!b) continue;
      b.xpAdjustmentsCount += 1;
      b.actors.add(adj.actorId);
    }
    for (const g of this.world.achievementGrants) {
      const b = touch(g.testSessionId);
      if (!b) continue;
      b.achievementsCount += 1;
      for (const a of g.recipientActorIds) b.actors.add(a);
    }
    for (const zMap of this.world.heroZones.values()) {
      for (const z of zMap.values()) {
        const b = touch(z.testSessionId);
        if (!b) continue;
        b.zonesCount += 1;
        b.actors.add(z.actorId);
      }
    }
    for (const sid of this.world.revertedTestSessions.keys()) {
      touch(sid);
    }

    return [...map.entries()].map(([sessionId, b]) => {
      const rev = this.world.revertedTestSessions.get(sessionId);
      return {
        sessionId,
        status: rev ? 'REVERTED' : 'ACTIVE',
        waypointsCount: b.waypointsCount,
        rewardsCount: b.rewardsCount,
        xpAdjustmentsCount: b.xpAdjustmentsCount,
        achievementsCount: b.achievementsCount,
        zonesCount: b.zonesCount,
        affectedActorIds: [...b.actors].sort(),
        revertedAt: rev ? new Date(rev.at).toISOString() : null,
        revertReason: rev?.reason ?? null,
      };
    });
  }
}
