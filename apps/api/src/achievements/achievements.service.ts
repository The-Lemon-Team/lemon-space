import { Inject, Injectable } from '@nestjs/common';
import {
  ACHIEVEMENT_RARITY_META,
  AchievementRarity,
  computeLevelFromXp,
  normalizeAchievementRarity,
  normalizeTowerElement,
} from '@lemon/contracts';
import type {
  AchievementDefDto,
  AchievementGrantDto,
  GrantAchievementInput,
  HeroAchievementsResponseDto,
} from '@lemon/space-sdk';
import { SPACE_TOKEN } from '../api/space.controller';
import { DomainError } from '../domain/errors';
import { AchievementDef, AchievementGrantRecord } from '../domain/types';
import { Space } from '../kernel/create-space';

@Injectable()
export class AchievementsService {
  constructor(@Inject(SPACE_TOKEN) private readonly space: Space) {}

  private get kernel() {
    return this.space.kernel;
  }

  private get world() {
    return this.space.kernel.world;
  }

  listDefinitions(filter?: { epochId?: string; project?: string; towerElement?: string }): AchievementDefDto[] {
    const tower = filter?.towerElement ? normalizeTowerElement(filter.towerElement) : null;
    return [...this.world.achievementDefs.values()]
      .filter((d) => {
        if (filter?.epochId && d.epochId !== filter.epochId) return false;
        if (filter?.project && d.project !== filter.project) return false;
        if (tower && d.towerElement !== tower) return false;
        return true;
      })
      .map((d) => this.toDefDto(d));
  }

  listGrants(filter?: {
    actorId?: string;
    epochId?: string;
    project?: string;
    towerElement?: string;
    code?: string;
    includeTest?: boolean;
    limit?: number;
  }): AchievementGrantDto[] {
    const actorKey = filter?.actorId?.trim().toLowerCase() ?? null;
    const tower = filter?.towerElement ? normalizeTowerElement(filter.towerElement) : null;
    const code = filter?.code?.trim().toLowerCase() ?? null;
    const includeTest = Boolean(filter?.includeTest);
    const limit = Math.min(Math.max(filter?.limit ?? 100, 1), 500);

    const out: AchievementGrantDto[] = [];
    for (let i = this.world.achievementGrants.length - 1; i >= 0 && out.length < limit; i--) {
      const g = this.world.achievementGrants[i];
      if (this.world.revokedAchievementGrantIds.has(g.id)) continue;
      if (!this.world.isRecordVisible(g, includeTest)) continue;
      if (actorKey && !g.recipientActorIds.some((id) => id.trim().toLowerCase() === actorKey)) continue;
      if (filter?.epochId && !g.epochIds.includes(filter.epochId)) continue;
      if (filter?.project && g.sourceProject !== filter.project) continue;
      if (tower && g.towerElement !== tower) continue;
      if (code && g.code.toLowerCase() !== code) continue;
      out.push(this.toGrantDto(g));
    }
    return out;
  }

  getHeroAchievements(
    actorId: string,
    query?: { epochId?: string; includeTest?: boolean },
  ): HeroAchievementsResponseDto {
    const cleanActorId = actorId.trim();
    if (!cleanActorId) throw new DomainError('VALIDATION', 'actorId обязателен');

    const grants = this.listGrants({
      actorId: cleanActorId,
      epochId: query?.epochId,
      includeTest: Boolean(query?.includeTest),
      limit: 500,
    });

    const byRarity: Record<AchievementRarity, number> = {
      COMMON: 0,
      RARE: 0,
      EPIC: 0,
      LEGENDARY: 0,
    };

    let totalPoints = 0;
    for (const g of grants) {
      totalPoints += g.points;
      byRarity[g.rarity] = (byRarity[g.rarity] ?? 0) + 1;
    }

    return {
      actorId: cleanActorId,
      totalPoints,
      totalCount: grants.length,
      byRarity,
      grants,
      definitionsCount: this.world.achievementDefs.size,
    };
  }

