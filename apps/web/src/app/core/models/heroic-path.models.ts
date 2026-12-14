export type SpaceTowerElement = 'GENESIS' | 'EARTH' | 'WATER' | 'FIRE' | 'AIR';
export type SpaceAchievementRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';
export type SpaceZoneKind = 'TOWER' | 'PROJECT' | 'ORBIT' | 'WAYPOINT';

export interface HeroLevelStateView {
  level: number;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
}

export interface HeroZonePresenceView {
  zoneId: string;
  zoneKind: SpaceZoneKind;
  title: string;
  emoji: string;
  towerElement: SpaceTowerElement | null;
  role: string | null;
  currentWorkSummary: string | null;
  activeTaskIds: string[];
  skillIds: string[];
  workPoints: number;
  targetPoints: number | null;
  activeDaysCount: number;
  x: number;
  y: number;
  since: string;
  lastActiveAt: string;
}

export interface HeroicPathPointView {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  stage: 'idea' | 'active' | 'review' | 'done' | 'rest';
  x: number;
  y: number;
  zoneId: string | null;
  parentId: string | null;
  promotedStationId: string | null;
  heroRole: string;
  heroWorkPoints: number;
  totalWorkPoints: number;
  coActorIds: string[];
  taskIds: string[];
  skillIds: string[];
  rewardIds: string[];
  achievementGrantIds: string[];
  epochIds: string[];
  updatedAt: string;
}

export interface PathRewardView {
  id: string;
  sourceRef: string | null;
  title: string;
  summary: string;
  pointId: string | null;
  zoneId: string | null;
  taskId: string | null;
  towerElement: SpaceTowerElement | null;
  recipientActorIds: string[];
  perActorPP: Record<string, number>;
  skillIds: string[];
  portfolioItemIds: string[];
  achievementGrantIds: string[];
  epochIds: string[];
  issuedBy: string;
  issuedAt: string;
}

export interface AchievementGrantView {
  id: string;
  sourceRef: string | null;
  definitionId: string | null;
  code: string;
  title: string;
  description: string;
  icon: string;
  imageUrl: string | null;
  rarity: SpaceAchievementRarity;
  points: number;
  recipientActorIds: string[];
  recipientNames: Record<string, string>;
  issuer: string;
  issuerActorId: string | null;
  sourceProject: string;
  reason: string;
  towerElement: SpaceTowerElement | null;
  epochIds: string[];
  pointId: string | null;
  zoneId: string | null;
  rewardId: string | null;
  skillIds: string[];
  visibility: 'PUBLIC' | 'PRIVATE';
  issuedAt: string;
}

export interface HeroAchievementsResponseView {
  actorId: string;
  totalPoints: number;
  totalCount: number;
  byRarity: Record<SpaceAchievementRarity, number>;
  grants: AchievementGrantView[];
  definitionsCount: number;
}

export interface HeroicPathResponseView {
  actorId: string;
  generatedAt: string;
  activeZones: HeroZonePresenceView[];
  points: HeroicPathPointView[];
  rewards: PathRewardView[];
  achievements: AchievementGrantView[];
  progression: HeroLevelStateView;
  summary: {
    activeZonesCount: number;
    totalWorkPoints: number;
    completedPointsCount: number;
    rewardsCount: number;
    achievementsCount: number;
    skillsUsedCount: number;
    epochIds: string[];
  };
}

export interface SpaceHeroPresenceSummaryView {
  actorId: string;
  displayName?: string | null;
  handle?: string | null;
  avatarIcon?: string | null;
  avatarImageUrl?: string | null;
  towerElement?: SpaceTowerElement | null;
  activeZones: HeroZonePresenceView[];
  primaryZone: HeroZonePresenceView | null;
  pointsCount: number;
  completedPointsCount: number;
  rewardsCount: number;
  achievementsCount: number;
  progression: HeroLevelStateView;
  lastActiveAt: string | null;
}

export interface SpaceZoneOccupancyView {
  zoneId: string;
  zoneKind: SpaceZoneKind;
  title: string;
  emoji: string;
  towerElement: SpaceTowerElement | null;
  x: number;
  y: number;
  actorIds: string[];
  heroesCount: number;
  totalWorkPoints: number;
}

export interface SpacePresenceMapResponseView {
  generatedAt: string;
  filters: {
    zoneId: string | null;
    towerElement: SpaceTowerElement | null;
    epochId: string | null;
  };
  heroes: SpaceHeroPresenceSummaryView[];
  zones: SpaceZoneOccupancyView[];
  stations: Array<{
    id: string;
    kind: string;
    title: string;
    subtitle: string;
    emoji: string;
    accent: string;
    towerElement: SpaceTowerElement | null;
    x: number;
    y: number;
    progressPct: number;
    residentsCount: number;
    activeHeroesCount: number;
    activeHeroIds: string[];
  }>;
  waypoints: Array<{
    id: string;
    title: string;
    subtitle: string;
    emoji: string;
    stage: 'idea' | 'active' | 'review' | 'done' | 'rest';
    x: number;
    y: number;
    zoneId: string | null;
    parentId: string | null;
    originStationId: string | null;
    curatorActorId: string | null;
    participantActorIds: string[];
    approvalsCount: number;
  }>;
  summary: {
    totalHeroes: number;
    activeZonesCount: number;
    stationsCount: number;
    waypointsCount: number;
    totalAchievementsCount: number;
  };
}

export interface UpsertHeroZonePayload {
  zoneId: string;
  zoneKind?: SpaceZoneKind;
  title?: string;
  emoji?: string;
  towerElement?: SpaceTowerElement | null;
  role?: string | null;
  currentWorkSummary?: string | null;
  targetPoints?: number | null;
  x?: number;
  y?: number;
}

export interface GrantAchievementPayload {
  code?: string;
  title?: string;
  description?: string;
  icon?: string;
  rarity?: SpaceAchievementRarity;
  points?: number;
  recipientActorIds: string[];
  recipientNames?: Record<string, string>;
  issuer?: string;
  sourceProject?: string;
  reason?: string;
  towerElement?: SpaceTowerElement | null;
  zoneId?: string | null;
  pointId?: string | null;
}
