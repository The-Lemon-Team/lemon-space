import { SpaceTheme } from './idea-map.models';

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

export interface TaskItem {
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
  occupied?: number;
  createdAt: number;
}

export interface AssignmentItem {
  id: string;
  taskId: string;
  baseId: string;
  playerId: string;
  characterId: string;
  status: 'ACTIVE' | 'SUBMITTED' | 'VERIFIED' | 'RELEASED' | 'EXPIRED';
  claimedAt: number;
  leaseUntil: number;
  lastProgressAt: number;
  submittedAt: number | null;
  resolvedAt: number | null;
  stay: boolean;
  dayKey: string;
  notes: Array<{ at: number; text: string }>;
}

export interface CharacterLocation {
  kind: 'ORBIT' | 'BASE' | 'STATION';
  baseId: string | null;
  stationId: string | null;
  label: string;
  emoji: string;
  tower: string | null;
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

export interface CharacterView {
  id: string;
  playerId: string;
  name: string;
  emoji: string;
  color: string;
  location: string | null;
  mapLocation: CharacterLocation;
  lastAction: CharacterActionEntry | null;
  status: 'RESTING' | 'WORKING' | 'STATIONED' | 'IDLE';
  expiredStreak: number;
  breakerOpenUntil: number | null;
  completed: number;
  busyWith: AssignmentItem | null;
  breakerOpen: boolean;
  recentActions?: CharacterActionEntry[];
  achievementsCount?: number;
}

export interface WalletEntry {
  code: string;
  amount: number;
  tower: TowerClass | null;
}

export interface HistoryEntry {
  at: number;
  seq: number;
  type: string;
  summary: string;
  characterId?: string | null;
  baseId?: string | null;
}

export interface ProfileView {
  player: { id: string; handle: string; displayName: string; createdAt: number };
  wallet: WalletEntry[];
  characters: CharacterView[];
  stats: { completed: number; active: number; expired: number; released: number };
  activeAssignments: AssignmentItem[];
  history: HistoryEntry[];
}

export interface MapBaseCard {
  id: string;
  tower: TowerClass;
  towerName: string;
  emoji: string;
  currency: { code: string; name: string; symbol: string };
  theme: { primary: string; secondary: string };
  name: string;
  x: number;
  y: number;
  interests: string[];
  openTasks: number;
  orders: number;
  repeatables: number;
  activeWorkers: number;
  participants: number;
  rotation: string | null;
  topTopics: Array<{ topic: string; count: number }>;
}

export interface CounterRow {
  key: string;
  current: number;
  baseline: number;
  growth: number;
}

export interface ProjectStepView {
  id: string;
  key: string;
  title: string;
  dependsOn: string[];
  completionsRequired: number;
  status: 'LOCKED' | 'OPEN' | 'DONE';
  taskId: string | null;
}

export interface ProjectView {
  id: string;
  baseId: string;
  title: string;
  steps: ProjectStepView[];
  status: 'ACTIVE' | 'DONE';
  createdAt: number;
}

export interface BaseDetailView {
  base: {
    id: string;
    tower: TowerClass;
    name: string;
    description: string;
    x: number;
    y: number;
    interests: string[];
    reactions: Array<{
      id: string;
      topic: string;
      template: { title: string; kind: TaskKind; reward: number };
      cooldownMs: number;
      lastFiredAt: number | null;
    }>;
    activeRotationId: string | null;
  };
  tower: TowerSpec;
  tasks: { open: TaskItem[]; closed: TaskItem[] };
  rotations: Array<{
    id: string;
    baseId: string;
    title: string;
    taskIds: string[];
    startedAt: number;
    endsAt: number | null;
    endedAt: number | null;
    endReason: string | null;
  }>;
  participants: Array<{
    baseId: string;
    characterId: string;
    source: 'QUEST' | 'AGENT' | 'HIRED';
    since: number;
    character?: { id: string; name: string; emoji: string; color: string };
  }>;
  projects: ProjectView[];
  counters: { topics: CounterRow[]; events: CounterRow[] };
}

export interface SignalItem {
  id: string;
  seq: number;
  at: number;
  kind: 'MESSAGE' | 'EVENT' | 'ANOMALY';
  text: string;
  topics: string[];
  actor: { playerId: string; characterId?: string | null } | null;
  baseId: string | null;
  meta?: Record<string, unknown>;
}

export type EpochStatus = 'SCHEDULED' | 'ACTIVE' | 'ENDED';

export interface EpochPalette {
  primary: string;
  secondary: string;
  accent: string;
  glow: string;
}

export interface EpochView {
  id: string;
  slug: string;
  hashtag: string;
  title: string;
  description: string;
  emoji: string;
  startsAt: number;
  endsAt: number | null;
  status: EpochStatus;
  priority: number;
  themes: SpaceTheme[];
  palette: EpochPalette;
  tags: string[];
  announcement: string;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface EpochParticipantView {
  actorKey: string;
  characterId: string | null;
  playerId: string | null;
  name: string;
  emoji: string;
  tower: string | null;
  role: string | null;
  featured: boolean;
  contributionsCount: number;
  achievementsCount: number;
  lastContributionAt: number;
  lastSummary: string;
  tags: string[];
}

export interface EpochFeedItemView extends ChronicleEventView {
  attachedByHashtag?: boolean;
}

export interface EpochDetailView {
  epoch: EpochView;
  themeDescriptors: EpochThemeDescriptor[];
  summary: {
    totalFeed: number;
    hashtagAttachedCount: number;
    achievementsCount: number;
    tasksCount: number;
    participantsCount: number;
  };
  feed: EpochFeedItemView[];
  achievements: IssuedAchievementView[];
  tasks: Array<TaskItem & { baseName?: string }>;
  participants: EpochParticipantView[];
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
  activeEpochs: EpochView[];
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

export interface AchievementDefView {
  id: string;
  code: string;
  title: string;
  description: string;
  icon: string;
  rarity: AchievementRarity;
  points: number;
  epochId: string | null;
  project: string;
  createdAt: number;
}

export interface IssuedAchievementView {
  id: string;
  achievementId: string | null;
  code: string;
  title: string;
  description: string;
  icon: string;
  rarity: AchievementRarity;
  points: number;
  characterId: string | null;
  playerId: string | null;
  recipientName: string;
  issuer: string;
  sourceProject: string;
  reason: string;
  epochIds: string[];
  location: CharacterLocation | null;
  issuedAt: number;
}

export interface ChronicleEventView {
  id: string;
  seq: number;
  at: number;
  sourceProject: string;
  category: string;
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
}

export interface CharacterPresenceView {
  character: CharacterView;
  status: 'RESTING' | 'WORKING' | 'STATIONED' | 'IDLE';
  location: CharacterLocation;
  activeAssignment: (AssignmentItem & { taskTitle: string; baseName: string }) | null;
  recentActions: CharacterActionEntry[];
  achievements: IssuedAchievementView[];
  path: CharacterPathNode[];
}

export interface BootstrapResponse {
  towers: Record<TowerClass, TowerSpec>;
  players: Array<{ id: string; handle: string; displayName: string }>;
  activeProfile: ProfileView | null;
  characters: CharacterView[];
  map: MapBaseCard[];
  baseDetails: Record<string, BaseDetailView>;
  hub: {
    counters: { windowMs: number; messages: number; topics: CounterRow[] };
    signals: { items: SignalItem[]; nextBefore: number | null };
  };
  epochs: EpochView[];
  epochsContext: ActiveEpochsContext;
  themes: EpochThemeDescriptor[];
  achievements: {
    definitions: AchievementDefView[];
    issued: IssuedAchievementView[];
  };
  chronicle: {
    items: ChronicleEventView[];
    nextBefore: number | null;
    activeEpochs: EpochView[];
  };
  combinator: {
    optimizer: {
      totalImpulsesReceived: number;
      totalImpulsesEmitted: number;
      activeRegisteredStreams: number;
    };
  };
}
