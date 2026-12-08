import { DomainEvent, eventActor } from './events';
import {
  Assignment,
  Character,
  HallOfFameRecord,
  HeroicWaypoint,
  HistoryEntry,
  LedgerEntry,
  Participant,
  Player,
  Project,
  Rotation,
  Signal,
  SpaceBase,
  SpaceCenterState,
  StationNode,
  Task,
} from './types';

const HISTORY_LIMIT = 500;
const OCCUPYING = new Set(['ACTIVE', 'SUBMITTED']);

/**
 * Состояние мира — чистая свёртка журнала событий.
 * Никаких побочных эффектов: реакции живут во flows (см. ../flows).
 */
export class World {
  readonly players = new Map<string, Player>();
  readonly characters = new Map<string, Character>();
  readonly bases = new Map<string, SpaceBase>();
  readonly tasks = new Map<string, Task>();
  readonly assignments = new Map<string, Assignment>();
  readonly rotations = new Map<string, Rotation>();
  readonly projects = new Map<string, Project>();
  readonly stationNodes = new Map<string, StationNode>();
  readonly waypoints = new Map<string, HeroicWaypoint>();
  readonly hallOfFame: HallOfFameRecord[] = [];
  spaceCenter: SpaceCenterState = {
    epochTitle: 'Эпоха 3: Орбита Идей & Башни',
    epochNumber: 3,
    theme: 'cosmos',
    radioStation: 'Лимонное Радио · Lo-Fi Orbit',
    radioPlaying: false,
    announcement: 'Открыт набор на станции GEN-26, feed-watchers и lemon-seasons!',
    updatedAt: 0,
  };
  participants: Participant[] = [];
  readonly signals: Signal[] = [];
  readonly ledger: LedgerEntry[] = [];
  readonly balances = new Map<string, Map<string, number>>();
  readonly history = new Map<string, HistoryEntry[]>();
  lastSeq = 0;

  private readonly byTask = new Map<string, Assignment[]>();
  private readonly activeByCharacter = new Map<string, string>();

  // ---- запросы (read-only) ----

  assignmentsOfTask(taskId: string): Assignment[] {
    return this.byTask.get(taskId) ?? [];
  }

  occupancy(taskId: string): number {
    return this.assignmentsOfTask(taskId).filter((a) => OCCUPYING.has(a.status)).length;
  }

  activeAssignmentOf(characterId: string): Assignment | null {
    const id = this.activeByCharacter.get(characterId);
    return id ? (this.assignments.get(id) ?? null) : null;
  }

  balance(account: string, currency: string): number {
    return this.balances.get(account)?.get(currency) ?? 0;
  }

  walletOf(account: string): Record<string, number> {
    return Object.fromEntries(this.balances.get(account) ?? []);
  }

  participantsOf(baseId: string): Participant[] {
    return this.participants.filter((p) => p.baseId === baseId);
  }

  // ---- свёртка ----

  apply(ev: DomainEvent): void {
    this.lastSeq = ev.seq;
    this.reduce(ev);
    this.record(ev);
  }

