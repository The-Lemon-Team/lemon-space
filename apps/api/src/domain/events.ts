import {
  AchievementDef,
  AchievementGrantRecord,
  Actor,
  Assignment,
  CharacterLocation,
  ChronicleEvent,
  Epoch,
  GodModeXpAdjustmentRecord,
  HallOfFameRecord,
  HeroZonePresenceRecord,
  HeroicWaypoint,
  IdeaBoardNote,
  IssuedAchievement,
  LedgerEntry,
  ParticipantSource,
  PathRewardRecord,
  Project,
  Signal,
  SpaceCenterState,
  StationNode,
  StationResident,
  Task,
  TaskDraft,
  TowerClass,
  WaypointApproval,
  WaypointStage,
} from './types';

export interface AssignmentRef {
  assignmentId: string;
  taskId: string;
  baseId: string;
  playerId: string;
  characterId: string;
}

/** Все факты мира. Состояние = свёртка журнала (event sourcing). */
export interface EventMap {
  PLAYER_REGISTERED: { playerId: string; handle: string; displayName: string };
  CHARACTER_CREATED: { characterId: string; playerId: string; name: string; emoji: string; color: string };

  BASE_FOUNDED: {
    baseId: string;
    tower: TowerClass;
    name: string;
    description: string;
    x: number;
    y: number;
    interests: string[];
  };
  BASE_MOVED: { baseId: string; x: number; y: number };
  BASE_INTERESTS_SET: { baseId: string; interests: string[] };
  BASE_REACTION_SET: {
    baseId: string;
    reaction: { id: string; topic: string; template: TaskDraft; cooldownMs: number };
  };
  REACTION_FIRED: { baseId: string; reactionId: string };

  SIGNAL_POSTED: { signal: Omit<Signal, 'seq' | 'at'> };

  TASK_PUBLISHED: { task: Task };
  TASK_ARCHIVED: { taskId: string; baseId: string; reason: string };

  ASSIGNMENT_CLAIMED: { assignment: Assignment };
  ASSIGNMENT_PROGRESS: AssignmentRef & { note: string | null; leaseUntil: number };
  ASSIGNMENT_SUBMITTED: AssignmentRef & { note: string | null; stay: boolean };
  ASSIGNMENT_REJECTED: AssignmentRef & { reason: string | null; leaseUntil: number; reviewerId: string };
  ASSIGNMENT_VERIFIED: AssignmentRef & { reviewerId: string };
  ASSIGNMENT_RELEASED: AssignmentRef;
  ASSIGNMENT_EXPIRED: AssignmentRef;

  LEDGER_POSTED: { entry: Omit<LedgerEntry, 'at'> };

  PARTICIPANT_JOINED: { baseId: string; characterId: string; source: ParticipantSource; ref?: string };
  PARTICIPANT_LEFT: { baseId: string; characterId: string; reason: string };

  BREAKER_OPENED: { characterId: string; until: number; streak: number };
  BREAKER_CLOSED: { characterId: string };

  ROTATION_STARTED: { rotationId: string; baseId: string; title: string; endsAt: number | null };
  ROTATION_ENDED: { rotationId: string; baseId: string; reason: string };

  PROJECT_CREATED: { project: Project };
  PROJECT_STEP_DONE: { projectId: string; stepId: string; baseId: string };
  PROJECT_COMPLETED: { projectId: string; baseId: string };

  STATION_NODE_UPSERTED: { station: StationNode };
  STATION_NODE_MOVED: { stationId: string; x: number; y: number };
  STATION_RESIDENT_TOGGLED: {
    stationId: string;
    resident: StationResident;
    action: 'JOIN' | 'LEAVE';
  };
  STATION_NOTE_ADDED: { stationId: string; note: IdeaBoardNote };
  WAYPOINT_CREATED: { waypoint: HeroicWaypoint };
  WAYPOINT_MOVED: { waypointId: string; x: number; y: number };
  WAYPOINT_STAGE_SET: { waypointId: string; stage: WaypointStage };
  WAYPOINT_APPROVAL_ADDED: { waypointId: string; approval: WaypointApproval };
  WAYPOINT_NOTE_ADDED: { waypointId: string; note: IdeaBoardNote };
  IDEA_TASK_ATTACHED: {
    targetKind: 'station' | 'waypoint';
    targetId: string;
    taskId: string;
  };
  WAYPOINT_GRADUATED_TO_STATION: { waypointId: string; station: StationNode };
  HALL_OF_FAME_RECORDED: { record: HallOfFameRecord; nextEpochTitle?: string };
  SPACE_CENTER_UPDATED: Partial<SpaceCenterState>;

