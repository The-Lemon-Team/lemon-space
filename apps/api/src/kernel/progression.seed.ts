import { calculatePathPoints } from '@lemon/contracts';
import { AchievementGrantRecord, HeroZonePresenceRecord, PathRewardRecord } from '../domain/types';
import { SpaceKernel } from './kernel';

/**
 * Начальные данные для извлечённого ядра:
 * - Мульти-присутствие героев на нескольких зонах одновременно (activeZones)
 * - Награды точек пути (PathReward) с расчётом PP, навыками и артефактами портфолио
 * - Одиночные и групповые выдачи достижений (AchievementGrant)
 */
export function ensureProgressionSeeded(kernel: SpaceKernel): void {
  if (kernel.world.achievementGrants.length > 0 || kernel.world.pathRewards.length > 0) return;

  const now = kernel.clock.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const yesterday = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const activeEpochs = kernel.world.activeEpochIds();

  // 1. Multi-zone presence (heroes working across 2+ zones simultaneously)
  const seedZones: Array<{ actorId: string; zone: HeroZonePresenceRecord }> = [
    {
      actorId: 'actor-lemon-coder',
      zone: {
        actorId: 'actor-lemon-coder',
        zoneId: 'station-fire',
        zoneKind: 'TOWER',
        title: 'Башня Огня · lemon-heroes',
        emoji: '🜂',
        towerElement: 'FIRE',
        role: 'Lead Engineer',
        currentWorkSummary: 'Глава «Достижения» и просматриваемая шкала опыта (GEN-36)',
        activeTaskIds: ['task-gen-36-a1d16e', 'task-gen-34-f5605c'],
        skillIds: ['angular-ui-craft', 'stack-architecture'],
        targetPoints: 500,
        x: 225,
        y: 145,
        since: now - 172_800_000,
        lastActiveAt: now - 1_200_000,
        activeDays: [yesterday, today],
      },
    },
    {
      actorId: 'actor-lemon-coder',
      zone: {
        actorId: 'actor-lemon-coder',
        zoneId: 'station-genesis',
        zoneKind: 'PROJECT',
        title: 'lemon-space · Core SDK',
        emoji: '🏛️',
        towerElement: 'GENESIS',
        role: 'Архитектор контрактов',
        currentWorkSummary: 'Выделение @lemon/contracts и @lemon/space-sdk без циклов',
        activeTaskIds: ['task-gen-36-a1d16e'],
        skillIds: ['stack-architecture', 'event-sourcing'],
        targetPoints: 350,
        x: 0,
        y: -155,
        since: now - 86_400_000,
        lastActiveAt: now - 600_000,
        activeDays: [today],
      },
    },
    {
      actorId: 'actor-ansy',
      zone: {
        actorId: 'actor-ansy',
        zoneId: 'station-lemon-seasons',
        zoneKind: 'PROJECT',
        title: 'lemon-seasons & DNA Stream',
        emoji: '🌿',
        towerElement: 'FIRE',
        role: 'Менеджер и координатор фидов',
        currentWorkSummary: 'Синхронизация DNA-ленты и лора с Залом Славы',
        activeTaskIds: [],
        skillIds: ['product-management', 'lore-curation'],
        targetPoints: 400,
        x: -215,
        y: -145,
        since: now - 259_200_000,
        lastActiveAt: now - 3_600_000,
        activeDays: [yesterday, today],
      },
    },
    {
      actorId: 'actor-ansy',
      zone: {
        actorId: 'actor-ansy',
        zoneId: 'station-feed-watchers',
        zoneKind: 'PROJECT',
        title: 'feed-watchers',
        emoji: '📡',
        towerElement: 'AIR',
        role: 'Куратор сигналов',
        currentWorkSummary: 'Контроль сигналов и откликов по задачам экосистемы',
        activeTaskIds: [],
        skillIds: ['product-management'],
        targetPoints: 300,
        x: 215,
        y: -145,
        since: now - 172_800_000,
        lastActiveAt: now - 2_400_000,
        activeDays: [today],
      },
    },
    {
      actorId: 'actor-berkhoven',
      zone: {
        actorId: 'actor-berkhoven',
        zoneId: 'station-water',
        zoneKind: 'TOWER',
        title: 'Башня Воды · Потоки & API',
        emoji: '🜄',
        towerElement: 'WATER',
        role: 'Инженер шины и API',
        currentWorkSummary: 'Аудит NATS-конвертов и контрактов XP Ledger',
        activeTaskIds: [],
        skillIds: ['reactive-streams', 'api-design'],
        targetPoints: 400,
        x: -225,
        y: 145,
        since: now - 172_800_000,
        lastActiveAt: now - 1_800_000,
        activeDays: [yesterday, today],
      },
    },
  ];

  for (const item of seedZones) {
    kernel.commit('HERO_ZONE_UPSERTED', item);
  }

  // 2. Seed Achievement Grants (personal + group grant)
  const grantContracts: AchievementGrantRecord = {
    id: 'agrant-seed-contracts',
    sourceRef: 'seed:grant:contracts-architect',
    definitionId: null,
    code: 'contracts-architect',
    title: 'Архитектор чистых контрактов',
    description: 'Спроектировал и согласовал просматриваемую архитектуру XP Ledger, @lemon/contracts и @lemon/space-sdk без кросс-зависимостей.',
    icon: '🧭',
    imageUrl: null,
    rarity: 'EPIC',
    points: 150,
    recipientActorIds: ['actor-lemon-coder', 'actor-ansy', 'actor-berkhoven'],
    recipientNames: {
      'actor-lemon-coder': 'Программист (Lemon Team)',
      'actor-ansy': 'Анси (Ansy)',
      'actor-berkhoven': 'Берховен',
    },
    issuer: 'Genesis Эмитент',
    issuerActorId: 'actor-alexey',
    sourceProject: 'lemon-space',
    reason: 'Совместное проектирование и одобрение просматриваемой шкалы опыта и контрактов ядра (GEN-36)',
    towerElement: 'GENESIS',
    epochIds: activeEpochs,
    pointId: 'wp-ready-hof',
    zoneId: 'station-genesis',
    rewardId: 'rew-seed-gen36',
    skillIds: ['stack-architecture', 'api-design'],
    visibility: 'PUBLIC',
    issuedAt: now - 1_800_000,
  };

  const grantIslandUi: AchievementGrantRecord = {
    id: 'agrant-seed-island-ui',
    sourceRef: 'seed:grant:island-ui-craft',
    definitionId: null,
    code: 'island-ui-craft',
    title: 'Мастер островных контролов',
    description: 'Создал серию стеклянных островных UI-контролов и закрепил кейсы в базе портфолио (GEN-34).',
    icon: '✨',
    imageUrl: null,
    rarity: 'RARE',
    points: 60,
    recipientActorIds: ['actor-lemon-coder'],
    recipientNames: {
      'actor-lemon-coder': 'Программист (Lemon Team)',
    },
    issuer: 'Башня Огня',
    issuerActorId: 'actor-ansy',
    sourceProject: 'lemon-heroes',
    reason: 'Островная нотификация с пульс-колокольчиком и сегментированный трек фильтров /cards',
    towerElement: 'FIRE',
    epochIds: activeEpochs,
    pointId: 'wp-heroes-assets',
    zoneId: 'station-fire',
    rewardId: 'rew-seed-gen34',
    skillIds: ['angular-ui-craft'],
    visibility: 'PUBLIC',
    issuedAt: now - 86_400_000,
  };

  kernel.commit('ACHIEVEMENT_GRANTED', { grant: grantIslandUi });
  kernel.commit('ACHIEVEMENT_GRANTED', { grant: grantContracts });

  // 3. Seed Path Rewards (with full PP breakdown, deliverables & skill traceability)
  const uiBreakdown = calculatePathPoints({
    apReward: 800,
    deliverables: [
      {
        kind: 'PORTFOLIO_CASE',
        refId: 'case-island-notifications',
        title: 'Островная нотификация с доком действий (lemon-heroes)',
        skillIds: ['angular-ui-craft'],
      },
      {
        kind: 'PORTFOLIO_CASE',
        refId: 'case-cards-filter-island',
        title: 'Сегментированный трек фильтров /cards',
        skillIds: ['angular-ui-craft'],
      },
    ],
    craftBonusPct: 20,
    craftBonusReason: 'Переиспользуемый островной паттерн с чистой композицией',
    role: 'LEAD',
  });

  const rewardGen34: PathRewardRecord = {
    id: 'rew-seed-gen34',
    sourceRef: 'seed:reward:gen-34-cases',
    title: 'Кейсы островных UI-контролов (GEN-34)',
    summary: 'Островная нотификация и сегментированный трек фильтров для базы портфолио Lemon Heroes',
    pointId: 'wp-heroes-assets',
    zoneId: 'station-fire',
    taskId: 'task-gen-34-f5605c',
    towerElement: 'FIRE',
    recipientActorIds: ['actor-lemon-coder'],
    recipientRoles: { 'actor-lemon-coder': 'LEAD' },
    ppBreakdown: uiBreakdown,
    perActorPP: { 'actor-lemon-coder': uiBreakdown.totalPP },
    skillIds: ['angular-ui-craft'],
    portfolioItemIds: ['case-island-notifications', 'case-cards-filter-island'],
    economyTxRefs: [
      { actorId: 'actor-lemon-coder', txId: 'eco-tx-seed-gen34', currency: 'AP', amount: 800 },
    ],
    achievementGrantIds: [grantIslandUi.id],
    epochIds: activeEpochs,
    issuedBy: 'Башня Огня',
    issuedAt: now - 86_400_000,
  };

  const contractsBreakdown = calculatePathPoints({
    apReward: 1200,
    deliverables: [
      {
        kind: 'RELEASE',
        refId: 'pkg:@lemon/contracts@0.1.0',
        title: 'Пакет @lemon/contracts (единые enums, XP/PP формулы)',
        skillIds: ['stack-architecture', 'api-design'],
      },
      {
        kind: 'RELEASE',
        refId: 'pkg:@lemon/space-sdk@0.1.0',
        title: 'Пакет @lemon/space-sdk (Heroic Path & Achievements client)',
        skillIds: ['stack-architecture', 'api-design'],
      },
    ],
    craftBonusPct: 20,
    craftBonusReason: 'Чистый DAG без кросс-зависимостей и просматриваемый XP Ledger',
    role: 'LEAD',
  });

  const rewardGen36: PathRewardRecord = {
    id: 'rew-seed-gen36',
    sourceRef: 'seed:reward:gen-36-contracts',
    title: 'Выделение ядра @lemon/contracts + @lemon/space-sdk (GEN-36)',
    summary: 'Согласован и реализован контракт Героического пути, мульти-присутствия, достижений и XP Ledger',
    pointId: 'wp-ready-hof',
    zoneId: 'station-genesis',
    taskId: 'task-gen-36-a1d16e',
    towerElement: 'GENESIS',
    recipientActorIds: ['actor-lemon-coder', 'actor-ansy', 'actor-berkhoven'],
    recipientRoles: {
      'actor-lemon-coder': 'LEAD',
      'actor-ansy': 'REVIEWER',
      'actor-berkhoven': 'REVIEWER',
    },
    ppBreakdown: contractsBreakdown,
    perActorPP: {
      'actor-lemon-coder': contractsBreakdown.totalPP,
      'actor-ansy': Math.round(contractsBreakdown.totalPP * 0.25),
      'actor-berkhoven': Math.round(contractsBreakdown.totalPP * 0.25),
    },
    skillIds: ['stack-architecture', 'api-design'],
    portfolioItemIds: [],
    economyTxRefs: [
      { actorId: 'actor-lemon-coder', txId: 'eco-tx-seed-gen36', currency: 'AP', amount: 1200 },
    ],
    achievementGrantIds: [grantContracts.id],
    epochIds: activeEpochs,
    issuedBy: 'Genesis Эмитент',
    issuedAt: now - 1_800_000,
  };

  kernel.commit('PATH_REWARD_ISSUED', { reward: rewardGen34 });
  kernel.commit('PATH_REWARD_ISSUED', { reward: rewardGen36 });
}
