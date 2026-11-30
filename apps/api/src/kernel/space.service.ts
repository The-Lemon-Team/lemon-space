import { DomainError } from '../domain/errors';
import { TOWERS, TOWER_IDS } from '../domain/catalog';
import { dayKey, extractTopics, normalizeTopic } from '../domain/topics';
import {
  Actor,
  Assignment,
  ParticipantSource,
  Project,
  ProjectStep,
  ProjectStepDef,
  SpaceBase,
  TaskDraft,
  TowerClass,
} from '../domain/types';
import { CounterFlow } from '../flows/counter.flow';
import { SpaceKernel } from '../kernel/kernel';
import { publishTask } from '../kernel/ops';

const OCCUPYING = ['ACTIVE', 'SUBMITTED'];
const WORKED = ['ACTIVE', 'SUBMITTED', 'VERIFIED'];

/**
 * Команды и запросы Space. Команда: проверка инвариантов → факты в журнал.
 * Все реакции (награда, авто-приёмка, усталость, ротации…) делают flows.
 */
export class SpaceService {
  constructor(
    readonly kernel: SpaceKernel,
    readonly counters: CounterFlow,
  ) {}

  private get w() {
    return this.kernel.world;
  }
  private get now() {
    return this.kernel.clock.now();
  }

  // ------------------------------------------------------------------ мир

