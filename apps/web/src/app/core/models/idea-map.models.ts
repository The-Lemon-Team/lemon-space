import { TaskTrackerAccountView, TaskView } from '@lemon/tasks-sdk';

export type SpaceTheme = 'cosmos' | 'jungle' | 'newyear' | 'cyberpunk';
export type IdeaMapMode = 'stations' | 'heroic';
export type StationKind = 'emitter' | 'tower' | 'project';
export type WaypointStage = 'idea' | 'active' | 'review' | 'done' | 'rest';
export type TowerAffiliation = 'GENESIS' | 'EARTH' | 'WATER' | 'FIRE' | 'AIR';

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
  rationale: string;
  curatorActorId: string | null;
  curatorName: string;
  approvals: WaypointApproval[];
  tasksBoardId: string | null;
  attachedTaskIds: string[];
  lemonBoardsSlug: string | null;
  localNotes: IdeaBoardNote[];
  promotedStationId: string | null;
  archivedInHallOfFame: boolean;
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

export interface IdeaMapSnapshotResponse {
  world: {
    stations: StationNode[];
    waypoints: HeroicWaypoint[];
    hallOfFame: HallOfFameRecord[];
    spaceCenter: SpaceCenterState;
  };
  towers: any[];
  tasks: any[];
  taskAccounts: TaskTrackerAccountView[];
  upstreams: {
    tasks: { connected: boolean; baseUrl: string };
    heroes: { connected: boolean; baseUrl: string };
    boards: { connected: boolean; baseUrl: string };
  };
}

export interface IdeaTargetDetailsResponse {
  targetKind: 'station' | 'waypoint';
  target: StationNode | HeroicWaypoint;
  tasks: any[];
  accounts: TaskTrackerAccountView[];
  notes: IdeaBoardNote[];
  boardsConnected: boolean;
  tasksConnected: boolean;
  heroesTower: Record<string, any> | null;
  heroesAssets: Array<{ id: string; title: string; icon?: string; description?: string; imageUrl?: string }>;
  heroesAchievements: Array<{ id: string; title: string; description?: string; points?: number }>;
  heroesConnected: boolean;
}

export interface StageMeta {
  label: string;
  icon: string;
  ring: string;
  badgeBg: string;
  text: string;
}

export const STAGE_META: Record<WaypointStage, StageMeta> = {
  idea: {
    label: 'Идея',
    icon: '💡',
    ring: '#a78bfa',
    badgeBg: 'rgba(167, 139, 250, 0.16)',
    text: '#c4b5fd',
  },
  active: {
    label: 'В работе',
    icon: '🔥',
    ring: '#fbbf24',
    badgeBg: 'rgba(251, 191, 36, 0.16)',
    text: '#fde68a',
  },
  review: {
    label: 'Приёмка',
    icon: '🔍',
    ring: '#fb923c',
    badgeBg: 'rgba(251, 146, 60, 0.18)',
    text: '#fed7aa',
  },
  done: {
    label: 'Готово',
    icon: '✅',
    ring: '#4ade80',
    badgeBg: 'rgba(74, 222, 128, 0.16)',
    text: '#bbf7d0',
  },
  rest: {
    label: 'Пауза',
    icon: '💤',
    ring: '#94a3b8',
    badgeBg: 'rgba(148, 163, 184, 0.16)',
    text: '#cbd5e1',
  },
};

export const TOWER_LABELS: Record<TowerAffiliation, { label: string; emoji: string; badgeClass: string }> = {
  GENESIS: { label: 'Эмитент', emoji: '🏛️', badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35' },
  EARTH: { label: 'Земля', emoji: '🜃', badgeClass: 'bg-lime-500/15 text-lime-200 border-lime-400/35' },
  WATER: { label: 'Вода', emoji: '🜄', badgeClass: 'bg-blue-500/15 text-blue-200 border-blue-400/35' },
  FIRE: { label: 'Огонь', emoji: '🜂', badgeClass: 'bg-orange-500/15 text-orange-200 border-orange-400/35' },
  AIR: { label: 'Воздух', emoji: '🜁', badgeClass: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/35' },
};

export const ECOSYSTEM_HEROES: Array<{
  actorId: string;
  name: string;
  emoji: string;
  towerElement: TowerAffiliation;
  role: string;
}> = [
  { actorId: 'limony', name: 'Лимоний', emoji: '🍋', towerElement: 'GENESIS', role: 'Командор Эмитента' },
  { actorId: 'aera', name: 'Аэра', emoji: '🌬️', towerElement: 'AIR', role: 'Хранитель Воздуха' },
  { actorId: 'flint', name: 'Кремень', emoji: '🪨', towerElement: 'EARTH', role: 'Архитектор Земли' },
  { actorId: 'aqua', name: 'Аква', emoji: '💧', towerElement: 'WATER', role: 'Оператор Воды' },
  { actorId: 'iskra', name: 'Искра', emoji: '🔥', towerElement: 'FIRE', role: 'Мастер Огня' },
  { actorId: 'zephyr', name: 'Зефир', emoji: '🕊️', towerElement: 'AIR', role: 'Навигатор Хроник' },
];

export function normalizeTaskView(raw: any): TaskView {
  const now = new Date().toISOString();
  return {
    id: String(raw.id ?? `task-${Math.random().toString(36).slice(2, 8)}`),
    boardId: String(raw.boardId ?? 'board-tower-genesis'),
    key: String(raw.key ?? 'GEN'),
    title: String(raw.title ?? 'Задача станции'),
    description: raw.description ?? null,
    status: String(raw.status ?? 'TODO'),
    priority: raw.priority ?? 'MEDIUM',
    taskKind: raw.taskKind ?? 'TASK',
    reporterAccountId: raw.reporterAccountId ?? null,
    performers: Array.isArray(raw.performers) ? raw.performers : [],
    todoItems: Array.isArray(raw.todoItems)
      ? raw.todoItems.map((it: any) => ({
          id: String(it.id),
          title: String(it.title ?? it.text ?? ''),
          completed: Boolean(it.completed ?? it.done),
          order: Number(it.order ?? 0),
          completedAt: it.completedAt ?? null,
        }))
      : [],
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    mediaAttachments: Array.isArray(raw.mediaAttachments) ? raw.mediaAttachments : [],
    links: Array.isArray(raw.links) ? raw.links : [],
    commentsCount: Number(raw.commentsCount ?? 0),
    lemonCoreFlowId: raw.lemonCoreFlowId ?? null,
    lemonCoreFlowType: raw.lemonCoreFlowType ?? null,
    lemonCoreFlowStatus: raw.lemonCoreFlowStatus ?? null,
    seasonsNoteId: raw.seasonsNoteId ?? null,
    seasonsFeedSlug: raw.seasonsFeedSlug ?? null,
    timelineBoardId: raw.timelineBoardId ?? null,
    timelineNoteId: raw.timelineNoteId ?? null,
    towerElement: raw.towerElement ?? null,
    dueDate: raw.dueDate ?? null,
    position: Number(raw.position ?? 0),
    createdAt: String(raw.createdAt ?? now),
    updatedAt: String(raw.updatedAt ?? now),
    completedAt: raw.completedAt ?? null,
  };
}
