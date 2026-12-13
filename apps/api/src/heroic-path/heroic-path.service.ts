import { Inject, Injectable } from '@nestjs/common';
import {
  HERO_ROLE_XP_MULTIPLIER,
  HeroContributionRole,
  TowerElement,
  calculatePathPoints,
  computeLevelFromXp,
  normalizeTowerElement,
  suggestGuildRankFromLevel,
} from '@lemon/contracts';
import type {
  AchievementGrantDto,
  HeroLevelState,
  HeroProgressionDto,
  HeroSkillXpSummaryDto,
  HeroZonePresenceDto,
  HeroicPathPointDto,
  HeroicPathResponseDto,
  IssuePathRewardInput,
  PathRewardDto,
  UpsertHeroZoneInput,
  XpLedgerEntryDto,
} from '@lemon/space-sdk';
import { AchievementsService } from '../achievements/achievements.service';
import { SPACE_TOKEN } from '../api/space.controller';
import { DomainError } from '../domain/errors';
import { HeroZonePresenceRecord, PathRewardRecord } from '../domain/types';
import { Space } from '../kernel/create-space';

@Injectable()
export class HeroicPathService {
  constructor(
    @Inject(SPACE_TOKEN) private readonly space: Space,
    @Inject(AchievementsService) private readonly achievements: AchievementsService,
  ) {}

  private get kernel() {
    return this.space.kernel;
  }

  private get world() {
    return this.space.kernel.world;
  }

  /**
   * Мульти-присутствие: закрепляет героя за зоной/башней/проектом, не удаляя его из остальных зон.
   * Например, герой может одновременно работать в `lemon-seasons` и `lemon-watchers`.
   */
  upsertHeroZone(actorId: string, input: UpsertHeroZoneInput): HeroZonePresenceDto[] {
    const cleanActorId = actorId.trim();
    const zoneId = input.zoneId?.trim();
    if (!cleanActorId || !zoneId) {
      throw new DomainError('VALIDATION', 'actorId и zoneId обязательны');
    }

    const station = this.world.stationNodes.get(zoneId);
    const now = this.kernel.clock.now();
    const today = new Date(now).toISOString().slice(0, 10);

    const record: HeroZonePresenceRecord = {
      actorId: cleanActorId,
      zoneId,
      zoneKind:
        input.zoneKind ??
        (station ? (station.kind === 'project' ? 'PROJECT' : 'TOWER') : 'PROJECT'),
      title: (input.title ?? station?.title ?? zoneId).trim(),
      emoji: (input.emoji ?? station?.emoji ?? '🛰️').trim() || '🛰️',
      towerElement: normalizeTowerElement(input.towerElement ?? station?.towerElement ?? null),
      role: input.role?.trim() || null,
      currentWorkSummary: input.currentWorkSummary?.trim() || null,
      activeTaskIds: Array.from(new Set((input.activeTaskIds ?? []).map((t) => String(t).trim()).filter(Boolean))),
      skillIds: Array.from(new Set((input.skillIds ?? []).map((s) => String(s).trim()).filter(Boolean))),
      targetPoints: Number.isFinite(input.targetPoints) ? Number(input.targetPoints) : null,
      x: Number.isFinite(input.x) ? Math.round(Number(input.x)) : (station?.x ?? 0),
      y: Number.isFinite(input.y) ? Math.round(Number(input.y)) : (station?.y ?? 0),
      since: now,
      lastActiveAt: now,
      activeDays: [today],
    };

    this.kernel.commit('HERO_ZONE_UPSERTED', { actorId: cleanActorId, zone: record });
    return this.listHeroZones(cleanActorId);
  }

  leaveHeroZone(actorId: string, zoneId: string): HeroZonePresenceDto[] {
    const cleanActorId = actorId.trim();
    const cleanZoneId = zoneId.trim();
    if (!cleanActorId || !cleanZoneId) {
      throw new DomainError('VALIDATION', 'actorId и zoneId обязательны');
    }
    this.kernel.commit('HERO_ZONE_LEFT', { actorId: cleanActorId, zoneId: cleanZoneId });
    return this.listHeroZones(cleanActorId);
  }