  /**
   * Выдаёт достижение одному или группе героев по каноническим `actorId` (идемпотентно по `sourceRef`).
   * Автоматически проверяет повышение уровня каждого получателя и эмитит `HERO_LEVELED_UP`.
   */
  grantAchievement(input: GrantAchievementInput): AchievementGrantDto {
    const sourceRef = input.sourceRef?.trim() || null;
    if (sourceRef) {
      const existing = this.world.achievementGrantsBySourceRef.get(sourceRef);
      if (existing) return this.toGrantDto(existing);
    }

    const recipients = Array.from(
      new Set((input.recipientActorIds ?? []).map((id) => String(id).trim()).filter(Boolean)),
    );
    if (recipients.length === 0) {
      throw new DomainError('VALIDATION', 'Укажите хотя бы одного получателя в recipientActorIds');
    }

    const def = input.definitionId
      ? this.world.achievementDefs.get(input.definitionId)
      : input.code
        ? [...this.world.achievementDefs.values()].find(
            (d) => d.code.toLowerCase() === input.code!.trim().toLowerCase(),
          )
        : undefined;

    if (input.definitionId && !def) {
      throw new DomainError('NOT_FOUND', `Шаблон достижения ${input.definitionId} не найден`);
    }

    const code =
      def?.code ??
      (input.code?.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-') ||
        `grant-${this.kernel.newId().slice(0, 6)}`);

    const title = (input.title ?? def?.title ?? '').trim();
    if (!title) {
      throw new DomainError('VALIDATION', 'Укажите code существующего достижения или title');
    }

    if (input.allowDuplicate === false) {
      const dup = recipients.find((actorId) => this.world.hasActorAchievementCode(actorId, code));
      if (dup) {
        throw new DomainError('CONFLICT', `Герой ${dup} уже получил достижение ${code}`);
      }
    }

    const rarity = normalizeAchievementRarity(input.rarity ?? def?.rarity ?? 'COMMON');
    const points = Number.isFinite(input.points)
      ? Math.max(0, Math.round(Number(input.points)))
      : (def?.points ?? ACHIEVEMENT_RARITY_META[rarity].defaultPoints);

    const towerElement =
      normalizeTowerElement(input.towerElement ?? def?.towerElement ?? null) ?? null;

    const epochIds = Array.from(
      new Set(
        input.epochIds && input.epochIds.length > 0
          ? input.epochIds
          : [...this.world.activeEpochIds(), ...(def?.epochId ? [def.epochId] : [])],
      ),
    );

    const skillIds = Array.from(
      new Set((input.skillIds ?? []).map((s) => String(s).trim()).filter(Boolean)),
    );

    const recipientNames: Record<string, string> = {};
    const prevLevels = new Map<string, number>();
    for (const actorId of recipients) {
      recipientNames[actorId] = input.recipientNames?.[actorId]?.trim() || actorId;
      prevLevels.set(actorId, computeLevelFromXp(this.world.totalXpOfActor(actorId)).level);
    }

    const isTest = Boolean(input.isTest || input.testSessionId?.trim());
    const testSessionId = isTest ? input.testSessionId?.trim() || 'default-test-session' : null;

    const grant: AchievementGrantRecord = {
      id: `agrant-${this.kernel.newId().slice(0, 10)}`,
      sourceRef,
      definitionId: def?.id ?? null,
      code,
      title,
      description: (input.description ?? def?.description ?? title).trim(),
      icon: (input.icon ?? def?.icon ?? '🏆').trim() || '🏆',
      imageUrl: input.imageUrl ?? def?.imageUrl ?? null,
      rarity,
      points,
      recipientActorIds: recipients,
      recipientNames,
      issuer: (input.issuer ?? 'Genesis Эмитент').trim() || 'Genesis Эмитент',
      issuerActorId: input.issuerActorId?.trim() || null,
      sourceProject: (input.sourceProject ?? def?.project ?? 'lemon-space').trim() || 'lemon-space',
      reason: (input.reason ?? 'Выдано эмитентом достижений').trim(),
      towerElement,
      epochIds,
      pointId: input.pointId?.trim() || null,
      zoneId: input.zoneId?.trim() || null,
      rewardId: input.rewardId?.trim() || null,
      skillIds,
      visibility: input.visibility === 'PRIVATE' ? 'PRIVATE' : 'PUBLIC',
      meta: {
        ...(input.meta ?? {}),
        ...(isTest ? { isTest: true, testSessionId } : {}),
      },
      issuedAt: this.kernel.clock.now(),
      isTest,
      testSessionId,
    };

    this.kernel.commit('ACHIEVEMENT_GRANTED', { grant });

    for (const actorId of recipients) {
      const prevLevel = prevLevels.get(actorId) ?? 1;
      const newTotalXp = this.world.totalXpOfActor(actorId, isTest);
      const newLevel = computeLevelFromXp(newTotalXp).level;
      if (newLevel > prevLevel && !isTest) {
        this.kernel.commit('HERO_LEVELED_UP', {
          actorId,
          prevLevel,
          newLevel,
          totalXp: newTotalXp,
          triggerKind: 'ACHIEVEMENT',
          triggerId: grant.id,
          triggerTitle: grant.title,
        });
      }
    }

    return this.toGrantDto(grant);
  }

