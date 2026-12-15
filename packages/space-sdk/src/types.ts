import type {
  AchievementRarity,
  ActorId,
  CraftBonusPct,
  DeliverableContribution,
  DeliverableInput,
  EpochId,
  GuildRank,
  HeroContributionRole,
  HeroLevelState,
  PathPointsBreakdown,
  PointId,
  SkillId,
  TowerElement,
  VisibilityScope,
  WaypointStage,
  ZoneId,
  ZoneKind,
} from '@lemon/contracts';

export interface EconomyTxRefDto {
  actorId: ActorId;
  txId: string;
  currency: string;
  amount: number;
}

/** Active work zone of a hero (a hero may work in 2+ zones simultaneously, e.g. lemon-seasons & lemon-watchers). */
export interface HeroZonePresenceDto {
  zoneId: ZoneId;
  zoneKind: ZoneKind;
  title: string;
  emoji: string;
  towerElement: TowerElement | null;
  role: string | null;
  currentWorkSummary: string | null;
  activeTaskIds: string[];
  skillIds: SkillId[];
  workPoints: number;
  targetPoints: number | null;
  activeDaysCount: number;
  x: number;
  y: number;
  since: string;
  lastActiveAt: string;
}

export interface HeroicPathPointDto {
  id: PointId;
  title: string;
  subtitle: string;
  emoji: string;
  stage: WaypointStage;
  x: number;
  y: number;
  zoneId: ZoneId | null;
  parentId: PointId | null;
  promotedStationId: ZoneId | null;
  heroRole: HeroContributionRole;
  heroWorkPoints: number;
  totalWorkPoints: number;
  coActorIds: ActorId[];
  taskIds: string[];
  skillIds: SkillId[];
  rewardIds: string[];
  achievementGrantIds: string[];
  epochIds: EpochId[];
  updatedAt: string;
}

export interface PathRewardDto {
  id: string;
  sourceRef: string | null;
  title: string;
  summary: string;
  pointId: PointId | null;
  zoneId: ZoneId | null;
  taskId: string | null;
  towerElement: TowerElement | null;
  recipientActorIds: ActorId[];
  recipientRoles: Record<ActorId, HeroContributionRole>;
  ppBreakdown: PathPointsBreakdown;
  perActorPP: Record<ActorId, number>;
  skillIds: SkillId[];
  portfolioItemIds: string[];
  economyTxRefs: EconomyTxRefDto[];
  achievementGrantIds: string[];
  epochIds: EpochId[];
  issuedBy: string;
  issuedAt: string;
}

export interface AchievementDefDto {
  id: string;
  code: string;
  title: string;
  description: string;
  icon: string;
  imageUrl: string | null;
  rarity: AchievementRarity;
  points: number;
  towerElement: TowerElement | null;
  epochId: EpochId | null;
  project: string;
  createdAt: string;
}

/** Single or group achievement grant ("В награду — достижение"). */
export interface AchievementGrantDto {
  id: string;
  sourceRef: string | null;
  definitionId: string | null;
  code: string;
  title: string;
  description: string;
  icon: string;
  imageUrl: string | null;
  rarity: AchievementRarity;
  points: number;
  recipientActorIds: ActorId[];
  recipientNames: Record<ActorId, string>;
  issuer: string;
  issuerActorId: ActorId | null;
  sourceProject: string;
  reason: string;
  towerElement: TowerElement | null;
  epochIds: EpochId[];
  pointId: PointId | null;
  zoneId: ZoneId | null;
  rewardId: string | null;
  skillIds: SkillId[];
  visibility: VisibilityScope;
  meta?: Record<string, unknown>;
  issuedAt: string;
}

export interface HeroAchievementsResponseDto {
  actorId: ActorId;
  totalPoints: number;
  totalCount: number;
  byRarity: Record<AchievementRarity, number>;
  grants: AchievementGrantDto[];
  definitionsCount: number;
}

/** Traceable single entry in the hero's XP Ledger. */
export interface XpLedgerEntryDto {
  id: string;
  kind: 'PATH_REWARD' | 'ACHIEVEMENT';
  sourceRef: string | null;
  title: string;
  summary: string;
  xpDelta: number;
  cumulativeXp: number;
  towerElement: TowerElement | null;
  zoneId: ZoneId | null;
  pointId: PointId | null;
  taskId: string | null;
  rewardId: string | null;
  achievementGrantId: string | null;
  skillIds: SkillId[];
  deliverables: DeliverableContribution[];
  portfolioItemIds: string[];
  coActorIds: ActorId[];
  craftBonusPct: CraftBonusPct;
  craftBonusReason: string | null;
  epochIds: EpochId[];
  at: string;
}

export interface HeroSkillXpSummaryDto {
  skillId: SkillId;
  totalXp: number;
  entriesCount: number;
  portfolioItemIds: string[];
  deliverableRefs: Array<{ kind: string; refId: string; title: string | null }>;
  lastUsedAt: string;
}

