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
  SpaceHeroPresenceSummaryDto,
  SpaceMapStationSummaryDto,
  SpaceMapWaypointSummaryDto,
  SpacePresenceMapResponseDto,
  SpaceZoneOccupancyDto,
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
    const resolvedTower = normalizeTowerElement(input.towerElement ?? station?.towerElement ?? null);
    let zoneX: number;
    let zoneY: number;
    if (Number.isFinite(input.x) && Number.isFinite(input.y) && (Number(input.x) !== 0 || Number(input.y) !== 0)) {
      zoneX = Math.round(Number(input.x));
      zoneY = Math.round(Number(input.y));
    } else if (station) {
      zoneX = station.x;
      zoneY = station.y;
    } else {
      // HPB-29: place custom zones around their tower station with deterministic radial offset so multiple zones never stack at (0, 0)
      const anchor = this.resolveStationForTower(resolvedTower);
      let hash = 0;
      for (let i = 0; i < zoneId.length; i++) hash = (hash * 31 + zoneId.charCodeAt(i)) | 0;
      const angle = (Math.abs(hash) % 360) * (Math.PI / 180);
      const radius = 68 + (Math.abs(hash >> 4) % 42);
      zoneX = Math.round((anchor?.x ?? 0) + Math.cos(angle) * radius);
      zoneY = Math.round((anchor?.y ?? 0) + Math.sin(angle) * radius);
    }

    const now = this.kernel.clock.now();
    const today = new Date(now).toISOString().slice(0, 10);

    const isTest = Boolean(input.isTest || input.testSessionId?.trim());
    const testSessionId = isTest ? input.testSessionId?.trim() || 'default-test-session' : null;

    const record: HeroZonePresenceRecord = {
      actorId: cleanActorId,
      zoneId,
      zoneKind:
        input.zoneKind ??
        (station ? (station.kind === 'project' ? 'PROJECT' : 'TOWER') : 'PROJECT'),
      title: (input.title ?? station?.title ?? zoneId).trim(),
      emoji: (input.emoji ?? station?.emoji ?? '🛰️').trim() || '🛰️',
      towerElement: resolvedTower,
      role: input.role?.trim() || null,
      currentWorkSummary: input.currentWorkSummary?.trim() || null,
      activeTaskIds: Array.from(new Set((input.activeTaskIds ?? []).map((t) => String(t).trim()).filter(Boolean))),
      skillIds: Array.from(new Set((input.skillIds ?? []).map((s) => String(s).trim()).filter(Boolean))),
      targetPoints: Number.isFinite(input.targetPoints) ? Number(input.targetPoints) : null,
      x: zoneX,
      y: zoneY,
      since: now,
      lastActiveAt: now,
      activeDays: [today],
      isTest,
      testSessionId,
    };

    this.kernel.commit('HERO_ZONE_UPSERTED', { actorId: cleanActorId, zone: record });
    return this.listHeroZones(cleanActorId, { includeTest: isTest });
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

  listHeroZones(actorId: string, query?: { includeTest?: boolean }): HeroZonePresenceDto[] {
    const cleanActorId = actorId.trim();
    const key = cleanActorId.toLowerCase();
    const includeTest = Boolean(query?.includeTest);
    const rewards = this.world.rewardsOfActor(cleanActorId, includeTest);

    // Combine explicit multi-zone presence with any StationNode resident entries
    const byZoneId = new Map<string, HeroZonePresenceRecord>();
    for (const z of this.world.zonesOfActor(cleanActorId, includeTest)) {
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

    const allZones = [...byZoneId.values()].sort((a, b) => b.lastActiveAt - a.lastActiveAt);

    return allZones.map((z) => {
      const zTower = normalizeTowerElement(z.towerElement);
      const zoneTokens = z.zoneId
        .toLowerCase()
        .replace(/^zone-|^station-/, '')
        .split(/[-_\s]+/)
        .filter((tok) => tok.length >= 3);
      let workPoints = 0;
      for (const r of rewards) {
        const matchedActor = r.recipientActorIds.find((id) => id.toLowerCase() === key);
        if (!matchedActor) continue;
        const pts = r.perActorPP[matchedActor] ?? r.ppBreakdown.totalPP;
        if (r.zoneId === z.zoneId) {
          workPoints += pts;
        } else if (!r.zoneId && zTower && normalizeTowerElement(r.towerElement) === zTower) {
          // Attribute legacy rewards without zoneId: prefer matching title/summary keyword, else single zone of tower
          const sameTowerZones = allZones.filter((oz) => normalizeTowerElement(oz.towerElement) === zTower);
          const textHay = `${r.title} ${r.summary ?? ''}`.toLowerCase();
          if (sameTowerZones.length === 1 || (zoneTokens.length > 0 && zoneTokens.some((tok) => textHay.includes(tok)))) {
            workPoints += pts;
          }
        }
      }
      return {
        zoneId: z.zoneId,
        zoneKind: z.zoneKind,
        title: z.title,
        emoji: z.emoji,
        towerElement: zTower,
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
   * Опциональная строгая верификация `economyTxRefs` в Lemon Economy перед начислением PathReward (HPB-9).
   */
  async verifyEconomyTxRefs(
    txRefs: Array<{ actorId: string; txId: string; currency?: string; amount?: number }>,
  ): Promise<void> {
    if (!txRefs || txRefs.length === 0) {
      throw new DomainError('VALIDATION', 'verifyEconomyTx=true требует непустой economyTxRefs');
    }
    const baseUrl = (process.env.LEMON_ECONOMY_API_URL || 'http://127.0.0.1:3020/api').replace(/\/+$/, '');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3000);
    let txs: Array<{ id: string; currency?: string; amount?: number }> = [];
    try {
      const res = await fetch(`${baseUrl}/economy/transactions?limit=250`, { signal: ctrl.signal });
      if (!res.ok) {
        throw new DomainError('VALIDATION', `Не удалось проверить economyTxRefs: HTTP ${res.status}`);
      }
      const raw = (await res.json()) as any;
      txs = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : [];
    } catch (err) {
      if (err instanceof DomainError) throw err;
      throw new DomainError(
        'VALIDATION',
        `Lemon Economy недоступен для проверки economyTxRefs: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      clearTimeout(timer);
    }

    const byId = new Map(txs.map((t) => [String(t.id), t]));
    for (const ref of txRefs) {
      const id = String(ref.txId ?? '').trim();
      if (!id || !byId.has(id)) {
        throw new DomainError('VALIDATION', `Транзакция Economy '${id}' не найдена в реестре выплат`);
      }
    }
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

    for (const actorId of recipients) {
      const role: HeroContributionRole =
        input.recipientRoles?.[actorId] && input.recipientRoles[actorId] in HERO_ROLE_XP_MULTIPLIER
          ? input.recipientRoles[actorId]
          : 'PERFORMER';
      recipientRoles[actorId] = role;
      const roleMult = HERO_ROLE_XP_MULTIPLIER[role];
      perActorPP[actorId] = Math.max(0, Math.round(baseBreakdown.totalPP * roleMult));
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
      isTest: Boolean(input.isTest || input.testSessionId?.trim()),
      testSessionId:
        input.isTest || input.testSessionId?.trim()
          ? input.testSessionId?.trim() || 'default-test-session'
          : null,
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
        isTest: reward.isTest,
        testSessionId: reward.testSessionId,
      });
      createdGrants.push(grant);
      if (!reward.achievementGrantIds.includes(grant.id)) {
        reward.achievementGrantIds.push(grant.id);
      }
    }

    // Snapshot levels AFTER any inline achievement grant (which already emitted HERO_LEVELED_UP if crossed)
    // so PATH_REWARD_ISSUED never emits duplicate or overlapping level-up events (HPB-6).
    const prevLevels = new Map<string, number>();
    for (const actorId of recipients) {
      prevLevels.set(actorId, computeLevelFromXp(this.world.totalXpOfActor(actorId, Boolean(reward.isTest))).level);
    }

    this.kernel.commit('PATH_REWARD_ISSUED', { reward });

    for (const actorId of recipients) {
      const prevLevel = prevLevels.get(actorId) ?? 1;
      const newTotalXp = this.world.totalXpOfActor(actorId, Boolean(reward.isTest));
      const newLevel = computeLevelFromXp(newTotalXp).level;
      if (newLevel > prevLevel && !reward.isTest) {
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

  retireHero(actorId: string, reason?: string | null) {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    this.kernel.commit('HERO_RETIRED', { actorId: cleanActorId, reason: reason?.trim() || null });
    return {
      actorId: cleanActorId,
      status: 'ARCHIVED' as const,
      progression: computeLevelFromXp(this.world.totalXpOfActor(cleanActorId)),
      activeZonesCount: this.listHeroZones(cleanActorId).length,
    };
  }

  restoreHero(actorId: string) {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    this.kernel.commit('HERO_RESTORED', { actorId: cleanActorId });
    return {
      actorId: cleanActorId,
      status: 'ACTIVE' as const,
      progression: computeLevelFromXp(this.world.totalXpOfActor(cleanActorId)),
    };
  }

  purgeHero(actorId: string, reason?: string | null) {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    this.kernel.commit('HERO_PURGED', { actorId: cleanActorId, reason: reason?.trim() || null });
    return {
      actorId: cleanActorId,
      status: 'PURGED' as const,
      progression: computeLevelFromXp(this.world.totalXpOfActor(cleanActorId)),
      activeZonesCount: this.listHeroZones(cleanActorId).length,
    };
  }

  /**
   * Автоматическая проекция входящих NATS-событий:
   * - `lemon-economy` (`economy.transaction_posted`) → идемпотентный `PathReward` (HPB-1)
   * - `lemon-heroes` (`hero.archived` / `hero.restored` / `hero.deleted`) → `HERO_RETIRED` / `HERO_RESTORED` / `HERO_PURGED` (HPB-14)
   */
  handleExternalBusEvent(envelope: {
    sourceApp?: string;
    projectSlug?: string;
    domain?: string;
    event?: string;
    payload?: Record<string, unknown>;
  }): PathRewardDto[] {
    const sourceApp = String(envelope.sourceApp ?? '').trim().toLowerCase();
    const projectSlug = String(envelope.projectSlug ?? '').trim().toLowerCase();
    const domain = String(envelope.domain ?? '').trim().toLowerCase();
    const event = String(envelope.event ?? '').trim().toLowerCase();

    if ((sourceApp === 'lemon-heroes' || projectSlug === 'lemon-heroes') && domain === 'hero') {
      const payload = (envelope.payload ?? {}) as Record<string, any>;
      const actorId = String(payload.heroId ?? payload.actorId ?? '').trim();
      const reason = typeof payload.reason === 'string' ? payload.reason : null;
      if (actorId) {
        if (event === 'archived') {
          this.retireHero(actorId, reason);
        } else if (event === 'restored') {
          this.restoreHero(actorId);
        } else if (event === 'deleted') {
          if (String(payload.mode ?? '').toUpperCase() === 'PURGE') {
            this.purgeHero(actorId, reason);
          } else {
            this.retireHero(actorId, reason);
          }
        }
      }
      return [];
    }

    // HPB-21: auto-bind hero to Space map zone (HeroZonePresence + activeTaskIds) on lemon-tasks events
    if (
      (sourceApp === 'lemon-tasks' || projectSlug === 'lemon-tasks') &&
      (domain === 'task' || domain === 'tasks')
    ) {
      this.handleTaskBusEvent(event, (envelope.payload ?? {}) as Record<string, any>);
      return [];
    }

    if (
      (sourceApp === 'lemon-economy' || projectSlug === 'lemon-economy') &&
      domain === 'economy' &&
      event === 'test_session_rolled_back'
    ) {
      const payload = (envelope.payload ?? {}) as Record<string, any>;
      const sid = String(payload.sessionId ?? '').trim();
      if (sid) {
        this.kernel.commit('GODMODE_SESSION_REVERTED', {
          sessionId: sid,
          reason: typeof payload.reason === 'string' ? payload.reason : 'Synced rollback from Lemon Economy',
          revertedBy: 'lemon-economy-nats',
        });
      }
      return [];
    }

    if (
      (sourceApp !== 'lemon-economy' && projectSlug !== 'lemon-economy') ||
      domain !== 'economy' ||
      event !== 'transaction_posted'
    ) {
      return [];
    }

    const payload = (envelope.payload ?? {}) as Record<string, any>;
    const tx = (payload.tx && typeof payload.tx === 'object' ? payload.tx : payload) as Record<string, any>;
    const txId = String(tx.id ?? '').trim();
    const kind = String(tx.kind ?? '').trim().toUpperCase();
    const currency = String(tx.currency ?? '').trim().toUpperCase();
    const txMode = String(tx.txMode ?? 'LIVE').trim().toUpperCase();
    const isTest = txMode === 'TEST' || kind === 'TEST_GRANT' || Boolean(tx.testSessionId);
    const testSessionId = isTest ? String(tx.testSessionId ?? 'default-test-session').trim() : null;

    if (!txId || !['REWARD', 'SPLIT', 'MINT', 'TEST_GRANT'].includes(kind) || currency !== 'AP') {
      return [];
    }

    const extractActorId = (accountId?: unknown, ownerId?: unknown): string | null => {
      const cleanOwner = String(ownerId ?? '').trim();
      if (cleanOwner.startsWith('actor-')) return cleanOwner;
      const cleanAcc = String(accountId ?? '').trim();
      if (cleanAcc.startsWith('acc:char:')) {
        const stripped = cleanAcc.slice('acc:char:'.length).trim();
        return stripped || null;
      }
      return null;
    };

    const normalizeRole = (rawRole?: unknown): HeroContributionRole => {
      const upper = String(rawRole ?? '').trim().toUpperCase();
      if (upper in HERO_ROLE_XP_MULTIPLIER) {
        return upper as HeroContributionRole;
      }
      return 'PERFORMER';
    };

    const credits: Array<{ actorId: string; amount: number; role: HeroContributionRole }> = [];
    if (Array.isArray(tx.entries) && tx.entries.length > 0) {
      for (const entry of tx.entries) {
        const delta = Number(entry?.delta ?? 0);
        if (!Number.isFinite(delta) || delta <= 0) continue;
        const actorId = extractActorId(entry?.accountId, entry?.ownerId);
        if (!actorId) continue;
        credits.push({ actorId, amount: delta, role: normalizeRole(entry?.role) });
      }
    } else if (tx.toAccountId && Number(tx.amount) > 0) {
      const actorId = extractActorId(tx.toAccountId, tx.ownerId);
      if (actorId) {
        credits.push({ actorId, amount: Number(tx.amount), role: 'PERFORMER' });
      }
    }

    if (credits.length === 0) return [];

    const taskId = typeof tx.taskId === 'string' && tx.taskId.trim() ? tx.taskId.trim() : null;
    const towerElement = normalizeTowerElement(tx.towerElement ?? null);
    const baseTitle =
      (typeof tx.reason === 'string' && tx.reason.trim()) ||
      (typeof tx.description === 'string' && tx.description.trim()) ||
      (taskId ? `Награда за задачу ${taskId}` : `Выплата ${kind} (${txId})`);
    const issuedBy = (typeof tx.issuer === 'string' && tx.issuer.trim()) || 'lemon-economy';

    const issued: PathRewardDto[] = [];
    for (const credit of credits) {
      const resolvedZone = this.resolveZoneForActorAndTower(credit.actorId, towerElement);
      const pointId = this.ensureRewardWaypoint({
        actorId: credit.actorId,
        txId,
        taskId,
        title: baseTitle,
        towerElement,
        zoneId: resolvedZone.zoneId,
        originStationId: resolvedZone.stationId,
        baseX: resolvedZone.x,
        baseY: resolvedZone.y,
        isTest,
        testSessionId,
      });

      const { reward } = this.issuePathReward({
        sourceRef: `eco:tx:${txId}:${credit.actorId}`,
        title: baseTitle,
        summary: `${baseTitle} · Авто-начисление из Lemon Economy (${credit.amount} AP, tx ${txId})`,
        taskId,
        zoneId: resolvedZone.zoneId ?? undefined,
        pointId,
        towerElement: towerElement ?? undefined,
        recipientActorIds: [credit.actorId],
        recipientRoles: { [credit.actorId]: credit.role },
        apReward: credit.amount,
        economyTxRefs: [
          {
            actorId: credit.actorId,
            txId,
            currency: 'AP',
            amount: credit.amount,
          },
        ],
        issuedBy,
        isTest,
        testSessionId,
      });
      issued.push(reward);
    }

    return issued;
  }

  private resolveStationForTower(towerElement: string | null) {
    const clean = (towerElement ?? '').trim().toUpperCase();
    if (clean) {
      const exactId = `station-${clean.toLowerCase()}`;
      const direct = this.world.stationNodes.get(exactId);
      if (direct) return direct;
      for (const st of this.world.stationNodes.values()) {
        if ((st.towerElement ?? '').toUpperCase() === clean) return st;
      }
    }
    return (
      this.world.stationNodes.get('station-genesis') ??
      this.world.stationNodes.values().next().value ??
      null
    );
  }

  private resolveZoneForActorAndTower(
    actorId: string,
    towerElement: string | null,
  ): { zoneId: string | null; stationId: string | null; x: number; y: number } {
    const cleanTower = (towerElement ?? '').trim().toUpperCase();
    const actorZones = this.world.zonesOfActor(actorId);
    if (cleanTower) {
      const matchingZone = actorZones.find(
        (z) => (z.towerElement ?? '').trim().toUpperCase() === cleanTower,
      );
      if (matchingZone) {
        const st = this.resolveStationForTower(cleanTower);
        return {
          zoneId: matchingZone.zoneId,
          stationId: st?.id ?? null,
          x: matchingZone.x,
          y: matchingZone.y,
        };
      }
    }
    const station = this.resolveStationForTower(cleanTower || null);
    if (station) {
      return { zoneId: station.id, stationId: station.id, x: station.x, y: station.y };
    }
    if (actorZones.length > 0) {
      return {
        zoneId: actorZones[0].zoneId,
        stationId: null,
        x: actorZones[0].x,
        y: actorZones[0].y,
      };
    }
    return { zoneId: null, stationId: null, x: 0, y: 0 };
  }

  private ensureRewardWaypoint(input: {
    actorId: string;
    txId: string;
    taskId: string | null;
    title: string;
    towerElement: string | null;
    zoneId: string | null;
    originStationId: string | null;
    baseX: number;
    baseY: number;
    isTest?: boolean;
    testSessionId?: string | null;
  }): string {
    const rawKey = input.taskId || input.txId;
    const safeSlug = rawKey
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40);
    const wpId = `wp-path-${safeSlug || input.txId.slice(0, 12)}`;
    const existing = this.world.waypoints.get(wpId);
    if (existing) {
      const alreadyParticipant = (existing.participantActorIds ?? []).some(
        (id) => id.toLowerCase() === input.actorId.toLowerCase(),
      );
      if (!alreadyParticipant) {
        this.kernel.commit('WAYPOINT_PARTICIPANT_SET', {
          waypointId: wpId,
          actorId: input.actorId,
          action: 'JOIN',
        });
      }
      return wpId;
    }

    // Deterministic ring offset around the station so waypoints never overlap identically
    let hash = 0;
    for (let i = 0; i < wpId.length; i++) hash = (hash * 31 + wpId.charCodeAt(i)) | 0;
    const angle = (Math.abs(hash) % 360) * (Math.PI / 180);
    const radius = 58 + (Math.abs(hash >> 4) % 44);
    const x = Math.round(input.baseX + Math.cos(angle) * radius);
    const y = Math.round(input.baseY + Math.sin(angle) * radius);

    const towerEmoji: Record<string, string> = {
      FIRE: '🔥',
      WATER: '🌊',
      AIR: '🌪️',
      EARTH: '🌿',
      GENESIS: '✨',
    };
    const now = Date.now();
    this.kernel.commit('WAYPOINT_CREATED', {
      waypoint: {
        id: wpId,
        title: input.title.slice(0, 120),
        subtitle: input.taskId ? `Задача ${input.taskId}` : `Награда ${input.txId}`,
        emoji: towerEmoji[(input.towerElement ?? '').toUpperCase()] ?? '⭐',
        x,
        y,
        stage: 'done',
        parentId: null,
        originStationId: input.originStationId,
        zoneId: input.zoneId,
        rationale: `Автоматическая путевая точка из Героического Пути (${input.txId})`,
        curatorActorId: input.actorId,
        curatorName: input.actorId,
        participantActorIds: [input.actorId],
        skillIds: [],
        approvals: [],
        tasksBoardId: null,
        attachedTaskIds: input.taskId ? [input.taskId] : [],
        lemonBoardsSlug: null,
        localNotes: [],
        promotedStationId: null,
        archivedInHallOfFame: false,
        isTest: Boolean(input.isTest),
        testSessionId: input.testSessionId ?? null,
        createdAt: now,
        updatedAt: now,
      },
    });
    return wpId;
  }

  private handleTaskBusEvent(_event: string, payload: Record<string, any>): void {
    const task = (payload.task && typeof payload.task === 'object' ? payload.task : payload) as Record<string, any>;
    const taskKey = String(task.key ?? task.taskKey ?? '').trim();
    const taskId = String(task.id ?? task.taskId ?? taskKey).trim();
    const refId = taskKey || taskId;
    if (!refId) return;

    const status = String(task.status ?? '').trim().toUpperCase();
    const title = String(task.title ?? refId).trim();
    const towerElement = normalizeTowerElement(task.towerElement ?? null);
    const performers: string[] = [];
    if (Array.isArray(task.performers)) {
      for (const p of task.performers) {
        const aid = String(p?.actorId ?? '').trim();
        if (aid && aid.startsWith('actor-')) performers.push(aid);
      }
    }
    if (typeof payload.actorId === 'string' && payload.actorId.startsWith('actor-')) {
      if (!performers.includes(payload.actorId)) performers.push(payload.actorId);
    }
    if (performers.length === 0) return;

    const isActiveWork = ['IN_PROGRESS', 'REVIEW', 'IN_REVIEW'].includes(status);
    const isFinished = ['DONE', 'CANCELLED', 'ARCHIVED'].includes(status);

    for (const actorId of performers) {
      if (this.world.isActorRetired(actorId)) continue;
      if (isActiveWork) {
        const resolved = this.resolveZoneForActorAndTower(actorId, towerElement);
        const zoneId = resolved.zoneId || 'station-genesis';
        const existingZone = this.world.zonesOfActor(actorId).find((z) => z.zoneId === zoneId);
        const mergedTasks = Array.from(
          new Set([...(existingZone?.activeTaskIds ?? []), refId]),
        );
        this.upsertHeroZone(actorId, {
          zoneId,
          title: existingZone?.title,
          emoji: existingZone?.emoji,
          towerElement: towerElement ?? existingZone?.towerElement ?? undefined,
          role: existingZone?.role ?? 'Исполнитель задачи',
          currentWorkSummary: `${refId}: ${title}`.slice(0, 180),
          activeTaskIds: mergedTasks,
          skillIds: existingZone?.skillIds ?? [],
          x: existingZone?.x ?? resolved.x,
          y: existingZone?.y ?? resolved.y,
        });
      } else if (isFinished) {
        for (const z of this.world.zonesOfActor(actorId)) {
          const filtered = z.activeTaskIds.filter((t) => t !== refId && t !== taskId && t !== taskKey);
          if (filtered.length !== z.activeTaskIds.length) {
            this.upsertHeroZone(actorId, {
              zoneId: z.zoneId,
              title: z.title,
              emoji: z.emoji,
              towerElement: z.towerElement ?? undefined,
              role: z.role ?? undefined,
              currentWorkSummary: filtered.length > 0 ? z.currentWorkSummary ?? undefined : undefined,
              activeTaskIds: filtered,
              skillIds: z.skillIds,
              x: z.x,
              y: z.y,
            });
          }
        }
      }
    }
  }

  listRewards(filter?: {
    actorId?: string;
    zoneId?: string;
    pointId?: string;
    epochId?: string;
    includeTest?: boolean;
    limit?: number;
  }): PathRewardDto[] {
    const actorKey = filter?.actorId?.trim().toLowerCase() ?? null;
    const includeTest = Boolean(filter?.includeTest);
    const limit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);
    const out: PathRewardDto[] = [];
    for (let i = this.world.pathRewards.length - 1; i >= 0 && out.length < limit; i--) {
      const r = this.world.pathRewards[i];
      if (!this.world.isRecordVisible(r, includeTest)) continue;
      if (actorKey && !r.recipientActorIds.some((id) => id.toLowerCase() === actorKey)) continue;
      if (filter?.zoneId && r.zoneId !== filter.zoneId) continue;
      if (filter?.pointId && r.pointId !== filter.pointId) continue;
      if (filter?.epochId && !r.epochIds.includes(filter.epochId)) continue;
      out.push(this.toRewardDto(r));
    }
    return out;
  }

  /**
   * Batch snapshot of current HeroLevelState for every actor with progression in Lemon Space (HPB-5).
   */
  listHeroLevels(query?: { includeTest?: boolean }): Record<string, HeroLevelState> {
    const includeTest = Boolean(query?.includeTest);
    const actorIds = new Set<string>();
    for (const r of this.world.pathRewards) {
      if (!this.world.isRecordVisible(r, includeTest)) continue;
      for (const id of r.recipientActorIds) actorIds.add(id);
    }
    for (const g of this.world.achievementGrants) {
      if (this.world.revokedAchievementGrantIds.has(g.id)) continue;
      if (!this.world.isRecordVisible(g, includeTest)) continue;
      for (const id of g.recipientActorIds) actorIds.add(id);
    }
    for (const adj of this.world.godModeXpAdjustments) {
      if (!this.world.isRecordVisible(adj, includeTest)) continue;
      actorIds.add(adj.actorId);
    }
    for (const zoneMap of this.world.heroZones.values()) {
      for (const z of zoneMap.values()) {
        if (!this.world.isRecordVisible(z, includeTest)) continue;
        actorIds.add(z.actorId);
      }
    }

    const levels: Record<string, HeroLevelState> = {};
    for (const actorId of actorIds) {
      if (this.world.isActorPurged(actorId)) continue;
      levels[actorId] = computeLevelFromXp(this.world.totalXpOfActor(actorId, includeTest));
    }
    return levels;
  }

  /**
   * Полная просматриваемая шкала опыта (XP Ledger) для героя:
   * каждое очко привязано к PathReward, AchievementGrant или GodMode XP adjustment, навыкам (`bySkill`) и портфолио.
   */
  getHeroProgression(actorId: string, query?: { limit?: number; includeTest?: boolean }): HeroProgressionDto {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    const key = cleanActorId.toLowerCase();
    const includeTest = Boolean(query?.includeTest);

    const rewards = this.world.rewardsOfActor(cleanActorId, includeTest);
    const grants = this.world.grantsOfActor(cleanActorId, includeTest);
    const xpAdjustments = this.world.xpAdjustmentsOfActor(cleanActorId, includeTest);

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

    for (const adj of xpAdjustments) {
      fromPathPoints += adj.xpDelta;
      const tower = normalizeTowerElement(adj.towerElement);
      if (tower) towerXp.set(tower, (towerXp.get(tower) ?? 0) + adj.xpDelta);
      for (const sId of adj.skillIds) {
        touchSkill(sId, adj.xpDelta, adj.createdAt, [], []);
      }
      rawEntries.push({
        id: `xp-${adj.id}`,
        kind: 'PATH_REWARD',
        sourceRef: adj.testSessionId ? `godmode:session:${adj.testSessionId}` : `godmode:xp:${adj.id}`,
        title: `${adj.isTest ? '🧪 ' : '⚡ '}GodMode XP (${adj.xpDelta >= 0 ? '+' : ''}${adj.xpDelta})`,
        summary: adj.reason,
        xpDelta: adj.xpDelta,
        towerElement: tower,
        zoneId: null,
        pointId: null,
        taskId: null,
        rewardId: null,
        achievementGrantId: null,
        skillIds: [...adj.skillIds],
        deliverables: [],
        portfolioItemIds: [],
        coActorIds: [],
        craftBonusPct: 0,
        craftBonusReason: null,
        epochIds: [],
        at: new Date(adj.createdAt).toISOString(),
        sortAt: adj.createdAt,
      });
    }

    // Sort chronologically ascending to compute exact cumulative XP, then reverse for newest-first display
    rawEntries.sort((a, b) => a.sortAt - b.sortAt || a.id.localeCompare(b.id));
    let running = 0;
    const chronologicalLedger: XpLedgerEntryDto[] = rawEntries.map(({ sortAt: _s, ...entry }) => {
      running = Math.max(0, running + entry.xpDelta);
      return { ...entry, cumulativeXp: running };
    });

    const limit = Math.min(Math.max(query?.limit ?? 100, 1), 500);
    const xpLedger = chronologicalLedger.reverse().slice(0, limit);

    const overall = computeLevelFromXp(Math.max(0, fromPathPoints + fromAchievements));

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
  getHeroPath(actorId: string, query?: { epochId?: string; includeTest?: boolean }): HeroicPathResponseDto {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');
    const key = cleanActorId.toLowerCase();
    const includeTest = Boolean(query?.includeTest);

    const activeZones = this.listHeroZones(cleanActorId, { includeTest });
    const rewards = this.listRewards({
      actorId: cleanActorId,
      epochId: query?.epochId,
      includeTest,
      limit: 200,
    });
    const achievements = this.achievements.listGrants({
      actorId: cleanActorId,
      epochId: query?.epochId,
      includeTest,
      limit: 200,
    });
    const progression = this.getHeroProgression(cleanActorId, { limit: 50, includeTest });

    const points: HeroicPathPointDto[] = [];
    for (const wp of this.world.waypoints.values()) {
      if (!this.world.isRecordVisible(wp, includeTest)) continue;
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

  /**
   * Общая карта присутствия героев в Lemon Space (1 запрос для всей карты и фильтров по зоне/башне/эпохе).
   */
  getSpacePresenceMap(query?: {
    zoneId?: string;
    towerElement?: string;
    epochId?: string;
    includeTest?: boolean;
  }): SpacePresenceMapResponseDto {
    const filterZoneId = query?.zoneId?.trim() || null;
    const filterTower = query?.towerElement ? normalizeTowerElement(query.towerElement) : null;
    const filterEpochId = query?.epochId?.trim() || null;
    const includeTest = Boolean(query?.includeTest);

    const canonicalActors = new Map<string, string>();
    const displayNameHints = new Map<string, string>();
    const towerHints = new Map<string, TowerElement>();

    const registerActor = (rawId?: string | null, displayName?: string | null, tower?: string | null) => {
      const clean = rawId?.trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (this.world.isActorRetired(clean)) return;
      if (!canonicalActors.has(key)) canonicalActors.set(key, clean);
      if (displayName?.trim() && !displayNameHints.has(key)) {
        displayNameHints.set(key, displayName.trim());
      }
      const normTower = normalizeTowerElement(tower ?? null);
      if (normTower && !towerHints.has(key)) {
        towerHints.set(key, normTower);
      }
    };

    for (const zoneMap of this.world.heroZones.values()) {
      for (const z of zoneMap.values()) {
        if (!this.world.isRecordVisible(z, includeTest)) continue;
        registerActor(z.actorId, null, z.towerElement);
      }
    }
    for (const st of this.world.stationNodes.values()) {
      for (const r of st.residents) {
        registerActor(r.actorId, r.name, r.towerElement ?? st.towerElement);
      }
    }
    for (const r of this.world.pathRewards) {
      if (!this.world.isRecordVisible(r, includeTest)) continue;
      for (const id of r.recipientActorIds) {
        registerActor(id, null, r.towerElement);
      }
    }
    for (const g of this.world.achievementGrants) {
      if (this.world.revokedAchievementGrantIds.has(g.id)) continue;
      if (!this.world.isRecordVisible(g, includeTest)) continue;
      for (const id of g.recipientActorIds) {
        registerActor(id, g.recipientNames?.[id] ?? null, g.towerElement);
      }
    }
    for (const wp of this.world.waypoints.values()) {
      if (!this.world.isRecordVisible(wp, includeTest)) continue;
      registerActor(wp.curatorActorId);
      for (const id of wp.participantActorIds ?? []) registerActor(id);
      for (const a of wp.approvals) registerActor(a.actorId, a.actorName);
    }

    const heroes: SpaceHeroPresenceSummaryDto[] = [];
    const zoneOccupancy = new Map<string, SpaceZoneOccupancyDto>();

    const touchZoneOccupancy = (z: {
      zoneId: string;
      zoneKind: HeroZonePresenceDto['zoneKind'];
      title: string;
      emoji: string;
      towerElement: TowerElement | null;
      x: number;
      y: number;
      actorId?: string;
      workPoints?: number;
    }) => {
      let bucket = zoneOccupancy.get(z.zoneId);
      if (!bucket) {
        bucket = {
          zoneId: z.zoneId,
          zoneKind: z.zoneKind,
          title: z.title,
          emoji: z.emoji,
          towerElement: normalizeTowerElement(z.towerElement),
          x: z.x,
          y: z.y,
          actorIds: [],
          heroesCount: 0,
          totalWorkPoints: 0,
        };
        zoneOccupancy.set(z.zoneId, bucket);
      }
      if (z.actorId && !bucket.actorIds.includes(z.actorId)) {
        bucket.actorIds.push(z.actorId);
        bucket.heroesCount = bucket.actorIds.length;
      }
      if (z.workPoints) {
        bucket.totalWorkPoints += z.workPoints;
      }
    };

    for (const [key, actorId] of canonicalActors.entries()) {
      const path = this.getHeroPath(actorId, { epochId: filterEpochId ?? undefined, includeTest });
      const activeZones = path.activeZones.filter((z) => {
        if (filterZoneId && z.zoneId !== filterZoneId) return false;
        if (filterTower && z.towerElement !== filterTower) return false;
        return true;
      });

      const matchesFilter =
        (!filterZoneId && !filterTower) ||
        activeZones.length > 0 ||
        (filterZoneId !== null && path.points.some((p) => p.zoneId === filterZoneId));

      if (!matchesFilter) continue;

      if (filterEpochId && path.rewards.length === 0 && path.achievements.length === 0 && activeZones.length === 0) {
        continue;
      }

      const timestamps: number[] = [];
      for (const z of activeZones) timestamps.push(Date.parse(z.lastActiveAt));
      for (const r of path.rewards) timestamps.push(Date.parse(r.issuedAt));
      for (const g of path.achievements) timestamps.push(Date.parse(g.issuedAt));
      const validTs = timestamps.filter((t) => Number.isFinite(t));
      const lastActiveAt = validTs.length > 0 ? new Date(Math.max(...validTs)).toISOString() : null;

      for (const z of activeZones) {
        touchZoneOccupancy({
          zoneId: z.zoneId,
          zoneKind: z.zoneKind,
          title: z.title,
          emoji: z.emoji,
          towerElement: z.towerElement,
          x: z.x,
          y: z.y,
          actorId,
          workPoints: z.workPoints,
        });
      }

      heroes.push({
        actorId,
        displayName: displayNameHints.get(key) ?? null,
        handle: null,
        avatarIcon: null,
        avatarImageUrl: null,
        towerElement: activeZones[0]?.towerElement ?? towerHints.get(key) ?? null,
        activeZones,
        primaryZone: activeZones[0] ?? null,
        pointsCount: path.points.length,
        completedPointsCount: path.summary.completedPointsCount,
        rewardsCount: path.summary.rewardsCount,
        achievementsCount: path.summary.achievementsCount,
        progression: path.progression,
        lastActiveAt,
      });
    }

    heroes.sort((a, b) => {
      const xpDiff = b.progression.totalXp - a.progression.totalXp;
      if (xpDiff !== 0) return xpDiff;
      const zDiff = b.activeZones.length - a.activeZones.length;
      if (zDiff !== 0) return zDiff;
      return a.actorId.localeCompare(b.actorId);
    });

    const stations: SpaceMapStationSummaryDto[] = [...this.world.stationNodes.values()]
      .filter((st) => {
        if (filterZoneId && st.id !== filterZoneId) return false;
        if (filterTower && normalizeTowerElement(st.towerElement) !== filterTower) return false;
        return true;
      })
      .map((st) => {
        const occ = zoneOccupancy.get(st.id);
        if (!occ) {
          touchZoneOccupancy({
            zoneId: st.id,
            zoneKind: st.kind === 'project' ? 'PROJECT' : 'TOWER',
            title: st.title,
            emoji: st.emoji,
            towerElement: normalizeTowerElement(st.towerElement),
            x: st.x,
            y: st.y,
          });
        }
        const activeHeroIds = zoneOccupancy.get(st.id)?.actorIds ?? [];
        return {
          id: st.id,
          kind: st.kind,
          title: st.title,
          subtitle: st.subtitle,
          emoji: st.emoji,
          accent: st.accent,
          towerElement: normalizeTowerElement(st.towerElement),
          x: st.x,
          y: st.y,
          progressPct: st.progressPct,
          residentsCount: st.residents.length,
          activeHeroesCount: activeHeroIds.length,
          activeHeroIds: [...activeHeroIds],
        };
      });

    const waypoints: SpaceMapWaypointSummaryDto[] = [...this.world.waypoints.values()]
      .filter((wp) => {
        if (!this.world.isRecordVisible(wp, includeTest)) return false;
        if (filterZoneId && wp.zoneId !== filterZoneId && wp.originStationId !== filterZoneId) return false;
        return true;
      })
      .map((wp) => ({
        id: wp.id,
        title: wp.title,
        subtitle: wp.subtitle,
        emoji: wp.emoji,
        stage: wp.stage,
        x: wp.x,
        y: wp.y,
        zoneId: wp.zoneId ?? wp.originStationId,
        parentId: wp.parentId,
        originStationId: wp.originStationId,
        curatorActorId: wp.curatorActorId,
        participantActorIds: [...(wp.participantActorIds ?? [])],
        approvalsCount: wp.approvals.length,
      }));

    const zones = [...zoneOccupancy.values()].sort(
      (a, b) => b.heroesCount - a.heroesCount || b.totalWorkPoints - a.totalWorkPoints || a.title.localeCompare(b.title),
    );

    const totalAchievementsCount = this.achievements.listGrants({
      epochId: filterEpochId ?? undefined,
      towerElement: filterTower ?? undefined,
      limit: 500,
    }).length;

    return {
      generatedAt: new Date(this.kernel.clock.now()).toISOString(),
      filters: {
        zoneId: filterZoneId,
        towerElement: filterTower,
        epochId: filterEpochId,
      },
      heroes,
      zones,
      stations,
      waypoints,
      summary: {
        totalHeroes: heroes.length,
        activeZonesCount: zones.filter((z) => z.heroesCount > 0).length,
        stationsCount: stations.length,
        waypointsCount: waypoints.length,
        totalAchievementsCount,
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
