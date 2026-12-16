/**
 * Lemon Space — доменные типы.
 *
 * Единая сущность «Задание» (Task) объединяет квесты, дейлики и лоты-заказы:
 *  - REPEATABLE (дейлик): доступен многим, `repeat` = DAILY (раз в день на персонажа) или UNLIMITED;
 *  - ORDER (заказ / индивидуальное todo / лот): выполняется один раз, `slots` исполнителей.
 * Награда за выполнение = ресурс = валюта башни базы.
 */

export type TowerClass = 'AIR' | 'EARTH' | 'WATER' | 'FIRE';

export interface TowerSpec {
  id: TowerClass;
  name: string;
  emoji: string;
  domain: string;
  currency: { code: string; name: string; symbol: string };
  theme: { primary: string; secondary: string };
}

export type TaskKind = 'REPEATABLE' | 'ORDER';
export type TaskRepeat = 'DAILY' | 'UNLIMITED' | 'ONCE';
export type TaskStatus = 'OPEN' | 'DONE' | 'ARCHIVED';
export type ReviewMode = 'AUTO' | 'MANUAL';

export interface TaskDraft {
  title: string;
  description?: string;
  kind: TaskKind;
  /** Для REPEATABLE: DAILY | UNLIMITED (по умолчанию DAILY). Для ORDER всегда ONCE. */
  repeat?: TaskRepeat;
  /** ORDER: сколько исполнителей нужно (>=1, по умолчанию 1). REPEATABLE: необязательный лимит одновременных. */
  slots?: number | null;
  reward: number;
  /** Срок удержания задания без пульса, сек. */
  leaseSec?: number;
  review?: ReviewMode;
  tags?: string[];
}

export interface Task {
  id: string;
  baseId: string;
  title: string;
  description: string;
  kind: TaskKind;
  repeat: TaskRepeat;
  slots: number | null;
  reward: number;
  leaseSec: number;
  review: ReviewMode;
  tags: string[];
  rotationId: string | null;
  projectId: string | null;
  projectStepId: string | null;
  status: TaskStatus;
  completedCount: number;
  createdAt: number;
}

export type AssignmentStatus = 'ACTIVE' | 'SUBMITTED' | 'VERIFIED' | 'RELEASED' | 'EXPIRED';

export interface Assignment {
  id: string;
  taskId: string;
  baseId: string;
  playerId: string;
  characterId: string;
  status: AssignmentStatus;
  claimedAt: number;
  leaseUntil: number;
  lastProgressAt: number;
  submittedAt: number | null;
  resolvedAt: number | null;
  /** Оставить персонажа участником базы после выполнения. */
  stay: boolean;
  dayKey: string;
  notes: Array<{ at: number; text: string }>;
}

export interface Player {
  id: string;
  handle: string;
  displayName: string;
  createdAt: number;
}

export interface CharacterLocation {
  kind: 'ORBIT' | 'BASE' | 'STATION';
  baseId: string | null;
  stationId: string | null;
  label: string;
  emoji: string;
  tower: TowerAffiliation | null;
  x: number;
  y: number;
  updatedAt: number;
}

export interface CharacterActionEntry {
  at: number;
  seq: number;
  type: string;
  summary: string;
  sourceProject: string;
  locationLabel: string;
  baseId?: string | null;
  stationId?: string | null;
  epochIds: string[];
}

export interface CharacterPathNode {
  id: string;
  at: number;
  seq: number;
  x: number;
  y: number;
  locationKind: 'ORBIT' | 'BASE' | 'STATION';
  baseId: string | null;
  stationId: string | null;
  label: string;
  actionSummary: string;
  achievementId?: string | null;
  achievementIcon?: string | null;
  achievementTitle?: string | null;
  epochIds: string[];
}

