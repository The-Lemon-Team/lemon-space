import {
  CoreCombinatorEngine,
  FlowImpulsePacket,
  FlowImpulseType,
  FlowType,
  StreamLoadOptimizer,
  CoalesceRule,
} from '@lemon/core-combinator';
import { Observable, filter, map } from 'rxjs';
import { DomainEvent, EventType, eventBaseId } from '../domain/events';

interface Route {
  type: FlowImpulseType;
  flowType: FlowType;
  category: string;
}

/**
 * Сопоставление фактов Space → импульсам Core Combinator «как есть», без правки ядра.
 * Тип потока (FlowType) говорит, какой Flow по смыслу отвечает за факт.
 */
const ROUTES: Record<EventType, Route> = {
  PLAYER_REGISTERED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'world' },
  CHARACTER_CREATED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'world' },
  BASE_FOUNDED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'base' },
  BASE_MOVED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'base' },
  BASE_INTERESTS_SET: { type: 'CONTEXT_UPDATED', flowType: 'OBSERVER', category: 'base' },
  BASE_REACTION_SET: { type: 'CONTEXT_UPDATED', flowType: 'OBSERVER', category: 'base' },
  REACTION_FIRED: { type: 'FLOW_TRIGGER', flowType: 'OBSERVER', category: 'base' },
  SIGNAL_POSTED: { type: 'CHRONICLE_EVENT', flowType: 'OBSERVER', category: 'hub' },
  TASK_PUBLISHED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'tasks' },
  TASK_ARCHIVED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'tasks' },
  ASSIGNMENT_CLAIMED: { type: 'MUTEX_STATUS', flowType: 'MUTEX', category: 'leases' },
  ASSIGNMENT_PROGRESS: { type: 'AGENT_HEARTBEAT', flowType: 'MUTEX', category: 'leases' },
  ASSIGNMENT_SUBMITTED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'leases' },
  ASSIGNMENT_REJECTED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'leases' },
  ASSIGNMENT_VERIFIED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'leases' },
  ASSIGNMENT_RELEASED: { type: 'MUTEX_STATUS', flowType: 'MUTEX', category: 'leases' },
  ASSIGNMENT_EXPIRED: { type: 'MUTEX_STATUS', flowType: 'MUTEX', category: 'leases' },
  LEDGER_POSTED: { type: 'PROJECTION_UPDATED', flowType: 'PROJECTION', category: 'ledger' },
  PARTICIPANT_JOINED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'base' },
  PARTICIPANT_LEFT: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'base' },
  BREAKER_OPENED: { type: 'CIRCUIT_BREAKER_STATE', flowType: 'CIRCUIT_BREAKER', category: 'characters' },
  BREAKER_CLOSED: { type: 'CIRCUIT_BREAKER_STATE', flowType: 'CIRCUIT_BREAKER', category: 'characters' },
  ROTATION_STARTED: { type: 'MUTEX_STATUS', flowType: 'MUTEX', category: 'rotations' },
  ROTATION_ENDED: { type: 'MUTEX_STATUS', flowType: 'MUTEX', category: 'rotations' },
  PROJECT_CREATED: { type: 'FLOW_TRIGGER', flowType: 'FSM', category: 'projects' },
  PROJECT_STEP_DONE: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'projects' },
  PROJECT_COMPLETED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'projects' },

  STATION_NODE_UPSERTED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'stations' },
  STATION_NODE_MOVED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'stations' },
  STATION_RESIDENT_TOGGLED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'stations' },
  STATION_NOTE_ADDED: { type: 'CHRONICLE_EVENT', flowType: 'OBSERVER', category: 'stations' },
  WAYPOINT_CREATED: { type: 'FLOW_TRIGGER', flowType: 'FSM', category: 'heroic-path' },
  WAYPOINT_MOVED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  WAYPOINT_STAGE_SET: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'heroic-path' },
  WAYPOINT_APPROVAL_ADDED: { type: 'AGENT_DECISION', flowType: 'PROJECTION', category: 'heroic-path' },
  WAYPOINT_NOTE_ADDED: { type: 'CHRONICLE_EVENT', flowType: 'OBSERVER', category: 'heroic-path' },
  IDEA_TASK_ATTACHED: { type: 'TASK_STATUS_CHANGED', flowType: 'FSM', category: 'heroic-path' },
  WAYPOINT_GRADUATED_TO_STATION: { type: 'FLOW_TRIGGER', flowType: 'FSM', category: 'stations' },
  HALL_OF_FAME_RECORDED: { type: 'DAILY_DIGEST_COMMITTED', flowType: 'PROJECTION', category: 'hall-of-fame' },
  SPACE_CENTER_UPDATED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'space-center' },
  EPOCH_CREATED: { type: 'CHRONICLE_EVENT', flowType: 'CONTEXT', category: 'epochs' },
  EPOCH_UPDATED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'epochs' },
  EPOCH_ACTIVATED: { type: 'FLOW_TRIGGER', flowType: 'FSM', category: 'epochs' },
  EPOCH_ENDED: { type: 'FLOW_TRIGGER', flowType: 'FSM', category: 'epochs' },
  EPOCH_PARTICIPANT_ADDED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'epochs' },
  ACHIEVEMENT_DEFINED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'achievements' },
  ACHIEVEMENT_ISSUED: { type: 'AGENT_DECISION', flowType: 'PROJECTION', category: 'achievements' },
  ACHIEVEMENT_GRANTED: { type: 'AGENT_DECISION', flowType: 'PROJECTION', category: 'achievements' },
  HERO_ZONE_UPSERTED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  HERO_ZONE_LEFT: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  WAYPOINT_PARTICIPANT_SET: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  PATH_REWARD_ISSUED: { type: 'PROJECTION_UPDATED', flowType: 'PROJECTION', category: 'rewards' },
  HERO_LEVELED_UP: { type: 'FLOW_TRIGGER', flowType: 'PROJECTION', category: 'progression' },
  HERO_RETIRED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  HERO_RESTORED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  HERO_PURGED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'heroic-path' },
  GODMODE_XP_ADJUSTED: { type: 'PROJECTION_UPDATED', flowType: 'PROJECTION', category: 'godmode' },
  ACHIEVEMENT_REVOKED: { type: 'AGENT_DECISION', flowType: 'PROJECTION', category: 'achievements' },
  GODMODE_SESSION_REVERTED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'godmode' },
  CHARACTER_MOVED: { type: 'CONTEXT_UPDATED', flowType: 'CONTEXT', category: 'characters' },
  CHRONICLE_EVENT_RECORDED: { type: 'CHRONICLE_EVENT', flowType: 'OBSERVER', category: 'chronicle' },
};