  listHeroZones(actorId: string): HeroZonePresenceDto[] {
    const cleanActorId = actorId.trim();
    const key = cleanActorId.toLowerCase();
    const rewards = this.world.rewardsOfActor(cleanActorId);

    // Combine explicit multi-zone presence with any StationNode resident entries
    const byZoneId = new Map<string, HeroZonePresenceRecord>();
    for (const z of this.world.zonesOfActor(cleanActorId)) {
      byZoneId.set(z.zoneId, z);
    }
    for (const st of this.world.stationNodes.values()) {
      const resident = st.residents.find((r) => r.actorId.trim().toLowerCase() === key);
      if (resident && !byZoneId.has(st.id)) {
        byZoneId.set(st.id, {
          actorId: cleanActorId,
          zoneId: st.id,
          zoneKind: st.kind === 'project' ? 'PROJECT' : 'TOWER',
          title: st.title,
          emoji: st.emoji,
          towerElement: st.towerElement,
          role: resident.role ?? null,
          currentWorkSummary: null,
          activeTaskIds: [...st.attachedTaskIds],
          skillIds: [],
          targetPoints: null,
          x: st.x,
          y: st.y,
          since: st.createdAt,
          lastActiveAt: st.createdAt,
          activeDays: [new Date(st.createdAt).toISOString().slice(0, 10)],
        });
      }
    }

    return [...byZoneId.values()]
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      .map((z) => {
        let workPoints = 0;
        for (const r of rewards) {
          if (r.zoneId === z.zoneId) {
            const matched = r.recipientActorIds.find((id) => id.toLowerCase() === key);
            if (matched) workPoints += r.perActorPP[matched] ?? r.ppBreakdown.totalPP;
          }
        }
        return {
          zoneId: z.zoneId,
          zoneKind: z.zoneKind,
          title: z.title,
          emoji: z.emoji,
          towerElement: normalizeTowerElement(z.towerElement),
          role: z.role,
          currentWorkSummary: z.currentWorkSummary,
          activeTaskIds: [...z.activeTaskIds],
          skillIds: [...z.skillIds],
          workPoints,
          targetPoints: z.targetPoints,
          activeDaysCount: Math.max(1, z.activeDays.length),
          x: z.x,
          y: z.y,
          since: new Date(z.since).toISOString(),
          lastActiveAt: new Date(z.lastActiveAt).toISOString(),
        };
      });
  }

  setWaypointParticipant(waypointId: string, actorId: string, action: 'JOIN' | 'LEAVE' = 'JOIN') {
    const wp = this.world.waypoints.get(waypointId);
    if (!wp) throw new DomainError('NOT_FOUND', `Точка пути ${waypointId} не найдена`);
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');

    this.kernel.commit('WAYPOINT_PARTICIPANT_SET', {
      waypointId: wp.id,
      actorId: cleanActorId,
      action,
    });
    return this.world.waypoints.get(wp.id)!;
  }