  revokeAchievement(input: {
    grantId?: string;
    actorId?: string;
    code?: string;
    reason?: string;
    revokedBy?: string;
  }): { revoked: boolean; grantId?: string; actorId?: string; code?: string } {
    if (!input.grantId?.trim() && !(input.actorId?.trim() && input.code?.trim())) {
      throw new DomainError('VALIDATION', 'Укажите grantId или пару (actorId, code) для отзыва достижения');
    }
    this.kernel.commit('ACHIEVEMENT_REVOKED', {
      grantId: input.grantId?.trim() || undefined,
      actorId: input.actorId?.trim() || undefined,
      code: input.code?.trim() || undefined,
      reason: input.reason?.trim() || 'Отозвано через GodMode',
      revokedBy: input.revokedBy?.trim() || 'lemon-forge-godmode',
    });
    return {
      revoked: true,
      grantId: input.grantId?.trim() || undefined,
      actorId: input.actorId?.trim() || undefined,
      code: input.code?.trim() || undefined,
    };
  }

  toDefDto(def: AchievementDef): AchievementDefDto {
    return {
      id: def.id,
      code: def.code,
      title: def.title,
      description: def.description,
      icon: def.icon,
      imageUrl: def.imageUrl ?? null,
      rarity: normalizeAchievementRarity(def.rarity),
      points: def.points,
      towerElement: normalizeTowerElement(def.towerElement ?? null),
      epochId: def.epochId,
      project: def.project,
      createdAt: new Date(def.createdAt).toISOString(),
    };
  }

  toGrantDto(grant: AchievementGrantRecord): AchievementGrantDto {
    return {
      id: grant.id,
      sourceRef: grant.sourceRef,
      definitionId: grant.definitionId,
      code: grant.code,
      title: grant.title,
      description: grant.description,
      icon: grant.icon,
      imageUrl: grant.imageUrl,
      rarity: normalizeAchievementRarity(grant.rarity),
      points: grant.points,
      recipientActorIds: [...grant.recipientActorIds],
      recipientNames: { ...grant.recipientNames },
      issuer: grant.issuer,
      issuerActorId: grant.issuerActorId,
      sourceProject: grant.sourceProject,
      reason: grant.reason,
      towerElement: normalizeTowerElement(grant.towerElement),
      epochIds: [...grant.epochIds],
      pointId: grant.pointId,
      zoneId: grant.zoneId,
      rewardId: grant.rewardId,
      skillIds: [...grant.skillIds],
      visibility: grant.visibility,
      meta: grant.meta,
      issuedAt: new Date(grant.issuedAt).toISOString(),
    };
  }
}