  private reduce(ev: DomainEvent): void {
    switch (ev.type) {
      case 'PLAYER_REGISTERED':
        this.players.set(ev.data.playerId, {
          id: ev.data.playerId,
          handle: ev.data.handle,
          displayName: ev.data.displayName,
          createdAt: ev.at,
        });
        return;
      case 'CHARACTER_CREATED':
        this.characters.set(ev.data.characterId, {
          id: ev.data.characterId,
          playerId: ev.data.playerId,
          name: ev.data.name,
          emoji: ev.data.emoji,
          color: ev.data.color,
          location: null,
          expiredStreak: 0,
          breakerOpenUntil: null,
          completed: 0,
          createdAt: ev.at,
        });
        return;
      case 'BASE_FOUNDED':
        this.bases.set(ev.data.baseId, {
          id: ev.data.baseId,
          tower: ev.data.tower,
          name: ev.data.name,
          description: ev.data.description,
          x: ev.data.x,
          y: ev.data.y,
          interests: [...ev.data.interests],
          reactions: [],
          activeRotationId: null,
          createdAt: ev.at,
        });
        return;
      case 'BASE_MOVED': {
        const b = this.bases.get(ev.data.baseId);
        if (b) {
          b.x = ev.data.x;
          b.y = ev.data.y;
        }
        return;
      }
      case 'BASE_INTERESTS_SET': {
        const b = this.bases.get(ev.data.baseId);
        if (b) b.interests = [...ev.data.interests];
        return;
      }
      case 'BASE_REACTION_SET': {
        const b = this.bases.get(ev.data.baseId);
        if (!b) return;
        const r = ev.data.reaction;
        const existing = b.reactions.find((x) => x.id === r.id);
        if (existing) {
          existing.topic = r.topic;
          existing.template = r.template;
          existing.cooldownMs = r.cooldownMs;
        } else {
          b.reactions.push({ ...r, lastFiredAt: null });
        }
        return;
      }
      case 'REACTION_FIRED': {
        const r = this.bases.get(ev.data.baseId)?.reactions.find((x) => x.id === ev.data.reactionId);
        if (r) r.lastFiredAt = ev.at;
        return;
      }
      case 'SIGNAL_POSTED':
        this.signals.push({ ...ev.data.signal, seq: ev.seq, at: ev.at });
        return;
      case 'TASK_PUBLISHED': {
        const t = ev.data.task;
        this.tasks.set(t.id, { ...t, tags: [...t.tags] });
        if (t.rotationId) this.rotations.get(t.rotationId)?.taskIds.push(t.id);
        if (t.projectId && t.projectStepId) {
          const step = this.projects.get(t.projectId)?.steps.find((s) => s.id === t.projectStepId);
          if (step) {
            step.status = 'OPEN';
            step.taskId = t.id;
          }
        }
        return;
      }
      case 'TASK_ARCHIVED': {
        const t = this.tasks.get(ev.data.taskId);
        if (t && t.status === 'OPEN') t.status = 'ARCHIVED';
        return;
      }
      case 'ASSIGNMENT_CLAIMED': {
        const a = { ...ev.data.assignment, notes: [...ev.data.assignment.notes] };
        this.assignments.set(a.id, a);
        const list = this.byTask.get(a.taskId) ?? [];
        list.push(a);
        this.byTask.set(a.taskId, list);
        this.activeByCharacter.set(a.characterId, a.id);
        return;
      }
      case 'ASSIGNMENT_PROGRESS': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (!a) return;
        a.leaseUntil = ev.data.leaseUntil;
        a.lastProgressAt = ev.at;
        if (ev.data.note) a.notes.push({ at: ev.at, text: ev.data.note });
        return;
      }
      case 'ASSIGNMENT_SUBMITTED': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (!a) return;
        a.status = 'SUBMITTED';
        a.submittedAt = ev.at;
        a.stay = ev.data.stay;
        if (ev.data.note) a.notes.push({ at: ev.at, text: ev.data.note });
        return;
      }
      case 'ASSIGNMENT_REJECTED': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (!a) return;
        a.status = 'ACTIVE';
        a.submittedAt = null;
        a.leaseUntil = ev.data.leaseUntil;
        if (ev.data.reason) a.notes.push({ at: ev.at, text: `Отклонено: ${ev.data.reason}` });
        return;
      }
      case 'ASSIGNMENT_VERIFIED': {
        const a = this.assignments.get(ev.data.assignmentId);
        const t = this.tasks.get(ev.data.taskId);
        if (a) this.resolve(a, 'VERIFIED', ev.at);
        if (t) {
          t.completedCount += 1;
          if (t.kind === 'ORDER' && t.slots !== null && t.completedCount >= t.slots) t.status = 'DONE';
        }
        const c = this.characters.get(ev.data.characterId);
        if (c) {
          c.completed += 1;
          c.expiredStreak = 0;
        }
        return;
      }
      case 'ASSIGNMENT_RELEASED': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (a) this.resolve(a, 'RELEASED', ev.at);
        return;
      }
      case 'ASSIGNMENT_EXPIRED': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (a) this.resolve(a, 'EXPIRED', ev.at);
        const c = this.characters.get(ev.data.characterId);
        if (c) c.expiredStreak += 1;
        return;
      }
      case 'LEDGER_POSTED': {
        const e = { ...ev.data.entry, at: ev.at };
        this.ledger.push(e);
        this.adjust(e.from, e.currency, -e.amount);
        this.adjust(e.to, e.currency, e.amount);
        return;
      }
      case 'PARTICIPANT_JOINED': {
        this.participants = this.participants.filter((p) => p.characterId !== ev.data.characterId);
        this.participants.push({
          baseId: ev.data.baseId,
          characterId: ev.data.characterId,
          source: ev.data.source,
          since: ev.at,
          ref: ev.data.ref,
        });
        const c = this.characters.get(ev.data.characterId);
        if (c) c.location = ev.data.baseId;
        return;
      }
      case 'PARTICIPANT_LEFT': {
        this.participants = this.participants.filter(
          (p) => !(p.characterId === ev.data.characterId && p.baseId === ev.data.baseId),
        );
        const c = this.characters.get(ev.data.characterId);
        if (c && c.location === ev.data.baseId) c.location = null;
        return;
      }
      case 'BREAKER_OPENED': {
        const c = this.characters.get(ev.data.characterId);
        if (c) c.breakerOpenUntil = ev.data.until;
        return;
      }
      case 'BREAKER_CLOSED': {
        const c = this.characters.get(ev.data.characterId);
        if (c) {
          c.breakerOpenUntil = null;
          c.expiredStreak = 0;
        }
        return;
      }
      case 'ROTATION_STARTED': {
        this.rotations.set(ev.data.rotationId, {
          id: ev.data.rotationId,
          baseId: ev.data.baseId,
          title: ev.data.title,
          taskIds: [],
          startedAt: ev.at,
          endsAt: ev.data.endsAt,
          endedAt: null,
          endReason: null,
        });
        const b = this.bases.get(ev.data.baseId);
        if (b) b.activeRotationId = ev.data.rotationId;
        return;
      }
      case 'ROTATION_ENDED': {
        const r = this.rotations.get(ev.data.rotationId);
        if (r) {
          r.endedAt = ev.at;
          r.endReason = ev.data.reason;
        }
        const b = this.bases.get(ev.data.baseId);
        if (b && b.activeRotationId === ev.data.rotationId) b.activeRotationId = null;
        return;
      }
      case 'PROJECT_CREATED':
        this.projects.set(ev.data.project.id, structuredClone(ev.data.project));
        return;
      case 'PROJECT_STEP_DONE': {
        const step = this.projects.get(ev.data.projectId)?.steps.find((s) => s.id === ev.data.stepId);
        if (step) step.status = 'DONE';
        return;
      }
      case 'PROJECT_COMPLETED': {
        const p = this.projects.get(ev.data.projectId);
        if (p) p.status = 'DONE';
        return;
      }
      case 'STATION_NODE_UPSERTED': {
        this.stationNodes.set(ev.data.station.id, structuredClone(ev.data.station));
        return;
      }
      case 'STATION_NODE_MOVED': {
        const st = this.stationNodes.get(ev.data.stationId);
        if (st) {
          st.x = ev.data.x;
          st.y = ev.data.y;
        }
        return;
      }
      case 'STATION_RESIDENT_TOGGLED': {
        const st = this.stationNodes.get(ev.data.stationId);
        if (!st) return;
        st.residents = st.residents.filter((r) => r.actorId !== ev.data.resident.actorId);
        if (ev.data.action === 'JOIN') {
          st.residents.push({ ...ev.data.resident });
        }
        return;
      }
      case 'STATION_NOTE_ADDED': {
        const st = this.stationNodes.get(ev.data.stationId);
        if (st) st.localNotes.unshift({ ...ev.data.note, tags: [...ev.data.note.tags] });
        return;
      }
      case 'WAYPOINT_CREATED': {
        this.waypoints.set(ev.data.waypoint.id, structuredClone(ev.data.waypoint));
        return;
      }
      case 'WAYPOINT_MOVED': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (wp) {
          wp.x = ev.data.x;
          wp.y = ev.data.y;
          wp.updatedAt = ev.at;
        }
        return;
      }
      case 'WAYPOINT_STAGE_SET': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (wp) {
          wp.stage = ev.data.stage;
          wp.updatedAt = ev.at;
        }
        return;
      }
      case 'WAYPOINT_APPROVAL_ADDED': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (wp) {
          wp.approvals.push({ ...ev.data.approval });
          wp.updatedAt = ev.at;
        }
        return;
      }
      case 'WAYPOINT_NOTE_ADDED': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (wp) {
          wp.localNotes.unshift({ ...ev.data.note, tags: [...ev.data.note.tags] });
          wp.updatedAt = ev.at;
        }
        return;
      }
      case 'IDEA_TASK_ATTACHED': {
        const target =
          ev.data.targetKind === 'station'
            ? this.stationNodes.get(ev.data.targetId)
            : this.waypoints.get(ev.data.targetId);
        if (target && !target.attachedTaskIds.includes(ev.data.taskId)) {
          target.attachedTaskIds.push(ev.data.taskId);
        }
        return;
      }
      case 'WAYPOINT_GRADUATED_TO_STATION': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (wp) {
          wp.stage = 'done';
          wp.promotedStationId = ev.data.station.id;
          wp.updatedAt = ev.at;
        }
        this.stationNodes.set(ev.data.station.id, structuredClone(ev.data.station));
        return;
      }
      case 'HALL_OF_FAME_RECORDED': {
        this.hallOfFame.unshift({ ...ev.data.record });
        if (ev.data.record.waypointId) {
          const wp = this.waypoints.get(ev.data.record.waypointId);
          if (wp) {
            wp.archivedInHallOfFame = true;
            wp.stage = 'done';
            wp.updatedAt = ev.at;
          }
        }
        if (ev.data.nextEpochTitle) {
          this.spaceCenter = {
            ...this.spaceCenter,
            epochTitle: ev.data.nextEpochTitle,
            epochNumber: this.spaceCenter.epochNumber + 1,
            updatedAt: ev.at,
          };
        }
        return;
      }
      case 'SPACE_CENTER_UPDATED': {
        this.spaceCenter = {
          ...this.spaceCenter,
          ...ev.data,
          updatedAt: ev.at,
        };
        return;
      }
      default:
        return;
    }
  }

  private resolve(a: Assignment, status: Assignment['status'], at: number): void {
    a.status = status;
    a.resolvedAt = at;
    if (this.activeByCharacter.get(a.characterId) === a.id) this.activeByCharacter.delete(a.characterId);
  }

  private adjust(account: string, currency: string, delta: number): void {
    const wallet = this.balances.get(account) ?? new Map<string, number>();
    wallet.set(currency, (wallet.get(currency) ?? 0) + delta);
    this.balances.set(account, wallet);
  }

  // ---- история игрока ----

  private record(ev: DomainEvent): void {
    const actor = eventActor(ev);
    let playerId = actor?.playerId ?? null;
    if (ev.type === 'LEDGER_POSTED' && ev.data.entry.to.startsWith('player:')) {
      playerId = ev.data.entry.to.slice('player:'.length);
    }
    if (ev.type === 'CHARACTER_CREATED') playerId = ev.data.playerId;
    if (!playerId) return;

    const summary = this.describe(ev);
    if (!summary) return;
    const list = this.history.get(playerId) ?? [];
    list.push({
      at: ev.at,
      seq: ev.seq,
      type: ev.type,
      summary,
      characterId: actor?.characterId ?? null,
      baseId: (ev.data as any).baseId ?? (ev.data as any).assignment?.baseId ?? null,
    });
    if (list.length > HISTORY_LIMIT) list.splice(0, list.length - HISTORY_LIMIT);
    this.history.set(playerId, list);
  }

  private describe(ev: DomainEvent): string | null {
    const taskTitle = (id: string) => this.tasks.get(id)?.title ?? id;
    const charName = (id?: string | null) => (id ? (this.characters.get(id)?.name ?? id) : '—');
    switch (ev.type) {
      case 'CHARACTER_CREATED':
        return `Создан персонаж ${ev.data.name}`;
      case 'SIGNAL_POSTED':
        return `Сообщение в космос: ${ev.data.signal.text}`;
      case 'ASSIGNMENT_CLAIMED':
        return `${charName(ev.data.assignment.characterId)} взял «${taskTitle(ev.data.assignment.taskId)}»`;
      case 'ASSIGNMENT_PROGRESS':
        return `${charName(ev.data.characterId)}: прогресс по «${taskTitle(ev.data.taskId)}»`;
      case 'ASSIGNMENT_SUBMITTED':
        return `${charName(ev.data.characterId)} сдал «${taskTitle(ev.data.taskId)}»`;
      case 'ASSIGNMENT_REJECTED':
        return `«${taskTitle(ev.data.taskId)}» возвращено на доработку`;
      case 'ASSIGNMENT_VERIFIED':
        return `${charName(ev.data.characterId)} выполнил «${taskTitle(ev.data.taskId)}»`;
      case 'ASSIGNMENT_RELEASED':
        return `${charName(ev.data.characterId)} отказался от «${taskTitle(ev.data.taskId)}»`;
      case 'ASSIGNMENT_EXPIRED':
        return `Время «${taskTitle(ev.data.taskId)}» истекло у ${charName(ev.data.characterId)}`;
      case 'LEDGER_POSTED':
        return `Начислено ${ev.data.entry.amount} ${ev.data.entry.currency}`;
      default:
        return null;
    }
  }
}
