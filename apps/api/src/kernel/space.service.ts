import { DomainError } from '../domain/errors';
import { TOWERS, TOWER_IDS } from '../domain/catalog';
import { composeActiveEpochsContext, SPACE_THEMES, VALID_SPACE_THEMES } from '../domain/themes';
import { dayKey, extractTopics, normalizeTopic } from '../domain/topics';
import {
  AchievementDef,
  AchievementRarity,
  Actor,
  Assignment,
  Character,
  CharacterLocation,
  ChronicleCategory,
  ChronicleEvent,
  Epoch,
  EpochPalette,
  EpochStatus,
  IssuedAchievement,
  ParticipantSource,
  Project,
  ProjectStep,
  ProjectStepDef,
  SpaceBase,
  SpaceTheme,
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
      .map((c) => this.enrichCharacter(c, now));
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
      achievements: this.listIssuedAchievements({ playerId, limit: 100 }),
    };
  }

  // ------------------------------------------------------------------ персонажи: присутствие, локация, путь

  listCharacters() {
    const now = this.now;
    return [...this.w.characters.values()].map((c) => this.enrichCharacter(c, now));
  }

  characterPresence(characterId: string) {
    const c = this.character(characterId);
    const now = this.now;
    const busy = this.w.activeAssignmentOf(c.id);
    const activeTask = busy ? (this.w.tasks.get(busy.taskId) ?? null) : null;
    const activeBase = busy ? (this.w.bases.get(busy.baseId) ?? null) : null;
    return {
      character: this.enrichCharacter(c, now),
      status: this.characterStatus(c, now),
      location: c.mapLocation,
      activeAssignment: busy
        ? {
            ...busy,
            taskTitle: activeTask?.title ?? busy.taskId,
            baseName: activeBase?.name ?? busy.baseId,
          }
        : null,
      recentActions: this.w.recentActionsOfCharacter(c.id, 25),
      achievements: this.w.achievementsOfCharacter(c.id).slice().reverse(),
      path: this.w.pathOfCharacter(c.id),
    };
  }

  moveCharacter(
    characterId: string,
    input: { baseId?: string | null; stationId?: string | null; x?: number; y?: number; note?: string },
  ) {
    const c = this.character(characterId);
    const now = this.now;
    let location: CharacterLocation;

    if (input.baseId) {
      const b = this.base(input.baseId);
      location = {
        kind: 'BASE',
        baseId: b.id,
        stationId: null,
        label: b.name,
        emoji: TOWERS[b.tower].emoji,
        tower: b.tower,
        x: b.x,
        y: b.y,
        updatedAt: now,
      };
    } else if (input.stationId) {
      const st = this.w.stationNodes.get(input.stationId);
      if (!st) throw new DomainError('NOT_FOUND', `Станция ${input.stationId} не найдена`);
      location = {
        kind: 'STATION',
        baseId: null,
        stationId: st.id,
        label: st.title,
        emoji: st.emoji,
        tower: st.towerElement,
        x: st.x,
        y: st.y,
        updatedAt: now,
      };
    } else {
      const x = Number.isFinite(input.x) ? Number(input.x) : c.mapLocation.x;
      const y = Number.isFinite(input.y) ? Number(input.y) : c.mapLocation.y;
      location = {
        kind: 'ORBIT',
        baseId: null,
        stationId: null,
        label: 'Свободная орбита Космоса',
        emoji: '✨',
        tower: null,
        x: Math.round(x),
        y: Math.round(y),
        updatedAt: now,
      };
    }

    this.kernel.commit('CHARACTER_MOVED', {
      characterId: c.id,
      playerId: c.playerId,
      location,
      note: input.note?.trim() || null,
    });
    return this.characterPresence(c.id);
  }

  // ------------------------------------------------------------------ эпохи и темы

  listThemes() {
    return Object.values(SPACE_THEMES);
  }

  listEpochs(status?: EpochStatus) {
    return [...this.w.epochs.values()]
      .filter((e) => !status || e.status === status)
      .sort((a, b) => b.priority - a.priority || b.startsAt - a.startsAt);
  }

  activeEpochsContext() {
    return composeActiveEpochsContext(this.w.activeEpochs(), this.w.spaceCenter, this.now);
  }

  createEpoch(input: {
    id?: string;
    slug?: string;
    hashtag?: string;
    title: string;
    description?: string;
    emoji?: string;
    startsAt?: number;
    endsAt?: number | null;
    status?: EpochStatus;
    priority?: number;
    themes?: SpaceTheme[];
    palette?: Partial<EpochPalette>;
    tags?: string[];
    announcement?: string;
    createdBy?: string;
  }): Epoch {
    const title = (input.title ?? '').trim();
    if (!title || title.length > 80) throw new DomainError('VALIDATION', 'title: 1..80 символов');
    const now = this.now;
    const startsAt = Number.isFinite(input.startsAt) ? Number(input.startsAt) : now;
    const endsAt = input.endsAt !== undefined && input.endsAt !== null && Number.isFinite(input.endsAt) ? Number(input.endsAt) : null;
    if (endsAt !== null && endsAt <= startsAt) {
      throw new DomainError('VALIDATION', 'endsAt должен быть позже startsAt');
    }

    const themes = (input.themes ?? ['cyberpunk']).filter((t): t is SpaceTheme => VALID_SPACE_THEMES.has(t));
    if (themes.length === 0) themes.push('cosmos');

    const basePalette = SPACE_THEMES[themes[0]].tokens;
    const slug = (input.slug ?? title)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9а-яё_-]+/gi, '-')
      .replace(/^-+|-+$/g, '') || `epoch-${this.kernel.newId().slice(0, 6)}`;
    const hashtag = normalizeTopic(input.hashtag ?? slug) || slug;

    const id = input.id?.trim() || `epoch-${slug}-${this.kernel.newId().slice(0, 4)}`;
    if (this.w.epochs.has(id)) throw new DomainError('CONFLICT', `Эпоха ${id} уже существует`);

    const status: EpochStatus =
      input.status ?? (startsAt > now ? 'SCHEDULED' : 'ACTIVE');

    const epoch: Epoch = {
      id,
      slug,
      hashtag,
      title,
      description: (input.description ?? '').trim(),
      emoji: (input.emoji ?? SPACE_THEMES[themes[0]].emoji).trim() || '🌌',
      startsAt,
      endsAt,
      status,
      priority: Number.isFinite(input.priority) ? Number(input.priority) : 10,
      themes,
      palette: {
        primary: input.palette?.primary || basePalette['--epoch-primary'],
        secondary: input.palette?.secondary || basePalette['--epoch-secondary'],
        accent: input.palette?.accent || basePalette['--epoch-accent'],
        glow: input.palette?.glow || basePalette['--epoch-glow'],
      },
      tags: this.topics(input.tags ?? [hashtag, slug, ...themes]),
      announcement: (input.announcement ?? `Эпоха «${title}» активна в общей шине Lemon Space!`).trim(),
      createdBy: (input.createdBy ?? 'master').trim() || 'master',
      createdAt: now,
      updatedAt: now,
    };

    this.kernel.commit('EPOCH_CREATED', { epoch });
    return this.w.epochs.get(id)!;
  }

  updateEpoch(
    epochId: string,
    patch: Partial<Omit<Epoch, 'id' | 'createdAt'>>,
  ): Epoch {
    const ep = this.epoch(epochId);
    const clean: Partial<Omit<Epoch, 'id' | 'createdAt'>> = {};
    if (typeof patch.title === 'string' && patch.title.trim()) clean.title = patch.title.trim();
    if (typeof patch.hashtag === 'string' && patch.hashtag.trim()) {
      const h = normalizeTopic(patch.hashtag);
      if (h) clean.hashtag = h;
    }
    if (typeof patch.description === 'string') clean.description = patch.description.trim();
    if (typeof patch.emoji === 'string' && patch.emoji.trim()) clean.emoji = patch.emoji.trim();
    if (typeof patch.announcement === 'string') clean.announcement = patch.announcement.trim();
    if (Number.isFinite(patch.priority)) clean.priority = Number(patch.priority);
    if (Number.isFinite(patch.startsAt)) clean.startsAt = Number(patch.startsAt);
    if (patch.endsAt === null || Number.isFinite(patch.endsAt)) clean.endsAt = patch.endsAt ?? null;
    if (Array.isArray(patch.themes)) {
      const valid = patch.themes.filter((t): t is SpaceTheme => VALID_SPACE_THEMES.has(t));
      if (valid.length > 0) clean.themes = valid;
    }
    if (Array.isArray(patch.tags)) clean.tags = this.topics(patch.tags);
    if (patch.palette) clean.palette = { ...ep.palette, ...patch.palette };
    if (patch.status === 'SCHEDULED' || patch.status === 'ACTIVE' || patch.status === 'ENDED') {
      clean.status = patch.status;
    }
    this.kernel.commit('EPOCH_UPDATED', { epochId, patch: clean });
    return this.epoch(epochId);
  }

  activateEpoch(epochId: string): Epoch {
    this.epoch(epochId);
    this.kernel.commit('EPOCH_ACTIVATED', { epochId });
    return this.epoch(epochId);
  }

  endEpoch(epochId: string, reason?: string): Epoch {
    this.epoch(epochId);
    this.kernel.commit('EPOCH_ENDED', { epochId, reason });
    return this.epoch(epochId);
  }

  epochView(idOrSlug: string) {
    const ep = this.resolveEpoch(idOrSlug);
    const epTag = normalizeTopic(ep.hashtag || ep.slug);
    const epSlug = normalizeTopic(ep.slug);
    const tagSet = new Set(this.topics([epTag, epSlug, ...ep.tags]));

    const isHashtagAttached = (tags: string[], text: string) => {
      const normalized = new Set(tags.map(normalizeTopic));
      for (const t of extractTopics(text)) normalized.add(t);
      return normalized.has(epTag) || normalized.has(epSlug);
    };

    const feed = this.w.chronicle
      .filter((c) => c.epochIds.includes(ep.id))
      .slice()
      .reverse()
      .map((c) => ({
        ...c,
        attachedByHashtag: isHashtagAttached(c.tags, `${c.title} ${c.summary}`),
      }));

    const achievements = this.w.issuedAchievements
      .filter((a) => a.epochIds.includes(ep.id))
      .slice()
      .reverse();

    const tasks = [...this.w.tasks.values()]
      .filter((t) => t.tags.some((tg) => tagSet.has(normalizeTopic(tg))))
      .map((t) => ({
        ...t,
        baseName: this.w.bases.get(t.baseId)?.name ?? t.baseId,
      }));

    const participants = this.w.epochParticipants(ep.id);

    return {
      epoch: ep,
      themeDescriptors: ep.themes.map((t) => SPACE_THEMES[t]).filter(Boolean),
      summary: {
        totalFeed: feed.length,
        hashtagAttachedCount: feed.filter((f) => f.attachedByHashtag).length,
        achievementsCount: achievements.length,
        tasksCount: tasks.length,
        participantsCount: participants.length,
      },
      feed,
      achievements,
      tasks,
      participants,
    };
  }

  addEpochFeedEntry(
    idOrSlug: string,
    input: {
      title: string;
      summary?: string;
      characterId?: string | null;
      playerId?: string | null;
      authorName?: string;
      sourceProject?: string;
      scope?: 'EPOCH' | 'GLOBAL';
      tags?: string[];
      awardAchievement?: boolean;
    },
  ) {
    const ep = this.resolveEpoch(idOrSlug);
    const title = (input.title ?? '').trim();
    if (!title) throw new DomainError('VALIDATION', 'title обязателен');

    const ch = input.characterId ? this.character(input.characterId) : null;
    const player = input.playerId ? this.player(input.playerId) : ch ? this.w.players.get(ch.playerId) ?? null : null;
    const scope = input.scope === 'GLOBAL' ? 'GLOBAL' : 'EPOCH';
    const hashtag = normalizeTopic(ep.hashtag || ep.slug);
    const mergedTags = this.topics([hashtag, ...(input.tags ?? [])]);
    const summaryText = (input.summary ?? title).trim();
    const decoratedSummary = summaryText.toLowerCase().includes(`#${hashtag}`)
      ? summaryText
      : `${summaryText} #${hashtag}`;

    const id = `chr-${this.kernel.newId().slice(0, 10)}`;
    const event: Omit<ChronicleEvent, 'seq' | 'at'> = {
      id,
      sourceProject: (input.sourceProject ?? 'lemon-space').trim() || 'lemon-space',
      category: 'IDEA',
      type: scope === 'GLOBAL' ? 'ECOSYSTEM_HIGHLIGHT' : 'EPOCH_HIGHLIGHT',
      title,
      summary: decoratedSummary,
      actor: ch || player || input.authorName
        ? {
            playerId: player?.id ?? null,
            characterId: ch?.id ?? null,
            actorId: ch?.id ?? null,
            name: ch?.name ?? player?.displayName ?? input.authorName?.trim() ?? 'Мастер',
          }
        : null,
      baseId: ch?.mapLocation.baseId ?? null,
      stationId: ch?.mapLocation.stationId ?? null,
      epochIds: scope === 'GLOBAL' ? Array.from(new Set([...this.w.activeEpochIds(), ep.id])) : [ep.id],
      tags: mergedTags,
      meta: { epochScope: scope, highlight: true, attachedByHashtag: true },
    };

    const committed = this.kernel.commit('CHRONICLE_EVENT_RECORDED', { event });

    if (scope === 'GLOBAL' && player) {
      this.kernel.commit('SIGNAL_POSTED', {
        signal: {
          id: this.kernel.newId(),
          kind: 'MESSAGE',
          text: `${title} — ${decoratedSummary}`,
          topics: mergedTags,
          actor: { playerId: player.id, characterId: ch?.id ?? null },
          baseId: ch?.mapLocation.baseId ?? null,
        },
      });
    }

    if (input.awardAchievement && ch) {
      this.emitAchievement({
        code: `epoch-${hashtag}`,
        title: `Отличие: ${ep.title}`,
        description: title,
        icon: ep.emoji,
        rarity: 'RARE',
        points: 40,
        characterId: ch.id,
        sourceProject: event.sourceProject,
        reason: `Отличился в эпохе «${ep.title}»: ${title}`,
      });
    }

    return {
      entry: this.w.chronicle.find((c) => c.seq === committed.seq)!,
      view: this.epochView(ep.id),
    };
  }

  addEpochParticipant(
    idOrSlug: string,
    input: {
      characterId?: string | null;
      actorId?: string | null;
      name?: string;
      emoji?: string;
      role?: string | null;
      note?: string | null;
    },
  ) {
    const ep = this.resolveEpoch(idOrSlug);
    const ch = input.characterId ? this.character(input.characterId) : null;
    const name = (input.name ?? ch?.name ?? '').trim();
    if (!name) throw new DomainError('VALIDATION', 'Укажите characterId или name участника');

    this.kernel.commit('EPOCH_PARTICIPANT_ADDED', {
      epochId: ep.id,
      characterId: ch?.id ?? null,
      playerId: ch?.playerId ?? null,
      actorId: input.actorId ?? ch?.id ?? null,
      name,
      emoji: (input.emoji ?? ch?.emoji ?? '✨').trim() || '✨',
      role: input.role?.trim() || null,
      note: input.note?.trim() || `Добавлен в список участников эпохи «${ep.title}»`,
    });
    return this.epochView(ep.id);
  }

  private resolveEpoch(idOrSlug: string): Epoch {
    const direct = this.w.epochs.get(idOrSlug);
    if (direct) return direct;
    const clean = normalizeTopic(idOrSlug);
    for (const ep of this.w.epochs.values()) {
      if (ep.slug.toLowerCase() === idOrSlug.toLowerCase() || normalizeTopic(ep.hashtag) === clean) {
        return ep;
      }
    }
    throw new DomainError('NOT_FOUND', `Эпоха ${idOrSlug} не найдена`);
  }

  // ------------------------------------------------------------------ эмитент достижений

  listAchievementDefinitions() {
    return [...this.w.achievementDefs.values()];
  }

  defineAchievement(input: {
    code: string;
    title: string;
    description?: string;
    icon?: string;
    rarity?: AchievementRarity;
    points?: number;
    epochId?: string | null;
    project?: string;
  }): AchievementDef {
    const code = (input.code ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const title = (input.title ?? '').trim();
    if (!code || !title) throw new DomainError('VALIDATION', 'code и title обязательны');
    const existing = [...this.w.achievementDefs.values()].find((d) => d.code === code);
    if (existing) throw new DomainError('CONFLICT', `Достижение с кодом ${code} уже определено`);

    const definition: AchievementDef = {
      id: `ach-def-${this.kernel.newId().slice(0, 8)}`,
      code,
      title,
      description: (input.description ?? '').trim() || title,
      icon: (input.icon ?? '🏅').trim() || '🏅',
      rarity: input.rarity ?? 'COMMON',
      points: Number.isFinite(input.points) ? Math.max(0, Number(input.points)) : 25,
      epochId: input.epochId ?? null,
      project: (input.project ?? 'lemon-space').trim() || 'lemon-space',
      createdAt: this.now,
    };
    this.kernel.commit('ACHIEVEMENT_DEFINED', { definition });
    return this.w.achievementDefs.get(definition.id)!;
  }

  listIssuedAchievements(
    q: {
      characterId?: string;
      playerId?: string;
      epochId?: string;
      project?: string;
      code?: string;
      limit?: number;
    } = {},
  ) {
    const limit = Math.min(Math.max(q.limit ?? 100, 1), 500);
    const out: IssuedAchievement[] = [];
    for (let i = this.w.issuedAchievements.length - 1; i >= 0 && out.length < limit; i--) {
      const a = this.w.issuedAchievements[i];
      if (q.characterId && a.characterId !== q.characterId) continue;
      if (q.playerId && a.playerId !== q.playerId) continue;
      if (q.epochId && !a.epochIds.includes(q.epochId)) continue;
      if (q.project && a.sourceProject !== q.project) continue;
      if (q.code && a.code !== q.code) continue;
      out.push(a);
    }
    return out;
  }

  emitAchievement(input: {
    definitionId?: string;
    code?: string;
    title?: string;
    description?: string;
    icon?: string;
    rarity?: AchievementRarity;
    points?: number;
    characterId?: string | null;
    playerId?: string | null;
    recipientName?: string;
    issuer?: string;
    sourceProject?: string;
    reason?: string;
    allowDuplicate?: boolean;
    meta?: Record<string, unknown>;
  }): IssuedAchievement {
    const def = input.definitionId
      ? this.w.achievementDefs.get(input.definitionId)
      : input.code
        ? [...this.w.achievementDefs.values()].find((d) => d.code === input.code)
        : undefined;

    if (input.definitionId && !def) {
      throw new DomainError('NOT_FOUND', `Шаблон достижения ${input.definitionId} не найден`);
    }

    const ch = input.characterId ? this.character(input.characterId) : null;
    const player = input.playerId ? this.player(input.playerId) : ch ? this.w.players.get(ch.playerId) ?? null : null;

    const code = def?.code ?? (input.code?.trim().toLowerCase() || `custom-${this.kernel.newId().slice(0, 6)}`);
    const title = (input.title ?? def?.title ?? '').trim();
    if (!title) throw new DomainError('VALIDATION', 'Укажите code существующего достижения или title');

    if (ch && input.allowDuplicate === false && this.w.hasCharacterAchievement(ch.id, code)) {
      throw new DomainError('CONFLICT', `${ch.name} уже получил достижение ${code}`);
    }

    const recipientName =
      (input.recipientName ?? '').trim() ||
      (ch ? `${ch.emoji} ${ch.name}` : player ? player.displayName : 'Путник Экосистемы');

    const achievement: IssuedAchievement = {
      id: `ach-${this.kernel.newId().slice(0, 10)}`,
      achievementId: def?.id ?? null,
      code,
      title,
      description: (input.description ?? def?.description ?? title).trim(),
      icon: (input.icon ?? def?.icon ?? '🏆').trim() || '🏆',
      rarity: input.rarity ?? def?.rarity ?? 'COMMON',
      points: Number.isFinite(input.points) ? Math.max(0, Number(input.points)) : (def?.points ?? 25),
      characterId: ch?.id ?? null,
      playerId: player?.id ?? null,
      recipientName,
      issuer: (input.issuer ?? 'Genesis Эмитент').trim() || 'Genesis Эмитент',
      sourceProject: (input.sourceProject ?? def?.project ?? 'lemon-space').trim() || 'lemon-space',
      reason: (input.reason ?? 'Выдано эмитентом достижений').trim(),
      epochIds: this.w.activeEpochIds(),
      location: ch ? { ...ch.mapLocation } : null,
      meta: input.meta,
      issuedAt: this.now,
    };

    this.kernel.commit('ACHIEVEMENT_ISSUED', { achievement });
    return achievement;
  }

  // ------------------------------------------------------------------ общая шина и шлюз хронологии

  publishChronicleEvent(input: {
    sourceProject: string;
    category?: ChronicleCategory;
    type?: string;
    title: string;
    summary?: string;
    actor?: {
      playerId?: string | null;
      characterId?: string | null;
      actorId?: string | null;
      name?: string | null;
    } | null;
    baseId?: string | null;
    stationId?: string | null;
    tags?: string[];
    meta?: Record<string, unknown>;
  }): ChronicleEvent {
    const sourceProject = (input.sourceProject ?? '').trim();
    const title = (input.title ?? '').trim();
    if (!sourceProject || !title) {
      throw new DomainError('VALIDATION', 'sourceProject и title обязательны для публикации в шину');
    }

    const id = `chr-${this.kernel.newId().slice(0, 10)}`;
    const event: Omit<ChronicleEvent, 'seq' | 'at'> = {
      id,
      sourceProject,
      category: input.category ?? 'CUSTOM',
      type: (input.type ?? 'EXTERNAL_EVENT').trim().toUpperCase(),
      title,
      summary: (input.summary ?? title).trim(),
      actor: input.actor ?? null,
      baseId: input.baseId ?? null,
      stationId: input.stationId ?? null,
      epochIds: this.w.activeEpochIds(),
      tags: this.topics(input.tags ?? [sourceProject]),
      meta: input.meta,
    };

    const ev = this.kernel.commit('CHRONICLE_EVENT_RECORDED', { event });
    return this.w.chronicle.find((c) => c.seq === ev.seq)!;
  }

  listChronicle(
    q: {
      before?: number;
      limit?: number;
      sourceProject?: string;
      category?: string;
      epochId?: string;
      characterId?: string;
      actorId?: string;
      type?: string;
    } = {},
  ) {
    const limit = Math.min(Math.max(q.limit ?? 60, 1), 300);
    const items: ChronicleEvent[] = [];
    for (let i = this.w.chronicle.length - 1; i >= 0 && items.length < limit; i--) {
      const c = this.w.chronicle[i];
      if (q.before !== undefined && c.seq >= q.before) continue;
      if (q.sourceProject && c.sourceProject !== q.sourceProject) continue;
      if (q.category && c.category !== q.category) continue;
      if (q.type && c.type !== q.type) continue;
      if (q.epochId && !c.epochIds.includes(q.epochId)) continue;
      if (q.characterId && c.actor?.characterId !== q.characterId) continue;
      if (q.actorId && c.actor?.actorId !== q.actorId && c.actor?.characterId !== q.actorId) continue;
      items.push(c);
    }
    return {
      items,
      nextBefore: items.length === limit ? items[items.length - 1].seq : null,
      activeEpochs: this.w.activeEpochs(),
    };
  }

  // ------------------------------------------------------------------ helpers

  private characterStatus(c: Character, now: number): 'RESTING' | 'WORKING' | 'STATIONED' | 'IDLE' {
    if (c.breakerOpenUntil !== null && c.breakerOpenUntil > now) return 'RESTING';
    if (this.w.activeAssignmentOf(c.id)) return 'WORKING';
    if (c.location) return 'STATIONED';
    return 'IDLE';
  }

  private enrichCharacter(c: Character, now: number) {
    return {
      ...c,
      status: this.characterStatus(c, now),
      busyWith: this.w.activeAssignmentOf(c.id),
      breakerOpen: c.breakerOpenUntil !== null && c.breakerOpenUntil > now,
      recentActions: this.w.recentActionsOfCharacter(c.id, 8),
      achievementsCount: this.w.achievementsOfCharacter(c.id).length,
    };
  }

  character(id: string) {
    const c = this.w.characters.get(id);
    if (!c) throw new DomainError('NOT_FOUND', `Персонаж ${id} не найден`);
    return c;
  }
  epoch(id: string) {
    const ep = this.w.epochs.get(id);
    if (!ep) throw new DomainError('NOT_FOUND', `Эпоха ${id} не найдена`);
    return ep;
  }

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