export interface HeroProgressionDto {
  actorId: ActorId;
  overall: HeroLevelState;
  xpBreakdown: {
    fromPathPoints: number;
    fromAchievements: number;
  };
  byTower: Partial<Record<TowerElement, HeroLevelState>>;
  bySkill: HeroSkillXpSummaryDto[];
  byEpoch: Array<{
    epochId: EpochId;
    xp: number;
    rewardsCount: number;
    achievementsCount: number;
  }>;
  suggestedGuildRank: GuildRank;
  xpLedger: XpLedgerEntryDto[];
}

export interface HeroicPathResponseDto {
  actorId: ActorId;
  generatedAt: string;
  activeZones: HeroZonePresenceDto[];
  points: HeroicPathPointDto[];
  rewards: PathRewardDto[];
  achievements: AchievementGrantDto[];
  progression: HeroLevelState;
  summary: {
    activeZonesCount: number;
    totalWorkPoints: number;
    completedPointsCount: number;
    rewardsCount: number;
    achievementsCount: number;
    skillsUsedCount: number;
    epochIds: EpochId[];
  };
}

export interface SpaceMapStationSummaryDto {
  id: ZoneId;
  kind: string;
  title: string;
  subtitle: string;
  emoji: string;
  accent: string;
  towerElement: TowerElement | null;
  x: number;
  y: number;
  progressPct: number;
  residentsCount: number;
  activeHeroesCount: number;
  activeHeroIds: ActorId[];
}

export interface SpaceMapWaypointSummaryDto {
  id: PointId;
  title: string;
  subtitle: string;
  emoji: string;
  stage: WaypointStage;
  x: number;
  y: number;
  zoneId: ZoneId | null;
  parentId: PointId | null;
  originStationId: ZoneId | null;
  curatorActorId: ActorId | null;
  participantActorIds: ActorId[];
  approvalsCount: number;
}

export interface SpaceHeroPresenceSummaryDto {
  actorId: ActorId;
  displayName?: string | null;
  handle?: string | null;
  avatarIcon?: string | null;
  avatarImageUrl?: string | null;
  towerElement?: TowerElement | null;
  activeZones: HeroZonePresenceDto[];
  primaryZone: HeroZonePresenceDto | null;
  pointsCount: number;
  completedPointsCount: number;
  rewardsCount: number;
  achievementsCount: number;
  progression: HeroLevelState;
  lastActiveAt: string | null;
}

export interface SpaceZoneOccupancyDto {
  zoneId: ZoneId;
  zoneKind: ZoneKind;
  title: string;
  emoji: string;
  towerElement: TowerElement | null;
  x: number;
  y: number;
  actorIds: ActorId[];
  heroesCount: number;
  totalWorkPoints: number;
}

export interface SpacePresenceMapResponseDto {
  generatedAt: string;
  filters: {
    zoneId: ZoneId | null;
    towerElement: TowerElement | null;
    epochId: EpochId | null;
  };
  heroes: SpaceHeroPresenceSummaryDto[];
  zones: SpaceZoneOccupancyDto[];
  stations: SpaceMapStationSummaryDto[];
  waypoints: SpaceMapWaypointSummaryDto[];
  summary: {
    totalHeroes: number;
    activeZonesCount: number;
    stationsCount: number;
    waypointsCount: number;
    totalAchievementsCount: number;
  };
}

// ---- Write inputs ----

export interface UpsertHeroZoneInput {
  zoneId: ZoneId;
  zoneKind?: ZoneKind;
  title?: string;
  emoji?: string;
  towerElement?: TowerElement | null;
  role?: string | null;
  currentWorkSummary?: string | null;
  activeTaskIds?: string[];
  skillIds?: SkillId[];
  targetPoints?: number | null;
  x?: number;
  y?: number;
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface IssuePathRewardInput {
  sourceRef?: string | null;
  title: string;
  summary?: string;
  pointId?: PointId | null;
  zoneId?: ZoneId | null;
  taskId?: string | null;
  towerElement?: TowerElement | null;
  recipientActorIds: ActorId[];
  recipientRoles?: Record<ActorId, HeroContributionRole>;
  apReward?: number;
  basePointsOverride?: number;
  deliverables?: DeliverableInput[];
  craftBonusPct?: number;
  craftBonusReason?: string | null;
  skillIds?: SkillId[];
  portfolioItemIds?: string[];
  economyTxRefs?: EconomyTxRefDto[];
  achievementGrantIds?: string[];
  grantAchievement?: Omit<GrantAchievementInput, 'recipientActorIds' | 'rewardId'> | null;
  epochIds?: EpochId[];
  issuedBy?: string;
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface GrantAchievementInput {
  sourceRef?: string | null;
  definitionId?: string;
  code?: string;
  title?: string;
  description?: string;
  icon?: string;
  imageUrl?: string | null;
  rarity?: AchievementRarity | 'MYTHIC';
  points?: number;
  recipientActorIds: ActorId[];
  recipientNames?: Record<ActorId, string>;
  issuer?: string;
  issuerActorId?: ActorId | null;
  sourceProject?: string;
  reason?: string;
  towerElement?: TowerElement | null;
  epochIds?: EpochId[];
  pointId?: PointId | null;
  zoneId?: ZoneId | null;
  rewardId?: string | null;
  skillIds?: SkillId[];
  visibility?: VisibilityScope;
  allowDuplicate?: boolean;
  meta?: Record<string, unknown>;
  isTest?: boolean;
  testSessionId?: string | null;
}