export interface Character {
  id: string;
  playerId: string;
  name: string;
  emoji: string;
  color: string;
  /** База, где персонаж оставлен участником; null — свободно перемещается. */
  location: string | null;
  /** Текущая позиция персонажа на карте Космоса (база / станция / орбита). */
  mapLocation: CharacterLocation;
  /** Последнее действие персонажа. */
  lastAction: CharacterActionEntry | null;
  /** Подряд просроченных заданий (питает circuit breaker). */
  expiredStreak: number;
  breakerOpenUntil: number | null;
  completed: number;
  createdAt: number;
}

export type ParticipantSource = 'QUEST' | 'AGENT' | 'HIRED';

export interface Participant {
  baseId: string;
  characterId: string;
  source: ParticipantSource;
  since: number;
  ref?: string;
}

export interface BaseReaction {
  id: string;
  topic: string;
  template: TaskDraft;
  cooldownMs: number;
  lastFiredAt: number | null;
}

export interface SpaceBase {
  id: string;
  tower: TowerClass;
  name: string;
  description: string;
  x: number;
  y: number;
  interests: string[];
  reactions: BaseReaction[];
  activeRotationId: string | null;
  createdAt: number;
}

export interface Rotation {
  id: string;
  baseId: string;
  title: string;
  taskIds: string[];
  startedAt: number;
  endsAt: number | null;
  endedAt: number | null;
  endReason: string | null;
}

export type StepStatus = 'LOCKED' | 'OPEN' | 'DONE';

export interface ProjectStepDef {
  key: string;
  title: string;
  dependsOn?: string[];
  task: TaskDraft;
  /** Сколько подтверждённых выполнений закрывают шаг (по умолчанию 1). */
  completionsRequired?: number;
}

export interface ProjectStep {
  id: string;
  key: string;
  title: string;
  dependsOn: string[];
  task: TaskDraft;
  completionsRequired: number;
  status: StepStatus;
  taskId: string | null;
}

export interface Project {
  id: string;
  baseId: string;
  title: string;
  steps: ProjectStep[];
  status: 'ACTIVE' | 'DONE';
  createdAt: number;
}

export type SignalKind = 'MESSAGE' | 'EVENT' | 'ANOMALY';

export interface Actor {
  playerId: string;
  characterId?: string | null;
}

export interface Signal {
  id: string;
  seq: number;
  at: number;
  kind: SignalKind;
  text: string;
  topics: string[];
  actor: Actor | null;
  baseId: string | null;
  meta?: Record<string, unknown>;
}

export interface LedgerEntry {
  id: string;
  at: number;
  currency: string;
  from: string;
  to: string;
  amount: number;
  reason: string;
  ref?: Record<string, unknown>;
}

export interface HistoryEntry {
  at: number;
  seq: number;
  type: string;
  summary: string;
  characterId?: string | null;
  baseId?: string | null;
}

// ====================================================================
// Idea Map (Stations + Heroic Path + Space Center + Hall of Fame)
// ====================================================================

export type SpaceTheme = 'cosmos' | 'jungle' | 'newyear' | 'cyberpunk';

export type StationKind = 'emitter' | 'tower' | 'project';

export type WaypointStage = 'idea' | 'active' | 'review' | 'done' | 'rest';

export type TowerAffiliation = TowerClass | 'GENESIS';

export interface StationResident {
  actorId: string;
  name: string;
  emoji: string;
  towerElement: TowerAffiliation;
  role?: string | null;
}

export interface IdeaBoardNote {
  id: string;
  title: string | null;
  content: string;
  style: string;
  semanticType: 'thought' | 'proposal' | 'action';
  actorId: string | null;
  actorName: string | null;
  tags: string[];
  createdAt: string;
}

export interface WaypointApproval {
  id: string;
  actorId: string;
  actorName: string;
  verdict: 'APPROVED' | 'NEEDS_WORK' | 'COMMENT';
  note: string;
  at: number;
}

export interface StationVolumeMetrics {
  emittedXp: number;
  rewardsCount: number;
  achievementsCount: number;
  scale: number;
  hasHistory: boolean;
}