  /**
   * Начисление PathReward за выполненную работу на точке пути:
   * - Считает гибридный PP (Base AP + Deliverables с капом × CraftBonus × RoleMultiplier)
   * - Привязывает economyTxRefs, skillIds, portfolioItemIds
   * - Опционально выдаёт групповое/персональное достижение ("в награду — достижение")
   * - Идемпотентен по `sourceRef`
   */
  issuePathReward(input: IssuePathRewardInput): { reward: PathRewardDto; grants: AchievementGrantDto[] } {
    const sourceRef = input.sourceRef?.trim() || null;
    if (sourceRef) {
      const existing = this.world.pathRewardsBySourceRef.get(sourceRef);
      if (existing) {
        const grants = existing.achievementGrantIds
          .map((id) => this.world.achievementGrants.find((g) => g.id === id))
          .filter(Boolean)
          .map((g) => this.achievements.toGrantDto(g!));
        return { reward: this.toRewardDto(existing), grants };
      }
    }

    const title = (input.title ?? '').trim();
    if (!title) throw new DomainError('VALIDATION', 'title обязателен для PathReward');

    const recipients = Array.from(
      new Set((input.recipientActorIds ?? []).map((id) => String(id).trim()).filter(Boolean)),
    );
    if (recipients.length === 0) {
      throw new DomainError('VALIDATION', 'Укажите хотя бы одного получателя в recipientActorIds');
    }

    // Calculate canonical base breakdown (role = PERFORMER 1.0), then per-actor by role multiplier
    const baseBreakdown = calculatePathPoints({
      apReward: input.apReward,
      basePointsOverride: input.basePointsOverride,
      deliverables: input.deliverables,
      craftBonusPct: input.craftBonusPct,
      craftBonusReason: input.craftBonusReason,
      role: 'PERFORMER',
    });

    const recipientRoles: Record<string, HeroContributionRole> = {};
    const perActorPP: Record<string, number> = {};
    const prevLevels = new Map<string, number>();

    for (const actorId of recipients) {
      const role: HeroContributionRole =
        input.recipientRoles?.[actorId] && input.recipientRoles[actorId] in HERO_ROLE_XP_MULTIPLIER
          ? input.recipientRoles[actorId]
          : 'PERFORMER';
      recipientRoles[actorId] = role;
      const roleMult = HERO_ROLE_XP_MULTIPLIER[role];
      perActorPP[actorId] = Math.max(0, Math.round(baseBreakdown.totalPP * roleMult));
      prevLevels.set(actorId, computeLevelFromXp(this.world.totalXpOfActor(actorId)).level);
    }

    const deliverableSkills = baseBreakdown.baseFromContent.flatMap((d) => d.skillIds);
    const skillIds = Array.from(
      new Set([...(input.skillIds ?? []), ...deliverableSkills].map((s) => String(s).trim()).filter(Boolean)),
    );

    const portfolioFromDeliverables = baseBreakdown.baseFromContent
      .filter((d) => d.kind === 'PORTFOLIO_CASE')
      .map((d) => d.refId);
    const portfolioItemIds = Array.from(
      new Set(
        [...(input.portfolioItemIds ?? []), ...portfolioFromDeliverables]
          .map((id) => String(id).trim())
          .filter(Boolean),
      ),
    );

    const epochIds = Array.from(
      new Set(input.epochIds && input.epochIds.length > 0 ? input.epochIds : this.world.activeEpochIds()),
    );

    const rewardId = `rew-${this.kernel.newId().slice(0, 10)}`;
    const achievementGrantIds = Array.from(new Set(input.achievementGrantIds ?? []));
    const createdGrants: AchievementGrantDto[] = [];

    const reward: PathRewardRecord = {
      id: rewardId,
      sourceRef,
      title,
      summary: (input.summary ?? title).trim(),
      pointId: input.pointId?.trim() || null,
      zoneId: input.zoneId?.trim() || null,
      taskId: input.taskId?.trim() || null,
      towerElement: normalizeTowerElement(input.towerElement ?? null),
      recipientActorIds: recipients,
      recipientRoles,
      ppBreakdown: baseBreakdown,
      perActorPP,
      skillIds,
      portfolioItemIds,
      economyTxRefs: (input.economyTxRefs ?? []).map((tx) => ({
        actorId: String(tx.actorId),
        txId: String(tx.txId),
        currency: String(tx.currency || 'AP'),
        amount: Number(tx.amount || 0),
      })),
      achievementGrantIds,
      epochIds,
      issuedBy: (input.issuedBy ?? 'Genesis Эмитент').trim() || 'Genesis Эмитент',
      issuedAt: this.kernel.clock.now(),
    };

    // If inline achievement grant is requested ("в награду — достижение"), issue it linked to this reward
    if (input.grantAchievement) {
      const grant = this.achievements.grantAchievement({
        ...input.grantAchievement,
        recipientActorIds: recipients,
        rewardId,
        pointId: input.grantAchievement.pointId ?? reward.pointId,
        zoneId: input.grantAchievement.zoneId ?? reward.zoneId,
        towerElement: input.grantAchievement.towerElement ?? reward.towerElement ?? undefined,
        skillIds: Array.from(new Set([...(input.grantAchievement.skillIds ?? []), ...skillIds])),
        epochIds,
        sourceRef: sourceRef ? `${sourceRef}:ach` : undefined,
      });
      createdGrants.push(grant);
      if (!reward.achievementGrantIds.includes(grant.id)) {
        reward.achievementGrantIds.push(grant.id);
      }
    }

    this.kernel.commit('PATH_REWARD_ISSUED', { reward });

    for (const actorId of recipients) {
      const prevLevel = prevLevels.get(actorId) ?? 1;
      const newTotalXp = this.world.totalXpOfActor(actorId);
      const newLevel = computeLevelFromXp(newTotalXp).level;
      if (newLevel > prevLevel) {
        this.kernel.commit('HERO_LEVELED_UP', {
          actorId,
          prevLevel,
          newLevel,
          totalXp: newTotalXp,
          triggerKind: 'PATH_REWARD',
          triggerId: reward.id,
          triggerTitle: reward.title,
        });
      }
    }

    return { reward: this.toRewardDto(reward), grants: createdGrants };
  }