  registerPlayer(input: { handle: string; displayName?: string }) {
    const handle = (input.handle ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,32}$/.test(handle)) throw new DomainError('VALIDATION', 'handle: 2..32, a-z 0-9 _ -');
    if ([...this.w.players.values()].some((p) => p.handle === handle)) {
      throw new DomainError('CONFLICT', `Игрок @${handle} уже существует`);
    }
    const playerId = this.kernel.newId();
    this.kernel.commit('PLAYER_REGISTERED', {
      playerId,
      handle,
      displayName: (input.displayName ?? handle).trim() || handle,
    });
    return this.w.players.get(playerId)!;
  }

  createCharacter(playerId: string, input: { name: string; emoji?: string; color?: string }) {
    this.player(playerId);
    const name = (input.name ?? '').trim();
    if (!name || name.length > 40) throw new DomainError('VALIDATION', 'name: 1..40 символов');
    const characterId = this.kernel.newId();
    this.kernel.commit('CHARACTER_CREATED', {
      characterId,
      playerId,
      name,
      emoji: input.emoji?.trim() || '🙂',
      color: input.color?.trim() || '#fbbf24',
    });
    return this.w.characters.get(characterId)!;
  }

  foundBase(input: {
    tower: TowerClass;
    name: string;
    description?: string;
    x?: number;
    y?: number;
    interests?: string[];
  }) {
    if (!TOWER_IDS.includes(input.tower)) throw new DomainError('VALIDATION', `tower: ${TOWER_IDS.join(' | ')}`);
    const name = (input.name ?? '').trim();
    if (!name || name.length > 60) throw new DomainError('VALIDATION', 'name: 1..60 символов');
    const baseId = this.kernel.newId();
    this.kernel.commit('BASE_FOUNDED', {
      baseId,
      tower: input.tower,
      name,
      description: (input.description ?? '').trim(),
      x: input.x ?? 0,
      y: input.y ?? 0,
      interests: this.topics(input.interests ?? []),
    });
    return this.w.bases.get(baseId)!;
  }

  moveBase(baseId: string, x: number, y: number) {
    this.base(baseId);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new DomainError('VALIDATION', 'x, y: числа');
    this.kernel.commit('BASE_MOVED', { baseId, x, y });
    return this.base(baseId);
  }

  /** Подписка базы на темы хаба («станция подписывается на интересующие события»). */
  setInterests(baseId: string, interests: string[]) {
    this.base(baseId);
    this.kernel.commit('BASE_INTERESTS_SET', { baseId, interests: this.topics(interests) });
    return this.base(baseId);
  }

  /** Правило базы: при аномалии темы — опубликовать задание из шаблона. */
  setReaction(baseId: string, input: { id?: string; topic: string; template: TaskDraft; cooldownMs?: number }) {
    this.base(baseId);
    const topic = normalizeTopic(input.topic ?? '');
    if (!topic) throw new DomainError('VALIDATION', 'topic обязателен');
    const id = input.id ?? this.kernel.newId();
    this.kernel.commit('BASE_REACTION_SET', {
      baseId,
      reaction: { id, topic, template: input.template, cooldownMs: input.cooldownMs ?? 6 * 3600_000 },
    });
    return this.base(baseId).reactions.find((r) => r.id === id)!;
  }

  // ------------------------------------------------------------------ хаб

  /** «Сообщение в космос». Хештеги становятся темами и попадают в счётчики. */
  postMessage(actor: Actor, text: string, baseId: string | null = null) {
    this.player(actor.playerId);
    if (actor.characterId) this.ownedCharacter(actor.playerId, actor.characterId);
    if (baseId) this.base(baseId);
    const clean = (text ?? '').trim();
    if (!clean || clean.length > 1000) throw new DomainError('VALIDATION', 'text: 1..1000 символов');
    const id = this.kernel.newId();
    this.kernel.commit('SIGNAL_POSTED', {
      signal: {
        id,
        kind: 'MESSAGE',
        text: clean,
        topics: extractTopics(clean),
        actor: { playerId: actor.playerId, characterId: actor.characterId ?? null },
        baseId,
      },
    });
    return this.w.signals.find((s) => s.id === id)!;
  }

  // ------------------------------------------------------------------ задания

  publishTask(baseId: string, draft: TaskDraft) {
    return publishTask(this.kernel, baseId, draft);
  }

  /** Новая витрина базы: прежняя закрывается (история сохраняется), открытые задания архивируются. */
  publishRotation(baseId: string, input: { title: string; durationSec?: number; tasks: TaskDraft[] }) {
    const base = this.base(baseId);
    if (!input.tasks?.length) throw new DomainError('VALIDATION', 'tasks: нужен хотя бы один черновик');
    if (!(input.title ?? '').trim()) throw new DomainError('VALIDATION', 'title обязателен');
    if (base.activeRotationId) {
      this.kernel.commit('ROTATION_ENDED', { rotationId: base.activeRotationId, baseId, reason: 'REPLACED' });
    }
    const rotationId = this.kernel.newId();
    this.kernel.commit('ROTATION_STARTED', {
      rotationId,
      baseId,
      title: input.title.trim(),
      endsAt: input.durationSec ? this.now + input.durationSec * 1000 : null,
    });
    for (const draft of input.tasks) publishTask(this.kernel, baseId, draft, { rotationId });
    return this.w.rotations.get(rotationId)!;
  }

  endRotation(baseId: string, reason = 'MANUAL') {
    const base = this.base(baseId);
    if (!base.activeRotationId) throw new DomainError('BAD_STATE', 'У базы нет активной витрины');
    this.kernel.commit('ROTATION_ENDED', { rotationId: base.activeRotationId, baseId, reason });
  }

  archiveTask(taskId: string) {
    const t = this.task(taskId);
    if (t.status !== 'OPEN') throw new DomainError('BAD_STATE', `Задание в статусе ${t.status}`);
    this.kernel.commit('TASK_ARCHIVED', { taskId, baseId: t.baseId, reason: 'MANUAL' });
  }

  createProject(baseId: string, input: { title: string; steps: ProjectStepDef[] }) {
    this.base(baseId);
    const title = (input.title ?? '').trim();
    if (!title) throw new DomainError('VALIDATION', 'title обязателен');
    if (!input.steps?.length) throw new DomainError('VALIDATION', 'steps: нужен хотя бы один шаг');
    const ids = new Map<string, string>();
    for (const s of input.steps) {
      if (!s.key || ids.has(s.key)) throw new DomainError('VALIDATION', `Шаг: ключ пуст или повторяется (${s.key})`);
      ids.set(s.key, this.kernel.newId());
    }
    const steps: ProjectStep[] = input.steps.map((s) => {
      const dependsOn = (s.dependsOn ?? []).map((k) => {
        const id = ids.get(k);
        if (!id) throw new DomainError('VALIDATION', `Шаг ${s.key}: неизвестная зависимость ${k}`);
        return id;
      });
      return {
        id: ids.get(s.key)!,
        key: s.key,
        title: s.title,
        dependsOn,
        task: s.task,
        completionsRequired: Math.max(1, s.completionsRequired ?? 1),
        status: 'LOCKED',
        taskId: null,
      };
    });
    this.assertAcyclic(steps);
    const project: Project = {
      id: this.kernel.newId(),
      baseId,
      title,
      steps,
      status: 'ACTIVE',
      createdAt: this.now,
    };
    this.kernel.commit('PROJECT_CREATED', { project });
    return this.w.projects.get(project.id)!;
  }

  // ------------------------------------------------------------------ закрепление

  /**
   * CLAIM: закрепить задание за парой «игрок + персонаж».
   * Атомарно: проверка и запись выполняются синхронно в одном ходе.
   */
  claim(taskId: string, playerId: string, characterId: string, opts: { stay?: boolean } = {}): Assignment {
    const task = this.task(taskId);
    const ch = this.ownedCharacter(playerId, characterId);
    const now = this.now;

    if (task.status !== 'OPEN') throw new DomainError('TASK_CLOSED', `Задание закрыто (${task.status})`);

    const busy = this.w.activeAssignmentOf(ch.id);
    if (busy) throw new DomainError('CHARACTER_BUSY', `${ch.name} уже занят другим заданием`);

    if (ch.breakerOpenUntil !== null && ch.breakerOpenUntil > now) {
      throw new DomainError('BREAKER_OPEN', `${ch.name} отдыхает до ${new Date(ch.breakerOpenUntil).toISOString()}`);
    }
    if (ch.location !== null && ch.location !== task.baseId) {
      throw new DomainError('CHARACTER_STATIONED', `${ch.name} оставлен на другой базе — сначала отзовите`);
    }

    const mine = this.w.assignmentsOfTask(task.id).filter((a) => a.characterId === ch.id && WORKED.includes(a.status));
    const today = dayKey(now, this.kernel.config.dayOffsetMin);
    if (task.repeat === 'ONCE' && mine.length > 0) {
      throw new DomainError('CONFLICT', `${ch.name} уже брался за это задание`);
    }
    if (task.repeat === 'DAILY' && mine.some((a) => a.dayKey === today)) {
      throw new DomainError('ALREADY_DONE_TODAY', `${ch.name} уже выполнял это сегодня`);
    }

    const occupied = this.w.occupancy(task.id);
    if (task.slots !== null) {
      const taken = occupied + (task.kind === 'ORDER' ? task.completedCount : 0);
      if (taken >= task.slots) throw new DomainError('NO_FREE_SLOT', 'Свободных мест нет');
    }

    const assignment: Assignment = {
      id: this.kernel.newId(),
      taskId: task.id,
      baseId: task.baseId,
      playerId,
      characterId: ch.id,
      status: 'ACTIVE',
      claimedAt: now,
      leaseUntil: now + task.leaseSec * 1000,
      lastProgressAt: now,
      submittedAt: null,
      resolvedAt: null,
      stay: opts.stay ?? false,
      dayKey: today,
      notes: [],
    };
    this.kernel.commit('ASSIGNMENT_CLAIMED', { assignment });
    return this.w.assignments.get(assignment.id)!;
  }

  /** Пульс: продлевает удержание задания. */
  progress(assignmentId: string, playerId: string, note?: string) {
    const a = this.ownAssignment(assignmentId, playerId, ['ACTIVE']);
    const task = this.task(a.taskId);
    this.kernel.commit('ASSIGNMENT_PROGRESS', {
      ...this.ref(a),
      note: note?.trim() || null,
      leaseUntil: this.now + task.leaseSec * 1000,
    });
    return this.assignment(assignmentId);
  }

  submit(assignmentId: string, playerId: string, input: { note?: string; stay?: boolean } = {}) {
    const a = this.ownAssignment(assignmentId, playerId, ['ACTIVE']);
    this.kernel.commit('ASSIGNMENT_SUBMITTED', {
      ...this.ref(a),
      note: input.note?.trim() || null,
      stay: input.stay ?? a.stay,
    });
    return this.assignment(assignmentId);
  }

  release(assignmentId: string, playerId: string) {
    const a = this.ownAssignment(assignmentId, playerId, ['ACTIVE']);
    this.kernel.commit('ASSIGNMENT_RELEASED', this.ref(a));
    return this.assignment(assignmentId);
  }

  verify(assignmentId: string, reviewerId: string) {
    const a = this.reviewable(assignmentId, reviewerId);
    this.kernel.commit('ASSIGNMENT_VERIFIED', { ...this.ref(a), reviewerId });
    return this.assignment(assignmentId);
  }

  reject(assignmentId: string, reviewerId: string, reason?: string) {
    const a = this.reviewable(assignmentId, reviewerId);
    const task = this.task(a.taskId);
    this.kernel.commit('ASSIGNMENT_REJECTED', {
      ...this.ref(a),
      reason: reason?.trim() || null,
      leaseUntil: this.now + task.leaseSec * 1000,
      reviewerId,
    });
    return this.assignment(assignmentId);
  }

  // ------------------------------------------------------------------ участники базы

  /** Оставить персонажа на базе (нанят / агент / оставлен по квесту). */
  station(baseId: string, playerId: string, characterId: string, source: ParticipantSource = 'HIRED') {
    this.base(baseId);
    const ch = this.ownedCharacter(playerId, characterId);
    if (!['QUEST', 'AGENT', 'HIRED'].includes(source)) throw new DomainError('VALIDATION', 'source: QUEST|AGENT|HIRED');
    if (this.w.activeAssignmentOf(ch.id)) throw new DomainError('CHARACTER_BUSY', `${ch.name} занят заданием`);
    if (ch.location && ch.location !== baseId) {
      this.kernel.commit('PARTICIPANT_LEFT', { baseId: ch.location, characterId: ch.id, reason: 'MOVED' });
    }
    this.kernel.commit('PARTICIPANT_JOINED', { baseId, characterId: ch.id, source });
    return this.w.participantsOf(baseId);
  }

  recall(playerId: string, characterId: string) {
    const ch = this.ownedCharacter(playerId, characterId);
    if (!ch.location) throw new DomainError('BAD_STATE', `${ch.name} не закреплён ни за одной базой`);
    this.kernel.commit('PARTICIPANT_LEFT', { baseId: ch.location, characterId: ch.id, reason: 'RECALLED' });
    return this.w.characters.get(ch.id)!;
  }

  tick() {
    this.kernel.tick();
  }

  // ------------------------------------------------------------------ запросы

  map() {
    const now = this.now;
    return [...this.w.bases.values()].map((b) => {
      const tasks = [...this.w.tasks.values()].filter((t) => t.baseId === b.id);
      const open = tasks.filter((t) => t.status === 'OPEN');
      const people = this.w.participantsOf(b.id);
      return {
        id: b.id,
        tower: b.tower,
        towerName: TOWERS[b.tower].name,
        emoji: TOWERS[b.tower].emoji,
        currency: TOWERS[b.tower].currency,
        theme: TOWERS[b.tower].theme,
        name: b.name,
        x: b.x,
        y: b.y,
        interests: b.interests,
        openTasks: open.length,
        orders: open.filter((t) => t.kind === 'ORDER').length,
        repeatables: open.filter((t) => t.kind === 'REPEATABLE').length,
        activeWorkers: tasks.reduce((n, t) => n + this.w.occupancy(t.id), 0),
        participants: people.length,
        rotation: b.activeRotationId ? (this.w.rotations.get(b.activeRotationId)?.title ?? null) : null,
        topTopics: this.counters.top(`base:${b.id}`, 'topic:', now, 3).map((r) => ({
          topic: r.key.slice(6),
          count: r.current,
        })),
      };
    });
  }

  baseView(baseId: string) {
    const b = this.base(baseId);
    const now = this.now;
    const tasks = [...this.w.tasks.values()]
      .filter((t) => t.baseId === baseId)
      .map((t) => ({ ...t, occupied: this.w.occupancy(t.id) }));
    return {
      base: b,
      tower: TOWERS[b.tower],
      tasks: {
        open: tasks.filter((t) => t.status === 'OPEN'),
        closed: tasks.filter((t) => t.status !== 'OPEN').slice(-50),
      },
      rotations: [...this.w.rotations.values()].filter((r) => r.baseId === baseId).sort((a, c) => c.startedAt - a.startedAt),
      participants: this.w.participantsOf(baseId).map((p) => ({ ...p, character: this.w.characters.get(p.characterId) })),
      projects: [...this.w.projects.values()].filter((p) => p.baseId === baseId),
      counters: {
        topics: this.counters.top(`base:${baseId}`, 'topic:', now, 20),
        events: this.counters.top(`base:${baseId}`, 'event:', now, 20),
      },
    };
  }

  /** История «трубы»: новые сверху, курсор `before` — seq последнего полученного. */
  listSignals(q: { before?: number; limit?: number; topic?: string; baseId?: string; kind?: string } = {}) {
    const limit = Math.min(Math.max(q.limit ?? 50, 1), 200);
    const topic = q.topic ? normalizeTopic(q.topic) : null;
    const out = [];
    for (let i = this.w.signals.length - 1; i >= 0 && out.length < limit; i--) {
      const s = this.w.signals[i];
      if (q.before !== undefined && s.seq >= q.before) continue;
      if (topic && !s.topics.includes(topic)) continue;
      if (q.baseId && s.baseId !== q.baseId) continue;
      if (q.kind && s.kind !== q.kind) continue;
      out.push(s);
    }
    return { items: out, nextBefore: out.length === limit ? out[out.length - 1].seq : null };
  }

  hubCounters() {
    const now = this.now;
    return {
      windowMs: this.kernel.config.windowMs,
      messages: this.counters.count('hub', 'messages', now),
      topics: this.counters.top('hub', 'topic:', now, 30),
    };
  }

  profile(playerId: string) {
    const player = this.player(playerId);
    const now = this.now;
    const characters = [...this.w.characters.values()]
      .filter((c) => c.playerId === playerId)
      .map((c) => ({
        ...c,
        busyWith: this.w.activeAssignmentOf(c.id),
        breakerOpen: c.breakerOpenUntil !== null && c.breakerOpenUntil > now,
      }));
    const mine = [...this.w.assignments.values()].filter((a) => a.playerId === playerId);
    const wallet = this.w.walletOf(`player:${playerId}`);
    return {
      player,
      wallet: Object.entries(wallet).map(([code, amount]) => ({
        code,
        amount,
        tower: TOWER_IDS.find((t) => TOWERS[t].currency.code === code) ?? null,
      })),
      characters,
      stats: {
        completed: mine.filter((a) => a.status === 'VERIFIED').length,
        active: mine.filter((a) => OCCUPYING.includes(a.status)).length,
        expired: mine.filter((a) => a.status === 'EXPIRED').length,
        released: mine.filter((a) => a.status === 'RELEASED').length,
      },
      activeAssignments: mine.filter((a) => OCCUPYING.includes(a.status)),
      history: (this.w.history.get(playerId) ?? []).slice(-50).reverse(),
    };
  }

  // ------------------------------------------------------------------ helpers

  player(id: string) {
    const p = this.w.players.get(id);
    if (!p) throw new DomainError('NOT_FOUND', `Игрок ${id} не найден`);
    return p;
  }
  base(id: string): SpaceBase {
    const b = this.w.bases.get(id);
    if (!b) throw new DomainError('NOT_FOUND', `База ${id} не найдена`);
    return b;
  }
  task(id: string) {
    const t = this.w.tasks.get(id);
    if (!t) throw new DomainError('NOT_FOUND', `Задание ${id} не найдено`);
    return t;
  }
  assignment(id: string) {
    const a = this.w.assignments.get(id);
    if (!a) throw new DomainError('NOT_FOUND', `Закрепление ${id} не найдено`);
    return a;
  }
  private ownedCharacter(playerId: string, characterId: string) {
    this.player(playerId);
    const c = this.w.characters.get(characterId);
    if (!c) throw new DomainError('NOT_FOUND', `Персонаж ${characterId} не найден`);
    if (c.playerId !== playerId) throw new DomainError('FORBIDDEN', 'Это не ваш персонаж');
    return c;
  }
  private ownAssignment(id: string, playerId: string, allowed: Assignment['status'][]) {
    const a = this.assignment(id);
    if (a.playerId !== playerId) throw new DomainError('FORBIDDEN', 'Это закрепление принадлежит другому игроку');
    if (!allowed.includes(a.status)) throw new DomainError('BAD_STATE', `Закрепление в статусе ${a.status}`);
    return a;
  }
  private reviewable(id: string, reviewerId: string) {
    this.player(reviewerId);
    const a = this.assignment(id);
    if (a.status !== 'SUBMITTED') throw new DomainError('BAD_STATE', `Закрепление в статусе ${a.status}`);
    if (!this.kernel.config.allowSelfReview && a.playerId === reviewerId) {
      throw new DomainError('FORBIDDEN', 'Нельзя принимать собственную работу');
    }
    return a;
  }
  private ref(a: Assignment) {
    return {
      assignmentId: a.id,
      taskId: a.taskId,
      baseId: a.baseId,
      playerId: a.playerId,
      characterId: a.characterId,
    };
  }
  private topics(list: string[]) {
    return [...new Set(list.map(normalizeTopic).filter(Boolean))];
  }
  private assertAcyclic(steps: ProjectStep[]) {
    const byId = new Map(steps.map((s) => [s.id, s]));
    const state = new Map<string, 1 | 2>();
    const visit = (id: string) => {
      if (state.get(id) === 2) return;
      if (state.get(id) === 1) throw new DomainError('VALIDATION', 'Зависимости шагов образуют цикл');
      state.set(id, 1);
      for (const d of byId.get(id)!.dependsOn) visit(d);
      state.set(id, 2);
    };
    steps.forEach((s) => visit(s.id));
  }
}