export interface StationNode {
  id: string;
  kind: StationKind;
  title: string;
  subtitle: string;
  towerElement: TowerAffiliation | null;
  parentStationId?: string | null;
  spawnedFromStationId?: string | null;
  detachedAt?: number | null;
  volume?: StationVolumeMetrics;
  emoji: string;
  accent: string;
  x: number;
  y: number;
  residents: StationResident[];
  tasksBoardId: string | null;
  attachedTaskIds: string[];
  lemonBoardsSlug: string | null;
  localNotes: IdeaBoardNote[];
  progressPct: number;
  promotedFromWaypointId: string | null;
  createdAt: number;
}

export interface HeroicWaypoint {
  id: string;
  title: string;
  subtitle: string;
  emoji: string;
  x: number;
  y: number;
  stage: WaypointStage;
  parentId: string | null;
  originStationId: string | null;
  zoneId?: string | null;
  rationale: string;
  curatorActorId: string | null;
  curatorName: string;
  participantActorIds?: string[];
  skillIds?: string[];
  approvals: WaypointApproval[];
  tasksBoardId: string | null;
  attachedTaskIds: string[];
  lemonBoardsSlug: string | null;
  localNotes: IdeaBoardNote[];
  promotedStationId: string | null;
  archivedInHallOfFame: boolean;
  isTest?: boolean;
  testSessionId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface HallOfFameRecord {
  id: string;
  waypointId: string | null;
  title: string;
  epochTitle: string;
  curatorName: string;
  rewardText: string;
  approvalCount: number;
  promotedStationTitle: string | null;
  achievedAt: number;
}

export interface SpaceCenterState {
  epochTitle: string;
  epochNumber: number;
  theme: SpaceTheme;
  overlayThemes?: SpaceTheme[];
  radioStation: string;
  radioPlaying: boolean;
  announcement: string;
  hallOfFameX?: number;
  hallOfFameY?: number;
  updatedAt: number;
}

// ====================================================================
// Ecosystem Event Bus, Epochs, Achievements & Chronicle Gateway
// ====================================================================

export type EpochStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED';

export interface EpochPalette {
  primary: string;
  secondary: string;
  accent: string;
  glow: string;
}

export interface Epoch {
  id: string;
  slug: string;
  /** Простой хештег эпохи (без `#`, напр. `cyberpunk` или `newyear-2026`) для прикрепления событий и отличия. */
  hashtag: string;
  title: string;
  description: string;
  emoji: string;
  startsAt: number;
  endsAt: number | null;
  status: EpochStatus;
  priority: number;
  /** 1-2+ темы оформления, поддерживающие данную эпоху (могут накладываться друг на друга). */
  themes: SpaceTheme[];
  palette: EpochPalette;
  tags: string[];
  announcement: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface EpochParticipant {
  actorKey: string;
  characterId: string | null;
  playerId: string | null;
  name: string;
  emoji: string;
  tower: TowerAffiliation | null;
  role: string | null;
  featured: boolean;
  contributionsCount: number;
  achievementsCount: number;
  lastContributionAt: number;
  lastSummary: string;
  tags: string[];
}

export interface EpochThemeDescriptor {
  id: SpaceTheme;
  label: string;
  emoji: string;
  cssClass: string;
  effects: string[];
  tokens: Record<string, string>;
}

export interface ActiveEpochsContext {
  at: number;
  activeEpochs: Epoch[];
  combinedTitle: string;
  primaryTheme: SpaceTheme;
  overlayThemes: SpaceTheme[];
  combinedThemes: SpaceTheme[];
  themeDescriptors: EpochThemeDescriptor[];
  blendedPalette: EpochPalette;
  tags: string[];
  announcements: string[];
}

export type AchievementRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';

export interface AchievementDef {
  id: string;
  code: string;
  title: string;
  description: string;
  icon: string;
  imageUrl?: string | null;
  rarity: AchievementRarity;
  points: number;
  towerElement?: TowerAffiliation | null;
  epochId: string | null;
  project: string;
  createdAt: number;
}

export interface IssuedAchievement {
  id: string;
  achievementId: string | null;
  grantId?: string | null;
  code: string;
  title: string;
  description: string;
  icon: string;
  imageUrl?: string | null;
  rarity: AchievementRarity;
  points: number;
  actorId?: string | null;
  characterId: string | null;
  playerId: string | null;
  recipientName: string;
  issuer: string;
  sourceProject: string;
  reason: string;
  towerElement?: TowerAffiliation | null;
  epochIds: string[];
  pointId?: string | null;
  rewardId?: string | null;
  skillIds?: string[];
  location: CharacterLocation | null;
  meta?: Record<string, unknown>;
  issuedAt: number;
}

// ====================================================================
// Extracted Core: Multi-Zone Presence, Path Rewards & Achievement Grants
// ====================================================================

export interface HeroZonePresenceRecord {
  actorId: string;
  zoneId: string;
  zoneKind: 'TOWER' | 'PROJECT' | 'POINT';
  title: string;
  emoji: string;
  towerElement: TowerAffiliation | null;
  role: string | null;
  currentWorkSummary: string | null;
  activeTaskIds: string[];
  skillIds: string[];
  targetPoints: number | null;
  x: number;
  y: number;
  since: number;
  lastActiveAt: number;
  activeDays: string[];
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface PathRewardRecord {
  id: string;
  sourceRef: string | null;
  title: string;
  summary: string;
  pointId: string | null;
  zoneId: string | null;
  taskId: string | null;
  towerElement: TowerAffiliation | null;
  recipientActorIds: string[];
  recipientRoles: Record<string, 'CURATOR' | 'LEAD' | 'PARTICIPANT' | 'PERFORMER' | 'REVIEWER'>;
  ppBreakdown: import('@lemon/contracts').PathPointsBreakdown;
  perActorPP: Record<string, number>;
  skillIds: string[];
  portfolioItemIds: string[];
  economyTxRefs: Array<{
    actorId: string;
    txId: string;
    currency: string;
    amount: number;
  }>;
  achievementGrantIds: string[];
  epochIds: string[];
  issuedBy: string;
  issuedAt: number;
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface AchievementGrantRecord {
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
  recipientActorIds: string[];
  recipientNames: Record<string, string>;
  issuer: string;
  issuerActorId: string | null;
  sourceProject: string;
  reason: string;
  towerElement: TowerAffiliation | null;
  epochIds: string[];
  pointId: string | null;
  zoneId: string | null;
  rewardId: string | null;
  skillIds: string[];
  visibility: 'PUBLIC' | 'PRIVATE';
  meta?: Record<string, unknown>;
  issuedAt: number;
  isTest?: boolean;
  testSessionId?: string | null;
}

export interface GodModeXpAdjustmentRecord {
  id: string;
  actorId: string;
  xpDelta: number;
  skillIds: string[];
  towerElement: TowerAffiliation | null;
  reason: string;
  issuer: string;
  isTest: boolean;
  testSessionId: string | null;
  createdAt: number;
}

export type ChronicleCategory =
  | 'EPOCH'
  | 'ACHIEVEMENT'
  | 'CHARACTER'
  | 'TASK'
  | 'IDEA'
  | 'SIGNAL'
  | 'SYSTEM'
  | 'CUSTOM';

export interface ChronicleEvent {
  id: string;
  seq: number;
  at: number;
  sourceProject: string;
  category: ChronicleCategory;
  type: string;
  title: string;
  summary: string;
  actor: {
    playerId?: string | null;
    characterId?: string | null;
    actorId?: string | null;
    name?: string | null;
  } | null;
  baseId?: string | null;
  stationId?: string | null;
  epochIds: string[];
  tags: string[];
  meta?: Record<string, unknown>;
}