export function eventCategory(type: EventType): string {
  return ROUTES[type]?.category ?? 'world';
}

const ALL_IMPULSE_TYPES: FlowImpulseType[] = [
  'MUTEX_STATUS',
  'CONTEXT_UPDATED',
  'TIMER_TICK',
  'CIRCUIT_BREAKER_STATE',
  'BATCH_FLUSH',
  'PROJECTION_UPDATED',
  'FLOW_TRIGGER',
  'CHRONICLE_EVENT',
  'AGENT_SESSION_INIT',
  'AGENT_HEARTBEAT',
  'AGENT_DECISION',
  'DAILY_DIGEST_COMMITTED',
  'TASK_STATUS_CHANGED',
];

/**
 * Каждое событие мира — отдельный факт, поэтому коалесинг ядра отключаем:
 * иначе impulse'ы одного flowId+type склеились бы и счётчики врали бы.
 */
function noCoalesceRules(): Record<FlowImpulseType, CoalesceRule> {
  return Object.fromEntries(ALL_IMPULSE_TYPES.map((t) => [t, { windowMs: 0, ephemeral: false }])) as Record<
    FlowImpulseType,
    CoalesceRule
  >;
}

export interface TickPayload {
  tick: number;
}

/**
 * Шина Space = CoreCombinatorEngine + упорядоченная доставка.
 * Все flows подписываются на `events$()` / `ticks$()`.
 */
export class SpaceBus {
  readonly engine = new CoreCombinatorEngine({ optimizer: new StreamLoadOptimizer(noCoalesceRules()) });
  private readonly known = new Set<string>();
  private readonly queue: FlowImpulsePacket[] = [];
  private draining = false;
  private counter = 0;

  /** Событие ставится в очередь: вложенные коммиты flows не обгоняют подписчиков предыдущего события. */
  publish(ev: DomainEvent): void {
    const route = ROUTES[ev.type];
    const baseId = eventBaseId(ev);
    const flowId = baseId ? `${route.category}:${baseId}` : route.category;
    this.ensureStream(flowId, route.flowType, baseId);
    this.enqueue({
      id: `ev-${ev.seq}`,
      type: route.type,
      folderId: baseId,
      flowId,
      flowName: flowId,
      flowType: route.flowType,
      timestamp: new Date(ev.at).toISOString(),
      persistence: 'DURABLE',
      payload: { event: ev },
    });
  }

  publishTick(now: number): void {
    this.ensureStream('timer', 'TIMER', null);
    this.enqueue({
      id: `tick-${++this.counter}`,
      type: 'TIMER_TICK',
      folderId: null,
      flowId: 'timer',
      flowName: 'timer',
      flowType: 'TIMER',
      timestamp: new Date(now).toISOString(),
      persistence: 'EPHEMERAL',
      payload: { tick: now },
    });
  }

  events$(...types: EventType[]): Observable<DomainEvent> {
    return this.engine.stream$().pipe(
      filter((p) => p.type !== 'TIMER_TICK'),
      map((p) => (p.payload as { event: DomainEvent }).event),
      filter((ev) => types.length === 0 || types.includes(ev.type)),
    );
  }

  ticks$(): Observable<number> {
    return this.engine.stream$({ impulseType: 'TIMER_TICK' }).pipe(map((p) => (p.payload as unknown as TickPayload).tick));
  }

  metrics() {
    return {
      optimizer: this.engine.getOptimizationMetrics(),
      streams: this.engine.getAllStreamStats(),
    };
  }

  private ensureStream(id: string, flowType: FlowType, folderId: string | null): void {
    if (this.known.has(id)) return;
    this.known.add(id);
    this.engine.registerStream({
      id,
      name: id,
      flowType,
      folderId,
      persistenceTier: flowType === 'TIMER' ? 'EPHEMERAL' : 'DURABLE',
    });
  }

  private enqueue(packet: FlowImpulsePacket): void {
    this.queue.push(packet);
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        this.engine.emit(this.queue.shift()!);
      }
    } finally {
      this.draining = false;
    }
  }
}