  listRewards(filter?: { actorId?: string; zoneId?: string; pointId?: string; epochId?: string; limit?: number }): PathRewardDto[] {
    const actorKey = filter?.actorId?.trim().toLowerCase() ?? null;
    const limit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);
    const out: PathRewardDto[] = [];
    for (let i = this.world.pathRewards.length - 1; i >= 0 && out.length < limit; i--) {
      const r = this.world.pathRewards[i];
      if (actorKey && !r.recipientActorIds.some((id) => id.toLowerCase() === actorKey)) continue;
      if (filter?.zoneId && r.zoneId !== filter.zoneId) continue;
      if (filter?.pointId && r.pointId !== filter.pointId) continue;
      if (filter?.epochId && !r.epochIds.includes(filter.epochId)) continue;
      out.push(this.toRewardDto(r));
    }
    return out;
  }

  /**
   * Полная просматриваемая шкала опыта (XP Ledger) для героя:
   * каждое очко привязано к PathReward или AchievementGrant, навыкам (`bySkill`) и портфолио.
   */
  getHeroProgression(actorId: string, query?: { limit?: number }): HeroProgressionDto {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    const key = cleanActorId.toLowerCase();

    const rewards = this.world.rewardsOfActor(cleanActorId);
    const grants = this.world.grantsOfActor(cleanActorId);

    type RawEntry = Omit<XpLedgerEntryDto, 'cumulativeXp'> & { sortAt: number };
    const rawEntries: RawEntry[] = [];

    let fromPathPoints = 0;
    let fromAchievements = 0;
    const towerXp = new Map<TowerElement, number>();
    const epochAgg = new Map<string, { xp: number; rewardsCount: number; achievementsCount: number }>();
    const skillAgg = new Map<
      string,
      {
        totalXp: number;
        entriesCount: number;
        portfolioItemIds: Set<string>;
        deliverableRefs: Map<string, { kind: string; refId: string; title: string | null }>;
        lastUsedAt: number;
      }
    >();

    const touchSkill = (
      skillId: string,
      xp: number,
      at: number,
      portfolioIds: string[],
      deliverables: Array<{ kind: string; refId: string; title: string | null }>,
    ) => {
      let bucket = skillAgg.get(skillId);
      if (!bucket) {
        bucket = {
          totalXp: 0,
          entriesCount: 0,
          portfolioItemIds: new Set(),
          deliverableRefs: new Map(),
          lastUsedAt: at,
        };
        skillAgg.set(skillId, bucket);
      }
      bucket.totalXp += xp;
      bucket.entriesCount += 1;
      bucket.lastUsedAt = Math.max(bucket.lastUsedAt, at);
      for (const pid of portfolioIds) bucket.portfolioItemIds.add(pid);
      for (const d of deliverables) bucket.deliverableRefs.set(`${d.kind}:${d.refId}`, d);
    };

    for (const r of rewards) {
      const matchedId = r.recipientActorIds.find((id) => id.toLowerCase() === key) ?? cleanActorId;
      const xpDelta = r.perActorPP[matchedId] ?? r.ppBreakdown.totalPP;
      fromPathPoints += xpDelta;

      const tower = normalizeTowerElement(r.towerElement);
      if (tower) towerXp.set(tower, (towerXp.get(tower) ?? 0) + xpDelta);

      for (const epId of r.epochIds) {
        const cur = epochAgg.get(epId) ?? { xp: 0, rewardsCount: 0, achievementsCount: 0 };
        cur.xp += xpDelta;
        cur.rewardsCount += 1;
        epochAgg.set(epId, cur);
      }

      for (const sId of r.skillIds) {
        const relatedDeliverables = r.ppBreakdown.baseFromContent
          .filter((d) => d.skillIds.length === 0 || d.skillIds.includes(sId))
          .map((d) => ({ kind: d.kind, refId: d.refId, title: d.title }));
        touchSkill(sId, xpDelta, r.issuedAt, r.portfolioItemIds, relatedDeliverables);
      }

      rawEntries.push({
        id: `xp-${r.id}`,
        kind: 'PATH_REWARD',
        sourceRef: r.sourceRef,
        title: r.title,
        summary: r.summary,
        xpDelta,
        towerElement: tower,
        zoneId: r.zoneId,
        pointId: r.pointId,
        taskId: r.taskId,
        rewardId: r.id,
        achievementGrantId: r.achievementGrantIds[0] ?? null,
        skillIds: [...r.skillIds],
        deliverables: r.ppBreakdown.baseFromContent.map((d) => ({ ...d, skillIds: [...d.skillIds] })),
        portfolioItemIds: [...r.portfolioItemIds],
        coActorIds: r.recipientActorIds.filter((id) => id.toLowerCase() !== key),
        craftBonusPct: r.ppBreakdown.craftBonusPct,
        craftBonusReason: r.ppBreakdown.craftBonusReason,
        epochIds: [...r.epochIds],
        at: new Date(r.issuedAt).toISOString(),
        sortAt: r.issuedAt,
      });
    }

    for (const g of grants) {
      const xpDelta = g.points;
      fromAchievements += xpDelta;

      const tower = normalizeTowerElement(g.towerElement);
      if (tower) towerXp.set(tower, (towerXp.get(tower) ?? 0) + xpDelta);

      for (const epId of g.epochIds) {
        const cur = epochAgg.get(epId) ?? { xp: 0, rewardsCount: 0, achievementsCount: 0 };
        cur.xp += xpDelta;
        cur.achievementsCount += 1;
        epochAgg.set(epId, cur);
      }

      for (const sId of g.skillIds) {
        touchSkill(sId, xpDelta, g.issuedAt, [], []);
      }

      rawEntries.push({
        id: `xp-${g.id}`,
        kind: 'ACHIEVEMENT',
        sourceRef: g.sourceRef,
        title: `${g.icon} ${g.title}`,
        summary: g.reason || g.description,
        xpDelta,
        towerElement: tower,
        zoneId: g.zoneId,
        pointId: g.pointId,
        taskId: null,
        rewardId: g.rewardId,
        achievementGrantId: g.id,
        skillIds: [...g.skillIds],
        deliverables: [],
        portfolioItemIds: [],
        coActorIds: g.recipientActorIds.filter((id) => id.toLowerCase() !== key),
        craftBonusPct: 0,
        craftBonusReason: null,
        epochIds: [...g.epochIds],
        at: new Date(g.issuedAt).toISOString(),
        sortAt: g.issuedAt,
      });
    }

    // Sort chronologically ascending to compute exact cumulative XP, then reverse for newest-first display
    rawEntries.sort((a, b) => a.sortAt - b.sortAt || a.id.localeCompare(b.id));
    let running = 0;
    const chronologicalLedger: XpLedgerEntryDto[] = rawEntries.map(({ sortAt: _s, ...entry }) => {
      running += entry.xpDelta;
      return { ...entry, cumulativeXp: running };
    });

    const limit = Math.min(Math.max(query?.limit ?? 100, 1), 500);
    const xpLedger = chronologicalLedger.reverse().slice(0, limit);

    const overall = computeLevelFromXp(fromPathPoints + fromAchievements);

    const byTower: Partial<Record<TowerElement, HeroLevelState>> = {};
    for (const [tower, xp] of towerXp.entries()) {
      byTower[tower] = computeLevelFromXp(xp);
    }

    const bySkill: HeroSkillXpSummaryDto[] = [...skillAgg.entries()]
      .map(([skillId, s]) => ({
        skillId,
        totalXp: s.totalXp,
        entriesCount: s.entriesCount,
        portfolioItemIds: [...s.portfolioItemIds],
        deliverableRefs: [...s.deliverableRefs.values()],
        lastUsedAt: new Date(s.lastUsedAt).toISOString(),
      }))
      .sort((a, b) => b.totalXp - a.totalXp);

    const byEpoch = [...epochAgg.entries()]
      .map(([epochId, e]) => ({ epochId, ...e }))
      .sort((a, b) => b.xp - a.xp);

    return {
      actorId: cleanActorId,
      overall,
      xpBreakdown: {
        fromPathPoints,
        fromAchievements,
      },
      byTower,
      bySkill,
      byEpoch,
      suggestedGuildRank: suggestGuildRankFromLevel(overall.level),
      xpLedger,
    };
  }

  /**
   * Сводный 1-запросный срез Героического пути для отображения в `lemon-heroes` и `lemon-space`.
   */
  getHeroPath(actorId: string, query?: { epochId?: string }): HeroicPathResponseDto {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    const key = cleanActorId.toLowerCase();

    const activeZones = this.listHeroZones(cleanActorId);
    const rewards = this.listRewards({ actorId: cleanActorId, epochId: query?.epochId, limit: 200 });
    const achievements = this.achievements.listGrants({
      actorId: cleanActorId,
      epochId: query?.epochId,
      limit: 200,
    });
    const progression = this.getHeroProgression(cleanActorId, { limit: 50 });

    const points: HeroicPathPointDto[] = [];
    for (const wp of this.world.waypoints.values()) {
      const isCurator = wp.curatorActorId?.trim().toLowerCase() === key;
      const isParticipant = (wp.participantActorIds ?? []).some((id) => id.trim().toLowerCase() === key);
      const isReviewer = wp.approvals.some((a) => a.actorId.trim().toLowerCase() === key);
      const pointRewards = rewards.filter((r) => r.pointId === wp.id);
      const pointGrants = achievements.filter((g) => g.pointId === wp.id);

      if (!isCurator && !isParticipant && !isReviewer && pointRewards.length === 0 && pointGrants.length === 0) {
        continue;
      }

      const heroRole: HeroContributionRole = isCurator
        ? 'CURATOR'
        : isParticipant || pointRewards.length > 0
          ? 'PARTICIPANT'
          : 'REVIEWER';

      let heroWorkPoints = 0;
      let totalWorkPoints = 0;
      const coActors = new Set<string>(wp.participantActorIds ?? []);
      if (wp.curatorActorId) coActors.add(wp.curatorActorId);

      for (const r of this.world.pathRewards) {
        if (r.pointId !== wp.id) continue;
        for (const [id, pp] of Object.entries(r.perActorPP)) {
          totalWorkPoints += pp;
          if (id.toLowerCase() === key) heroWorkPoints += pp;
          else coActors.add(id);
        }
      }
      coActors.delete(cleanActorId);

      const epochIds = Array.from(
        new Set([
          ...pointRewards.flatMap((r) => r.epochIds),
          ...pointGrants.flatMap((g) => g.epochIds),
        ]),
      );

      if (query?.epochId && epochIds.length > 0 && !epochIds.includes(query.epochId)) {
        continue;
      }

      const skillIds = Array.from(
        new Set([
          ...(wp.skillIds ?? []),
          ...pointRewards.flatMap((r) => r.skillIds),
          ...pointGrants.flatMap((g) => g.skillIds),
        ]),
      );

      points.push({
        id: wp.id,
        title: wp.title,
        subtitle: wp.subtitle,
        emoji: wp.emoji,
        stage: wp.stage,
        x: wp.x,
        y: wp.y,
        zoneId: wp.zoneId ?? wp.originStationId,
        parentId: wp.parentId,
        promotedStationId: wp.promotedStationId,
        heroRole,
        heroWorkPoints,
        totalWorkPoints,
        coActorIds: [...coActors],
        taskIds: Array.from(new Set([...wp.attachedTaskIds, ...pointRewards.map((r) => r.taskId).filter(Boolean) as string[]])),
        skillIds,
        rewardIds: pointRewards.map((r) => r.id),
        achievementGrantIds: pointGrants.map((g) => g.id),
        epochIds,
        updatedAt: new Date(wp.updatedAt).toISOString(),
      });
    }

    const epochSet = new Set<string>([
      ...rewards.flatMap((r) => r.epochIds),
      ...achievements.flatMap((g) => g.epochIds),
    ]);

    return {
      actorId: cleanActorId,
      generatedAt: new Date(this.kernel.clock.now()).toISOString(),
      activeZones,
      points,
      rewards,
      achievements,
      progression: progression.overall,
      summary: {
        activeZonesCount: activeZones.length,
        totalWorkPoints: progression.xpBreakdown.fromPathPoints,
        completedPointsCount: points.filter((p) => p.stage === 'done').length,
        rewardsCount: rewards.length,
        achievementsCount: achievements.length,
        skillsUsedCount: progression.bySkill.length,
        epochIds: [...epochSet],
      },
    };
  }

  toRewardDto(r: PathRewardRecord): PathRewardDto {
    return {
      id: r.id,
      sourceRef: r.sourceRef,
      title: r.title,
      summary: r.summary,
      pointId: r.pointId,
      zoneId: r.zoneId,
      taskId: r.taskId,
      towerElement: normalizeTowerElement(r.towerElement),
      recipientActorIds: [...r.recipientActorIds],
      recipientRoles: { ...r.recipientRoles },
      ppBreakdown: structuredClone(r.ppBreakdown),
      perActorPP: { ...r.perActorPP },
      skillIds: [...r.skillIds],
      portfolioItemIds: [...r.portfolioItemIds],
      economyTxRefs: r.economyTxRefs.map((tx) => ({ ...tx })),
      achievementGrantIds: [...r.achievementGrantIds],
      epochIds: [...r.epochIds],
      issuedBy: r.issuedBy,
      issuedAt: new Date(r.issuedAt).toISOString(),
    };
  }
}
