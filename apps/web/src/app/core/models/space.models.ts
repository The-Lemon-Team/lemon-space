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

export interface CharacterView {
  id: string;
  playerId: string;
  name: string;
  emoji: string;
  color: string;
  location: string | null;
  expiredStreak: number;
  breakerOpenUntil: number | null;
  completed: number;
  busyWith: AssignmentItem | null;
  breakerOpen: boolean;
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

export interface BootstrapResponse {
  towers: Record<TowerClass, TowerSpec>;
  players: Array<{ id: string; handle: string; displayName: string }>;
  activeProfile: ProfileView | null;
  map: MapBaseCard[];
  baseDetails: Record<string, BaseDetailView>;
  hub: {
    counters: { windowMs: number; messages: number; topics: CounterRow[] };
    signals: { items: SignalItem[]; nextBefore: number | null };
  };
  combinator: {
    optimizer: {
      totalImpulsesReceived: number;
      totalImpulsesEmitted: number;
      activeRegisteredStreams: number;
    };
  };
}
