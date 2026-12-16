import { TOWERS } from './catalog';
import { DomainEvent, eventActor } from './events';
import { extractTopics, normalizeTopic } from './topics';
import {
  AchievementDef,
  AchievementGrantRecord,
  Assignment,
  Character,
  CharacterActionEntry,
  CharacterLocation,
  CharacterPathNode,
  ChronicleCategory,
  ChronicleEvent,
  Epoch,
  EpochParticipant,
  GodModeXpAdjustmentRecord,
  HallOfFameRecord,
  HeroZonePresenceRecord,
  HeroicWaypoint,
  HistoryEntry,
  IssuedAchievement,
  LedgerEntry,
  Participant,
  PathRewardRecord,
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
const CHAR_ACTION_LIMIT = 100;
const CHAR_PATH_LIMIT = 200;
const CHRONICLE_LIMIT = 2000;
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
  readonly epochs = new Map<string, Epoch>();
  readonly epochFeaturedParticipants = new Map<
    string,
    Array<{
      actorKey: string;
      characterId: string | null;
      playerId: string | null;
      actorId: string | null;
      name: string;
      emoji: string;
      role: string | null;
      note: string | null;
      at: number;
    }>
  >();
  readonly achievementDefs = new Map<string, AchievementDef>();
  readonly issuedAchievements: IssuedAchievement[] = [];
  readonly achievementGrants: AchievementGrantRecord[] = [];
  readonly achievementGrantsBySourceRef = new Map<string, AchievementGrantRecord>();
  readonly heroZones = new Map<string, Map<string, HeroZonePresenceRecord>>();
  readonly retiredActors = new Map<
    string,
    { actorId: string; status: 'ARCHIVED' | 'PURGED'; reason: string | null; at: number }
  >();
  readonly pathRewards: PathRewardRecord[] = [];
  readonly pathRewardsBySourceRef = new Map<string, PathRewardRecord>();
  readonly godModeXpAdjustments: GodModeXpAdjustmentRecord[] = [];
  readonly revokedAchievementGrantIds = new Set<string>();
  readonly revertedTestSessions = new Map<
    string,
    { sessionId: string; reason: string | null; revertedBy: string; at: number }
  >();
  readonly chronicle: ChronicleEvent[] = [];
  readonly characterActions = new Map<string, CharacterActionEntry[]>();
  readonly characterPaths = new Map<string, CharacterPathNode[]>();
  spaceCenter: SpaceCenterState = {
    epochTitle: 'Эпоха 3: Орбита Идей & Башни',
    epochNumber: 3,
    theme: 'cosmos',
    overlayThemes: ['cyberpunk', 'newyear'],
    radioStation: 'Лимонное Радио · Lo-Fi Orbit',
    radioPlaying: false,
    announcement: 'Открыт набор на станции GEN-26, feed-watchers и lemon-seasons!',
    hallOfFameX: 0,
    hallOfFameY: -255,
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

  activeEpochs(): Epoch[] {
    return [...this.epochs.values()]
      .filter((e) => e.status === 'ACTIVE')
      .sort((a, b) => b.priority - a.priority || b.startsAt - a.startsAt);
  }

  activeEpochIds(): string[] {
    return this.activeEpochs().map((e) => e.id);
  }

  achievementsOfCharacter(characterId: string): IssuedAchievement[] {
    return this.issuedAchievements.filter((a) => a.characterId === characterId);
  }

  hasCharacterAchievement(characterId: string, code: string): boolean {
    return this.issuedAchievements.some((a) => a.characterId === characterId && a.code === code);
  }

  recentActionsOfCharacter(characterId: string, limit = 20): CharacterActionEntry[] {
    const list = this.characterActions.get(characterId) ?? [];
    return list.slice(-limit).reverse();
  }

  pathOfCharacter(characterId: string): CharacterPathNode[] {
    return [...(this.characterPaths.get(characterId) ?? [])];
  }

  /** Находит эпохи, чей хештег/слаг указан в тегах или тексте `#хештег`. */
  matchingEpochIdsByHashtags(tags: string[], text?: string): string[] {
    const normalized = new Set<string>(tags.map(normalizeTopic).filter(Boolean));
    if (text) {
      for (const t of extractTopics(text)) normalized.add(t);
    }
    if (normalized.size === 0) return [];
    const matched: string[] = [];
    for (const ep of this.epochs.values()) {
      const h = normalizeTopic(ep.hashtag || ep.slug);
      const s = normalizeTopic(ep.slug);
      if (normalized.has(h) || normalized.has(s)) {
        matched.push(ep.id);
      }
    }
    return matched;
  }

  /** Список отличившихся участников эпохи: по хештегам, достижениям, событиям и ручному добавлению. */
  epochParticipants(epochId: string): EpochParticipant[] {
    const ep = this.epochs.get(epochId);
    if (!ep) return [];
    const map = new Map<string, EpochParticipant>();

    const upsert = (
      actor: {
        characterId?: string | null;
        playerId?: string | null;
        actorId?: string | null;
        name?: string | null;
        emoji?: string | null;
        role?: string | null;
      },
      opts: { at: number; summary: string; featured?: boolean; contribution?: boolean; achievement?: boolean; tags?: string[] },
    ) => {
      const char =
        (actor.characterId ? this.characters.get(actor.characterId) : null) ??
        this.findCharacterByActor(actor.actorId, actor.name);
      const key = char ? `char:${char.id}` : actor.actorId ? `actor:${actor.actorId.toLowerCase()}` : `name:${(actor.name || 'путник').trim().toLowerCase()}`;
      const existing = map.get(key);
      const name = char?.name ?? (actor.name?.trim() || 'Путник');
      const emoji = char?.emoji ?? (actor.emoji?.trim() || '✨');
      const tower = char?.mapLocation.tower ?? null;

      if (!existing) {
        map.set(key, {
          actorKey: key,
          characterId: char?.id ?? actor.characterId ?? null,
          playerId: char?.playerId ?? actor.playerId ?? null,
          name,
          emoji,
          tower,
          role: actor.role ?? null,
          featured: Boolean(opts.featured),
          contributionsCount: opts.contribution ? 1 : 0,
          achievementsCount: opts.achievement ? 1 : 0,
          lastContributionAt: opts.at,
          lastSummary: opts.summary,
          tags: Array.from(new Set(opts.tags ?? [])),
        });
      } else {
        if (opts.featured) existing.featured = true;
        if (actor.role && !existing.role) existing.role = actor.role;
        if (opts.contribution) existing.contributionsCount += 1;
        if (opts.achievement) existing.achievementsCount += 1;
        if (opts.at >= existing.lastContributionAt) {
          existing.lastContributionAt = opts.at;
          existing.lastSummary = opts.summary;
        }
        if (opts.tags?.length) {
          existing.tags = Array.from(new Set([...existing.tags, ...opts.tags]));
        }
      }
    };

    for (const f of this.epochFeaturedParticipants.get(epochId) ?? []) {
      upsert(
        { characterId: f.characterId, playerId: f.playerId, actorId: f.actorId, name: f.name, emoji: f.emoji, role: f.role },
        { at: f.at, summary: f.note || 'Отмечен в списке участников эпохи', featured: true, contribution: true, tags: [ep.hashtag || ep.slug] },
      );
    }

    for (const ev of this.chronicle) {
      if (!ev.epochIds.includes(epochId)) continue;
      if (ev.category === 'EPOCH') continue;
      if (!ev.actor) continue;
      upsert(ev.actor, {
        at: ev.at,
        summary: ev.summary || ev.title,
        contribution: true,
        tags: ev.tags,
      });
    }

    for (const ach of this.issuedAchievements) {
      if (!ach.epochIds.includes(epochId)) continue;
      if (!ach.characterId && !ach.recipientName) continue;
      upsert(
        { characterId: ach.characterId, playerId: ach.playerId, name: ach.recipientName, emoji: ach.icon },
        { at: ach.issuedAt, summary: `Достижение: ${ach.icon} ${ach.title}`, achievement: true, contribution: false, tags: [ach.code] },
      );
    }

    return [...map.values()].sort(
      (a, b) =>
        Number(b.featured) - Number(a.featured) ||
        b.contributionsCount + b.achievementsCount - (a.contributionsCount + a.achievementsCount) ||
        b.lastContributionAt - a.lastContributionAt,
    );
  }

  isRecordVisible(
    rec: { isTest?: boolean; testSessionId?: string | null },
    includeTest = false,
  ): boolean {
    if (rec.testSessionId && this.revertedTestSessions.has(rec.testSessionId)) {
      return false;
    }
    if (rec.isTest && !includeTest) {
      return false;
    }
    return true;
  }

  zonesOfActor(actorId: string, includeTest = false): HeroZonePresenceRecord[] {
    const key = actorId.trim().toLowerCase();
    const map = this.heroZones.get(key);
    return map
      ? [...map.values()]
          .filter((z) => this.isRecordVisible(z, includeTest))
          .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
      : [];
  }

  isActorPurged(actorId: string): boolean {
    return this.retiredActors.get(actorId.trim().toLowerCase())?.status === 'PURGED';
  }

  isActorRetired(actorId: string): boolean {
    return this.retiredActors.has(actorId.trim().toLowerCase());
  }

  rewardsOfActor(actorId: string, includeTest = false): PathRewardRecord[] {
    const key = actorId.trim().toLowerCase();
    if (this.retiredActors.get(key)?.status === 'PURGED') return [];
    return this.pathRewards.filter(
      (r) =>
        this.isRecordVisible(r, includeTest) &&
        r.recipientActorIds.some((id) => id.trim().toLowerCase() === key),
    );
  }

  grantsOfActor(actorId: string, includeTest = false): AchievementGrantRecord[] {
    const key = actorId.trim().toLowerCase();
    if (this.retiredActors.get(key)?.status === 'PURGED') return [];
    return this.achievementGrants.filter(
      (g) =>
        !this.revokedAchievementGrantIds.has(g.id) &&
        this.isRecordVisible(g, includeTest) &&
        g.recipientActorIds.some((id) => id.trim().toLowerCase() === key),
    );
  }

  xpAdjustmentsOfActor(actorId: string, includeTest = false): GodModeXpAdjustmentRecord[] {
    const key = actorId.trim().toLowerCase();
    if (this.retiredActors.get(key)?.status === 'PURGED') return [];
    return this.godModeXpAdjustments.filter(
      (adj) =>
        this.isRecordVisible(adj, includeTest) &&
        adj.actorId.trim().toLowerCase() === key,
    );
  }

  hasActorAchievementCode(actorId: string, code: string, includeTest = false): boolean {
    const key = actorId.trim().toLowerCase();
    if (this.retiredActors.get(key)?.status === 'PURGED') return false;
    const normCode = code.trim().toLowerCase();
    return this.achievementGrants.some(
      (g) =>
        !this.revokedAchievementGrantIds.has(g.id) &&
        this.isRecordVisible(g, includeTest) &&
        g.code.toLowerCase() === normCode &&
        g.recipientActorIds.some((id) => id.trim().toLowerCase() === key),
    );
  }

  totalXpOfActor(actorId: string, includeTest = false): number {
    const key = actorId.trim().toLowerCase();
    if (this.retiredActors.get(key)?.status === 'PURGED') return 0;
    let total = 0;
    for (const r of this.pathRewards) {
      if (!this.isRecordVisible(r, includeTest)) continue;
      const matchedId = r.recipientActorIds.find((id) => id.trim().toLowerCase() === key);
      if (matchedId) {
        total += r.perActorPP[matchedId] ?? r.ppBreakdown.totalPP ?? 0;
      }
    }
    for (const g of this.achievementGrants) {
      if (this.revokedAchievementGrantIds.has(g.id)) continue;
      if (!this.isRecordVisible(g, includeTest)) continue;
      if (g.recipientActorIds.some((id) => id.trim().toLowerCase() === key)) {
        total += g.points;
      }
    }
    for (const adj of this.godModeXpAdjustments) {
      if (!this.isRecordVisible(adj, includeTest)) continue;
      if (adj.actorId.trim().toLowerCase() === key) {
        total += adj.xpDelta;
      }
    }
    return Math.max(0, total);
  }

  // ---- свёртка ----

  apply(ev: DomainEvent): void {
    this.lastSeq = ev.seq;
    this.reduce(ev);
    this.record(ev);
    this.recordCharacterActivity(ev);
    this.recordChronicle(ev);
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
      case 'CHARACTER_CREATED': {
        const idx = this.characters.size;
        const angle = (idx * 1.65) % (Math.PI * 2);
        const radius = 85 + (idx % 3) * 28;
        const initialLocation: CharacterLocation = {
          kind: 'ORBIT',
          baseId: null,
          stationId: null,
          label: 'Свободная орбита Космоса',
          emoji: '✨',
          tower: null,
          x: Math.round(Math.cos(angle) * radius),
          y: Math.round(Math.sin(angle) * radius),
          updatedAt: ev.at,
        };
        this.characters.set(ev.data.characterId, {
          id: ev.data.characterId,
          playerId: ev.data.playerId,
          name: ev.data.name,
          emoji: ev.data.emoji,
          color: ev.data.color,
          location: null,
          mapLocation: initialLocation,
          lastAction: null,
          expiredStreak: 0,
          breakerOpenUntil: null,
          completed: 0,
          createdAt: ev.at,
        });
        this.pushPathNode(ev.data.characterId, {
          id: `path-${ev.seq}`,
          at: ev.at,
          seq: ev.seq,
          x: initialLocation.x,
          y: initialLocation.y,
          locationKind: 'ORBIT',
          baseId: null,
          stationId: null,
          label: initialLocation.label,
          actionSummary: `Прибытие ${ev.data.name} в Космос`,
          epochIds: this.activeEpochIds(),
        });
        return;
      }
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
      case 'SIGNAL_POSTED': {
        this.signals.push({ ...ev.data.signal, seq: ev.seq, at: ev.at });
        const chId = ev.data.signal.actor?.characterId;
        if (chId && ev.data.signal.baseId) {
          this.moveCharacterToBase(chId, ev.data.signal.baseId, ev.at);
        }
        return;
      }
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
        const t = this.tasks.get(a.taskId);
        this.moveCharacterToBase(a.characterId, a.baseId, ev.at, t ? `Взял «${t.title}»` : 'Взял задание на базе', ev.seq);
        return;
      }
      case 'ASSIGNMENT_PROGRESS': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (!a) return;
        a.leaseUntil = ev.data.leaseUntil;
        a.lastProgressAt = ev.at;
        if (ev.data.note) a.notes.push({ at: ev.at, text: ev.data.note });
        this.moveCharacterToBase(a.characterId, a.baseId, ev.at);
        return;
      }
      case 'ASSIGNMENT_SUBMITTED': {
        const a = this.assignments.get(ev.data.assignmentId);
        if (!a) return;
        a.status = 'SUBMITTED';
        a.submittedAt = ev.at;
        a.stay = ev.data.stay;
        if (ev.data.note) a.notes.push({ at: ev.at, text: ev.data.note });
        this.moveCharacterToBase(a.characterId, a.baseId, ev.at);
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
          this.moveCharacterToBase(
            c.id,
            ev.data.baseId,
            ev.at,
            t ? `Выполнил «${t.title}»` : 'Выполнил задание',
            ev.seq,
          );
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
        if (c) {
          c.location = ev.data.baseId;
          this.moveCharacterToBase(c.id, ev.data.baseId, ev.at, 'Закрепился на базе', ev.seq);
        }
        return;
      }
      case 'PARTICIPANT_LEFT': {
        this.participants = this.participants.filter(
          (p) => !(p.characterId === ev.data.characterId && p.baseId === ev.data.baseId),
        );
        const c = this.characters.get(ev.data.characterId);
        if (c && c.location === ev.data.baseId) {
          c.location = null;
          if (ev.data.reason !== 'MOVED') {
            c.mapLocation = {
              kind: 'ORBIT',
              baseId: null,
              stationId: null,
              label: 'Свободная орбита Космоса',
              emoji: '✨',
              tower: null,
              x: c.mapLocation.x + 28,
              y: c.mapLocation.y - 24,
              updatedAt: ev.at,
            };
            this.pushPathNode(c.id, {
              id: `path-${ev.seq}`,
              at: ev.at,
              seq: ev.seq,
              x: c.mapLocation.x,
              y: c.mapLocation.y,
              locationKind: 'ORBIT',
              baseId: null,
              stationId: null,
              label: c.mapLocation.label,
              actionSummary: 'Вышел на свободную орбиту',
              epochIds: this.activeEpochIds(),
            });
          }
        }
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
          const matchedChar = this.findCharacterByActor(ev.data.resident.actorId, ev.data.resident.name);
          if (matchedChar) {
            matchedChar.mapLocation = {
              kind: 'STATION',
              baseId: null,
              stationId: st.id,
              label: st.title,
              emoji: st.emoji,
              tower: st.towerElement,
              x: st.x,
              y: st.y,
              updatedAt: ev.at,
            };
            this.pushPathNode(matchedChar.id, {
              id: `path-${ev.seq}`,
              at: ev.at,
              seq: ev.seq,
              x: st.x,
              y: st.y,
              locationKind: 'STATION',
              baseId: null,
              stationId: st.id,
              label: st.title,
              actionSummary: `Прибыл на станцию «${st.title}»`,
              epochIds: this.activeEpochIds(),
            });
          }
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
      case 'EPOCH_CREATED': {
        const ep = structuredClone(ev.data.epoch);
        ep.hashtag = normalizeTopic(ep.hashtag || ep.slug);
        this.epochs.set(ep.id, ep);
        return;
      }
      case 'EPOCH_UPDATED': {
        const ep = this.epochs.get(ev.data.epochId);
        if (ep) {
          Object.assign(ep, ev.data.patch, { updatedAt: ev.at });
          if (ev.data.patch.hashtag) ep.hashtag = normalizeTopic(ev.data.patch.hashtag);
          if (ev.data.patch.themes) ep.themes = [...ev.data.patch.themes];
          if (ev.data.patch.tags) ep.tags = [...ev.data.patch.tags];
        }
        return;
      }
      case 'EPOCH_ACTIVATED': {
        const ep = this.epochs.get(ev.data.epochId);
        if (ep) {
          ep.status = 'ACTIVE';
          ep.updatedAt = ev.at;
        }
        return;
      }
      case 'EPOCH_ENDED': {
        const ep = this.epochs.get(ev.data.epochId);
        if (ep) {
          ep.status = 'ENDED';
          if (ep.endsAt === null) ep.endsAt = ev.at;
          ep.updatedAt = ev.at;
        }
        return;
      }
      case 'EPOCH_PARTICIPANT_ADDED': {
        const list = this.epochFeaturedParticipants.get(ev.data.epochId) ?? [];
        const actorKey = ev.data.characterId
          ? `char:${ev.data.characterId}`
          : ev.data.actorId
            ? `actor:${ev.data.actorId.toLowerCase()}`
            : `name:${ev.data.name.trim().toLowerCase()}`;
        const existing = list.find((p) => p.actorKey === actorKey);
        const item = {
          actorKey,
          characterId: ev.data.characterId ?? null,
          playerId: ev.data.playerId ?? null,
          actorId: ev.data.actorId ?? null,
          name: ev.data.name,
          emoji: ev.data.emoji ?? '✨',
          role: ev.data.role ?? null,
          note: ev.data.note ?? null,
          at: ev.at,
        };
        if (existing) {
          Object.assign(existing, item);
        } else {
          list.push(item);
        }
        this.epochFeaturedParticipants.set(ev.data.epochId, list);
        return;
      }
      case 'ACHIEVEMENT_DEFINED': {
        this.achievementDefs.set(ev.data.definition.id, structuredClone(ev.data.definition));
        return;
      }
      case 'ACHIEVEMENT_ISSUED': {
        const ach = structuredClone(ev.data.achievement);
        this.issuedAchievements.push(ach);
        if (ach.characterId) {
          const c = this.characters.get(ach.characterId);
          const loc = ach.location ?? c?.mapLocation;
          if (loc) {
            this.pushPathNode(ach.characterId, {
              id: `path-${ev.seq}`,
              at: ev.at,
              seq: ev.seq,
              x: loc.x,
              y: loc.y,
              locationKind: loc.kind,
              baseId: loc.baseId,
              stationId: loc.stationId,
              label: loc.label,
              actionSummary: `Достижение: ${ach.icon} ${ach.title}`,
              achievementId: ach.id,
              achievementIcon: ach.icon,
              achievementTitle: ach.title,
              epochIds: [...ach.epochIds],
            });
          }
        }
        return;
      }
      case 'ACHIEVEMENT_GRANTED': {
        const grant = structuredClone(ev.data.grant);
        this.achievementGrants.push(grant);
        if (grant.sourceRef) {
          this.achievementGrantsBySourceRef.set(grant.sourceRef, grant);
        }
        // Mirror into issuedAchievements for legacy views & bootstrap
        for (const actorId of grant.recipientActorIds) {
          const matchedChar = this.findCharacterByActor(actorId, grant.recipientNames[actorId]);
          this.issuedAchievements.push({
            id: `${grant.id}:${actorId}`,
            achievementId: grant.definitionId,
            grantId: grant.id,
            code: grant.code,
            title: grant.title,
            description: grant.description,
            icon: grant.icon,
            imageUrl: grant.imageUrl,
            rarity: grant.rarity,
            points: grant.points,
            actorId,
            characterId: matchedChar?.id ?? null,
            playerId: matchedChar?.playerId ?? null,
            recipientName: grant.recipientNames[actorId] ?? actorId,
            issuer: grant.issuer,
            sourceProject: grant.sourceProject,
            reason: grant.reason,
            towerElement: grant.towerElement,
            epochIds: [...grant.epochIds],
            pointId: grant.pointId,
            rewardId: grant.rewardId,
            skillIds: [...grant.skillIds],
            location: matchedChar ? { ...matchedChar.mapLocation } : null,
            meta: grant.meta,
            issuedAt: grant.issuedAt,
          });
        }
        return;
      }
      case 'HERO_ZONE_UPSERTED': {
        const key = ev.data.actorId.trim().toLowerCase();
        let map = this.heroZones.get(key);
        if (!map) {
          map = new Map();
          this.heroZones.set(key, map);
        }
        const day = new Date(ev.at).toISOString().slice(0, 10);
        const existing = map.get(ev.data.zone.zoneId);
        const activeDays = Array.from(
          new Set([...(existing?.activeDays ?? []), ...(ev.data.zone.activeDays ?? []), day]),
        );
        map.set(ev.data.zone.zoneId, {
          ...structuredClone(ev.data.zone),
          since: existing ? existing.since : ev.data.zone.since,
          lastActiveAt: ev.at,
          activeDays,
        });
        return;
      }
      case 'HERO_ZONE_LEFT': {
        const key = ev.data.actorId.trim().toLowerCase();
        this.heroZones.get(key)?.delete(ev.data.zoneId);
        return;
      }
      case 'WAYPOINT_PARTICIPANT_SET': {
        const wp = this.waypoints.get(ev.data.waypointId);
        if (!wp) return;
        const list = new Set(wp.participantActorIds ?? []);
        if (ev.data.action === 'JOIN') list.add(ev.data.actorId);
        else list.delete(ev.data.actorId);
        wp.participantActorIds = [...list];
        wp.updatedAt = ev.at;
        return;
      }
      case 'PATH_REWARD_ISSUED': {
        const reward = structuredClone(ev.data.reward);
        this.pathRewards.push(reward);
        if (reward.sourceRef) {
          this.pathRewardsBySourceRef.set(reward.sourceRef, reward);
        }
        // Track passive activity day on matching active zones
        if (reward.zoneId) {
          const day = new Date(ev.at).toISOString().slice(0, 10);
          for (const actorId of reward.recipientActorIds) {
            const z = this.heroZones.get(actorId.trim().toLowerCase())?.get(reward.zoneId);
            if (z) {
              z.lastActiveAt = ev.at;
              if (!z.activeDays.includes(day)) z.activeDays.push(day);
            }
          }
        }
        return;
      }
      case 'HERO_LEVELED_UP':
        return;
      case 'HERO_RETIRED':
      case 'HERO_PURGED': {
        const cleanActorId = ev.data.actorId.trim();
        const key = cleanActorId.toLowerCase();
        this.retiredActors.set(key, {
          actorId: cleanActorId,
          status: ev.type === 'HERO_PURGED' ? 'PURGED' : 'ARCHIVED',
          reason: ev.data.reason?.trim() || null,
          at: ev.at,
        });
        this.heroZones.delete(key);
        for (const st of this.stationNodes.values()) {
          st.residents = st.residents.filter((r) => r.actorId.trim().toLowerCase() !== key);
        }
        for (const wp of this.waypoints.values()) {
          if (wp.participantActorIds?.length) {
            wp.participantActorIds = wp.participantActorIds.filter((id) => id.trim().toLowerCase() !== key);
          }
        }
        return;
      }
      case 'HERO_RESTORED': {
        const key = ev.data.actorId.trim().toLowerCase();
        if (this.retiredActors.get(key)?.status === 'ARCHIVED') {
          this.retiredActors.delete(key);
        }
        return;
      }
      case 'GODMODE_XP_ADJUSTED': {
        this.godModeXpAdjustments.push(structuredClone(ev.data.adjustment));
        return;
      }
      case 'ACHIEVEMENT_REVOKED': {
        if (ev.data.grantId) {
          this.revokedAchievementGrantIds.add(ev.data.grantId);
        } else if (ev.data.actorId && ev.data.code) {
          const actorKey = ev.data.actorId.trim().toLowerCase();
          const normCode = ev.data.code.trim().toLowerCase();
          for (const g of this.achievementGrants) {
            if (
              g.code.toLowerCase() === normCode &&
              g.recipientActorIds.some((id) => id.trim().toLowerCase() === actorKey)
            ) {
              this.revokedAchievementGrantIds.add(g.id);
            }
          }
        }
        return;
      }
      case 'GODMODE_SESSION_REVERTED': {
        const sid = ev.data.sessionId.trim();
        if (!sid) return;
        this.revertedTestSessions.set(sid, {
          sessionId: sid,
          reason: ev.data.reason ?? null,
          revertedBy: ev.data.revertedBy || 'godmode',
          at: ev.at,
        });
        for (const zoneMap of this.heroZones.values()) {
          for (const [zId, z] of zoneMap.entries()) {
            if (z.testSessionId === sid) {
              zoneMap.delete(zId);
            }
          }
        }
        return;
      }
      case 'CHARACTER_MOVED': {
        const c = this.characters.get(ev.data.characterId);
        if (c) {
          c.mapLocation = { ...ev.data.location, updatedAt: ev.at };
          this.pushPathNode(c.id, {
            id: `path-${ev.seq}`,
            at: ev.at,
            seq: ev.seq,
            x: c.mapLocation.x,
            y: c.mapLocation.y,
            locationKind: c.mapLocation.kind,
            baseId: c.mapLocation.baseId,
            stationId: c.mapLocation.stationId,
            label: c.mapLocation.label,
            actionSummary: ev.data.note?.trim() || `Перемещение → ${c.mapLocation.label}`,
            epochIds: this.activeEpochIds(),
          });
        }
        return;
      }
      case 'CHRONICLE_EVENT_RECORDED': {
        const tags = [...(ev.data.event.tags ?? [])];
        const hashtagMatches = this.matchingEpochIdsByHashtags(
          tags,
          `${ev.data.event.title} ${ev.data.event.summary}`,
        );
        const scopedToSingle = ev.data.event.meta?.epochScope === 'EPOCH' && ev.data.event.epochIds?.length > 0;
        const epochIds = scopedToSingle
          ? [...ev.data.event.epochIds]
          : Array.from(
              new Set([
                ...(ev.data.event.epochIds?.length > 0 ? ev.data.event.epochIds : this.activeEpochIds()),
                ...hashtagMatches,
              ]),
            );
        this.pushChronicle({
          ...ev.data.event,
          seq: ev.seq,
          at: ev.at,
          epochIds,
          tags,
        });
        return;
      }
      default:
        return;
    }
  }

  private moveCharacterToBase(
    characterId: string,
    baseId: string,
    at: number,
    pathSummary?: string,
    seq?: number,
  ): void {
    const c = this.characters.get(characterId);
    const b = this.bases.get(baseId);
    if (!c || !b) return;
    const prevBaseId = c.mapLocation.baseId;
    c.mapLocation = {
      kind: 'BASE',
      baseId: b.id,
      stationId: null,
      label: b.name,
      emoji: TOWERS[b.tower].emoji,
      tower: b.tower,
      x: b.x,
      y: b.y,
      updatedAt: at,
    };
    if (pathSummary && (prevBaseId !== b.id || seq !== undefined)) {
      this.pushPathNode(characterId, {
        id: `path-${seq ?? `${at}-${characterId}`}`,
        at,
        seq: seq ?? this.lastSeq,
        x: b.x,
        y: b.y,
        locationKind: 'BASE',
        baseId: b.id,
        stationId: null,
        label: b.name,
        actionSummary: pathSummary,
        epochIds: this.activeEpochIds(),
      });
    }
  }

  private findCharacterByActor(actorId?: string | null, name?: string | null): Character | null {
    const idLower = actorId?.trim().toLowerCase();
    const nameLower = name?.trim().toLowerCase();
    for (const c of this.characters.values()) {
      if (idLower && c.id.toLowerCase() === idLower) return c;
      if (nameLower && c.name.toLowerCase() === nameLower) return c;
      if (idLower && c.name.toLowerCase() === idLower) return c;
    }
    return null;
  }

  private pushPathNode(characterId: string, node: CharacterPathNode): void {
    const list = this.characterPaths.get(characterId) ?? [];
    list.push(node);
    if (list.length > CHAR_PATH_LIMIT) list.splice(0, list.length - CHAR_PATH_LIMIT);
    this.characterPaths.set(characterId, list);
  }

  private pushChronicle(item: ChronicleEvent): void {
    this.chronicle.push(item);
    if (this.chronicle.length > CHRONICLE_LIMIT) {
      this.chronicle.splice(0, this.chronicle.length - CHRONICLE_LIMIT);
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

  private recordCharacterActivity(ev: DomainEvent): void {
    let characterId: string | null = eventActor(ev)?.characterId ?? null;
    if (!characterId && ev.type === 'CHARACTER_CREATED') characterId = ev.data.characterId;
    if (!characterId && (ev.type === 'PARTICIPANT_JOINED' || ev.type === 'PARTICIPANT_LEFT')) {
      characterId = ev.data.characterId;
    }
    if (!characterId && ev.type === 'CHRONICLE_EVENT_RECORDED' && ev.data.event.actor) {
      const matched = this.findCharacterByActor(ev.data.event.actor.characterId ?? ev.data.event.actor.actorId, ev.data.event.actor.name);
      characterId = matched?.id ?? null;
    }
    if (!characterId) return;

    const c = this.characters.get(characterId);
    if (!c) return;

    const summary =
      ev.type === 'CHRONICLE_EVENT_RECORDED'
        ? ev.data.event.summary
        : this.describe(ev);
    if (!summary) return;

    const entry: CharacterActionEntry = {
      at: ev.at,
      seq: ev.seq,
      type: ev.type === 'CHRONICLE_EVENT_RECORDED' ? ev.data.event.type : ev.type,
      summary,
      sourceProject: ev.type === 'CHRONICLE_EVENT_RECORDED' ? ev.data.event.sourceProject : 'lemon-space',
      locationLabel: c.mapLocation.label,
      baseId: c.mapLocation.baseId,
      stationId: c.mapLocation.stationId,
      epochIds: this.activeEpochIds(),
    };
    const list = this.characterActions.get(characterId) ?? [];
    list.push(entry);
    if (list.length > CHAR_ACTION_LIMIT) list.splice(0, list.length - CHAR_ACTION_LIMIT);
    this.characterActions.set(characterId, list);
    c.lastAction = entry;
  }

  private recordChronicle(ev: DomainEvent): void {
    if (ev.type === 'CHRONICLE_EVENT_RECORDED') return;
    const summary = this.describe(ev);
    if (!summary) return;

    const category = this.chronicleCategoryOf(ev);
    if (!category) return;

    const actor = eventActor(ev);
    const char = actor?.characterId ? this.characters.get(actor.characterId) : null;
    const tags = this.chronicleTagsOf(ev);
    const title = this.chronicleTitleOf(ev);
    const hashtagMatches = this.matchingEpochIdsByHashtags(tags, `${title} ${summary}`);
    const epochIds = Array.from(new Set([...this.activeEpochIds(), ...hashtagMatches]));

    this.pushChronicle({
      id: `chr-${ev.seq}`,
      seq: ev.seq,
      at: ev.at,
      sourceProject:
        ev.type === 'ACHIEVEMENT_ISSUED' ? ev.data.achievement.sourceProject : 'lemon-space',
      category,
      type: ev.type,
      title,
      summary,
      actor: actor || char
        ? {
            playerId: actor?.playerId ?? null,
            characterId: actor?.characterId ?? null,
            actorId: char?.id ?? null,
            name: char?.name ?? null,
          }
        : null,
      baseId: (ev.data as any).baseId ?? (ev.data as any).assignment?.baseId ?? null,
      stationId: (ev.data as any).stationId ?? null,
      epochIds,
      tags,
    });
  }

  private chronicleCategoryOf(ev: DomainEvent): ChronicleCategory | null {
    switch (ev.type) {
      case 'EPOCH_CREATED':
      case 'EPOCH_ACTIVATED':
      case 'EPOCH_ENDED':
        return 'EPOCH';
      case 'ACHIEVEMENT_ISSUED':
      case 'ACHIEVEMENT_GRANTED':
        return 'ACHIEVEMENT';
      case 'CHARACTER_CREATED':
      case 'CHARACTER_MOVED':
      case 'PARTICIPANT_JOINED':
      case 'PARTICIPANT_LEFT':
      case 'HERO_ZONE_UPSERTED':
      case 'HERO_LEVELED_UP':
        return 'CHARACTER';
      case 'TASK_PUBLISHED':
      case 'ASSIGNMENT_CLAIMED':
      case 'ASSIGNMENT_VERIFIED':
      case 'PROJECT_CREATED':
      case 'PROJECT_COMPLETED':
      case 'PATH_REWARD_ISSUED':
        return 'TASK';
      case 'WAYPOINT_CREATED':
      case 'WAYPOINT_GRADUATED_TO_STATION':
      case 'HALL_OF_FAME_RECORDED':
        return 'IDEA';
      case 'SIGNAL_POSTED':
        return ev.data.signal.kind === 'ANOMALY' || ev.data.signal.kind === 'MESSAGE' ? 'SIGNAL' : null;
      default:
        return null;
    }
  }

  private chronicleTitleOf(ev: DomainEvent): string {
    switch (ev.type) {
      case 'EPOCH_CREATED':
        return `Новая эпоха: ${ev.data.epoch.emoji} ${ev.data.epoch.title}`;
      case 'EPOCH_ACTIVATED': {
        const ep = this.epochs.get(ev.data.epochId);
        return ep ? `Старт эпохи: ${ep.emoji} ${ep.title}` : 'Активация эпохи';
      }
      case 'EPOCH_ENDED': {
        const ep = this.epochs.get(ev.data.epochId);
        return ep ? `Завершение эпохи: ${ep.emoji} ${ep.title}` : 'Завершение эпохи';
      }
      case 'ACHIEVEMENT_ISSUED':
        return `Достижение: ${ev.data.achievement.icon} ${ev.data.achievement.title}`;
      case 'ACHIEVEMENT_GRANTED':
        return `Достижение: ${ev.data.grant.icon} ${ev.data.grant.title}`;
      case 'PATH_REWARD_ISSUED':
        return `Награда пути: ${ev.data.reward.title}`;
      case 'HERO_LEVELED_UP':
        return `Новый уровень: Lv.${ev.data.newLevel} (${ev.data.actorId})`;
      case 'HERO_RETIRED':
        return `Зал Памяти: герой ${ev.data.actorId} переведён в архив`;
      case 'HERO_RESTORED':
        return `Возвращение героя: ${ev.data.actorId}`;
      case 'HERO_PURGED':
        return `Очистка тестового героя: ${ev.data.actorId}`;
      case 'HERO_ZONE_UPSERTED':
        return `Зона работы: ${ev.data.zone.emoji} ${ev.data.zone.title}`;
      case 'CHARACTER_MOVED':
        return `Перемещение на карте`;
      case 'SIGNAL_POSTED':
        return ev.data.signal.kind === 'ANOMALY' ? 'Аномалия в эфире' : 'Сигнал в космос';
      case 'ASSIGNMENT_VERIFIED':
        return 'Задание выполнено';
      case 'WAYPOINT_GRADUATED_TO_STATION':
        return `Новая станция: ${ev.data.station.title}`;
      case 'HALL_OF_FAME_RECORDED':
        return `Зал Славы: ${ev.data.record.title}`;
      default:
        return ev.type;
    }
  }

  private chronicleTagsOf(ev: DomainEvent): string[] {
    if (ev.type === 'SIGNAL_POSTED') return [...ev.data.signal.topics];
    if (ev.type === 'TASK_PUBLISHED') return [...ev.data.task.tags];
    if (ev.type === 'EPOCH_CREATED') return [...ev.data.epoch.tags];
    if (ev.type === 'EPOCH_ACTIVATED' || ev.type === 'EPOCH_ENDED') {
      return [...(this.epochs.get(ev.data.epochId)?.tags ?? [])];
    }
    if (ev.type === 'ACHIEVEMENT_ISSUED') return ['achievement', ev.data.achievement.code];
    if (ev.type === 'ACHIEVEMENT_GRANTED') return ['achievement', ev.data.grant.code, ...ev.data.grant.skillIds];
    if (ev.type === 'PATH_REWARD_ISSUED') return ['reward', 'xp', ...ev.data.reward.skillIds];
    if (ev.type === 'HERO_LEVELED_UP') return ['level-up', `lv-${ev.data.newLevel}`];
    return [];
  }

  private describe(ev: DomainEvent): string | null {
    const taskTitle = (id: string) => this.tasks.get(id)?.title ?? id;
    const charName = (id?: string | null) => (id ? (this.characters.get(id)?.name ?? id) : '—');
    const baseTitle = (id?: string | null) => (id ? (this.bases.get(id)?.name ?? id) : 'Орбита');
    switch (ev.type) {
      case 'CHARACTER_CREATED':
        return `Создан персонаж ${ev.data.name}`;
      case 'CHARACTER_MOVED':
        return `${charName(ev.data.characterId)} переместился в «${ev.data.location.label}»`;
      case 'PARTICIPANT_JOINED':
        return `${charName(ev.data.characterId)} разместился на базе «${baseTitle(ev.data.baseId)}»`;
      case 'PARTICIPANT_LEFT':
        return `${charName(ev.data.characterId)} покинул базу «${baseTitle(ev.data.baseId)}»`;
      case 'SIGNAL_POSTED':
        return `Сообщение в космос: ${ev.data.signal.text}`;
      case 'TASK_PUBLISHED':
        return `Новое задание «${ev.data.task.title}» на базе «${baseTitle(ev.data.task.baseId)}»`;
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
      case 'PROJECT_CREATED':
        return `Запущен проект «${ev.data.project.title}»`;
      case 'PROJECT_COMPLETED':
        return `Завершён проект «${this.projects.get(ev.data.projectId)?.title ?? ev.data.projectId}»`;
      case 'EPOCH_CREATED':
        return `Создана эпоха ${ev.data.epoch.emoji} «${ev.data.epoch.title}» (${ev.data.epoch.themes.join(' + ')})`;
      case 'EPOCH_ACTIVATED': {
        const ep = this.epochs.get(ev.data.epochId);
        return ep ? `Активирована эпоха ${ep.emoji} «${ep.title}»` : `Активирована эпоха ${ev.data.epochId}`;
      }
      case 'EPOCH_ENDED': {
        const ep = this.epochs.get(ev.data.epochId);
        return ep ? `Завершена эпоха ${ep.emoji} «${ep.title}»` : `Завершена эпоха ${ev.data.epochId}`;
      }
      case 'ACHIEVEMENT_ISSUED': {
        const a = ev.data.achievement;
        return `${a.recipientName} получил достижение ${a.icon} «${a.title}» (+${a.points})`;
      }
      case 'ACHIEVEMENT_GRANTED': {
        const g = ev.data.grant;
        const who = g.recipientActorIds.map((id) => g.recipientNames[id] ?? id).join(', ');
        return `${who}: достижение ${g.icon} «${g.title}» (+${g.points} XP)`;
      }
      case 'PATH_REWARD_ISSUED': {
        const r = ev.data.reward;
        return `Награда «${r.title}» (+${r.ppBreakdown.totalPP} PP, участников: ${r.recipientActorIds.length})`;
      }
      case 'HERO_LEVELED_UP':
        return `${ev.data.actorId} достиг уровня Lv.${ev.data.newLevel} (${ev.data.totalXp} XP) благодаря «${ev.data.triggerTitle}»`;
      case 'HERO_RETIRED':
        return `${ev.data.actorId} переведён в Зал Памяти (активные зоны освобождены, XP сохранён)${ev.data.reason ? `: ${ev.data.reason}` : ''}`;
      case 'HERO_RESTORED':
        return `${ev.data.actorId} возвращён из Зала Памяти в активный строй`;
      case 'HERO_PURGED':
        return `Тестовый герой ${ev.data.actorId} полностью очищен (зоны освобождены, награды аннулированы)${ev.data.reason ? `: ${ev.data.reason}` : ''}`;
      case 'HERO_ZONE_UPSERTED':
        return `${ev.data.actorId} работает в зоне ${ev.data.zone.emoji} «${ev.data.zone.title}»${ev.data.zone.currentWorkSummary ? `: ${ev.data.zone.currentWorkSummary}` : ''}`;
      case 'WAYPOINT_CREATED':
        return `Новая точка пути: ${ev.data.waypoint.emoji} «${ev.data.waypoint.title}»`;
      case 'WAYPOINT_GRADUATED_TO_STATION':
        return `Идея выросла в станцию «${ev.data.station.title}»`;
      case 'HALL_OF_FAME_RECORDED':
        return `Запись в Зале Славы: «${ev.data.record.title}»`;
      default:
        return null;
    }
  }
}
