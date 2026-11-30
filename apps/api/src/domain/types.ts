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

export interface Character {
  id: string;
  playerId: string;
  name: string;
  emoji: string;
  color: string;
  /** База, где персонаж оставлен участником; null — свободно перемещается. */
  location: string | null;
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