  EPOCH_CREATED: { epoch: Epoch };
  EPOCH_UPDATED: { epochId: string; patch: Partial<Omit<Epoch, 'id' | 'createdAt'>> };
  EPOCH_ACTIVATED: { epochId: string };
  EPOCH_ENDED: { epochId: string; reason?: string };
  EPOCH_PARTICIPANT_ADDED: {
    epochId: string;
    characterId?: string | null;
    playerId?: string | null;
    actorId?: string | null;
    name: string;
    emoji?: string;
    role?: string | null;
    note?: string | null;
  };

  ACHIEVEMENT_DEFINED: { definition: AchievementDef };
  ACHIEVEMENT_ISSUED: { achievement: IssuedAchievement };
  ACHIEVEMENT_GRANTED: { grant: AchievementGrantRecord };

  HERO_ZONE_UPSERTED: { actorId: string; zone: HeroZonePresenceRecord };
  HERO_ZONE_LEFT: { actorId: string; zoneId: string };
  WAYPOINT_PARTICIPANT_SET: { waypointId: string; actorId: string; action: 'JOIN' | 'LEAVE' };
  PATH_REWARD_ISSUED: { reward: PathRewardRecord };
  HERO_LEVELED_UP: {
    actorId: string;
    prevLevel: number;
    newLevel: number;
    totalXp: number;
    triggerKind: 'PATH_REWARD' | 'ACHIEVEMENT' | 'GODMODE_XP';
    triggerId: string;
    triggerTitle: string;
  };
  HERO_RETIRED: { actorId: string; reason?: string | null };
  HERO_RESTORED: { actorId: string };
  HERO_PURGED: { actorId: string; reason?: string | null };

  GODMODE_XP_ADJUSTED: { adjustment: GodModeXpAdjustmentRecord };
  ACHIEVEMENT_REVOKED: {
    grantId?: string;
    actorId?: string;
    code?: string;
    reason?: string | null;
    revokedBy?: string;
  };
  GODMODE_SESSION_REVERTED: {
    sessionId: string;
    reason?: string | null;
    revertedBy?: string;
  };

  CHARACTER_MOVED: {
    characterId: string;
    playerId: string;
    location: CharacterLocation;
    note?: string | null;
  };

  CHRONICLE_EVENT_RECORDED: { event: Omit<ChronicleEvent, 'seq' | 'at'> };
}

export type EventType = keyof EventMap;

export type AnyDomainEvent = {
  [T in EventType]: { seq: number; at: number; type: T; data: EventMap[T] };
}[EventType];

export type DomainEvent<K extends EventType = EventType> = Extract<AnyDomainEvent, { type: K }>;

export type NewEvent<K extends EventType = EventType> = Extract<
  { [T in EventType]: { type: T; data: EventMap[T] } }[EventType],
  { type: K }
>;

export function isType<K extends EventType>(ev: DomainEvent, ...types: K[]): ev is DomainEvent<K> {
  return (types as EventType[]).includes(ev.type);
}

export function eventActor(ev: DomainEvent): Actor | null {
  switch (ev.type) {
    case 'SIGNAL_POSTED':
      return ev.data.signal.actor;
    case 'ASSIGNMENT_CLAIMED':
      return { playerId: ev.data.assignment.playerId, characterId: ev.data.assignment.characterId };
    case 'ASSIGNMENT_PROGRESS':
    case 'ASSIGNMENT_SUBMITTED':
    case 'ASSIGNMENT_REJECTED':
    case 'ASSIGNMENT_VERIFIED':
    case 'ASSIGNMENT_RELEASED':
    case 'ASSIGNMENT_EXPIRED':
      return { playerId: ev.data.playerId, characterId: ev.data.characterId };
    case 'CHARACTER_MOVED':
      return { playerId: ev.data.playerId, characterId: ev.data.characterId };
    case 'ACHIEVEMENT_ISSUED':
      if (ev.data.achievement.playerId) {
        return {
          playerId: ev.data.achievement.playerId,
          characterId: ev.data.achievement.characterId,
        };
      }
      return null;
    case 'CHRONICLE_EVENT_RECORDED':
      if (ev.data.event.actor?.playerId) {
        return {
          playerId: ev.data.event.actor.playerId,
          characterId: ev.data.event.actor.characterId ?? null,
        };
      }
      return null;
    default:
      return null;
  }
}

/** Базa, к которой относится событие (для «учёта базы» и folderId пакета). */
export function eventBaseId(ev: DomainEvent): string | null {
  const d = ev.data as Record<string, any>;
  if (typeof d.baseId === 'string') return d.baseId;
  if (d.task?.baseId) return d.task.baseId;
  if (d.assignment?.baseId) return d.assignment.baseId;
  if (d.signal?.baseId) return d.signal.baseId;
  if (d.project?.baseId) return d.project.baseId;
  if (d.location?.baseId) return d.location.baseId;
  if (d.achievement?.location?.baseId) return d.achievement.location.baseId;
  if (d.event?.baseId) return d.event.baseId;
  return null;
}
