import { Inject, Injectable } from '@nestjs/common';
import { SPACE_TOKEN } from '../api/space.controller';
import { DomainError } from '../domain/errors';
import {
  HallOfFameRecord,
  HeroicWaypoint,
  IdeaBoardNote,
  SpaceCenterState,
  StationNode,
  StationResident,
  StationVolumeMetrics,
  TowerAffiliation,
  WaypointApproval,
  WaypointStage,
} from '../domain/types';
import { Space } from '../kernel/create-space';
import { TOWERS } from '../domain/catalog';
import { TowersUpstreamClient } from '../towers/towers-upstream.client';
import { resolveTowerCatalogEntry, TOWER_CATALOG } from '../towers/towers.types';

const WAYPOINT_STAGES = new Set<WaypointStage>(['idea', 'active', 'review', 'done', 'rest']);
const NOTE_SEMANTIC_TYPES = new Set<IdeaBoardNote['semanticType']>(['thought', 'proposal', 'action']);

@Injectable()
export class IdeaMapService {
  constructor(
    @Inject(SPACE_TOKEN) private readonly space: Space,
    @Inject(TowersUpstreamClient) private readonly upstream: TowersUpstreamClient,
  ) {}

  private get kernel() {
    return this.space.kernel;
  }

  private get world() {
    return this.space.kernel.world;
  }

  private requireStation(stationId: string): StationNode {
    const st = this.world.stationNodes.get(stationId);
    if (!st) throw new DomainError('NOT_FOUND', `Станция не найдена: ${stationId}`);
    return st;
  }

  private requireWaypoint(waypointId: string): HeroicWaypoint {
    const wp = this.world.waypoints.get(waypointId);
    if (!wp) throw new DomainError('NOT_FOUND', `Точка пути не найдена: ${waypointId}`);
    return wp;
  }

  /** Снимок Карты Идей с лучшими данными апстримов (Tasks, Heroes, Boards). */
  async getSnapshot() {
    const [tasksRes, accountsRes, towersRes] = await Promise.all([
      this.upstream.listAllBoardTasks(),
      this.upstream.listAllTaskAccounts(),
      this.upstream.listHeroesTowers(),
    ]);

    return {
      world: {
        stations: [...this.world.stationNodes.values()].map((st) => this.withVolume(st)),
        waypoints: [...this.world.waypoints.values()],
        hallOfFame: [...this.world.hallOfFame],
        spaceCenter: this.world.spaceCenter,
      },
      catalog: TOWER_CATALOG,
      towers: towersRes.data ?? [],
      tasks: tasksRes.data ?? [],
      taskAccounts: accountsRes.data ?? [],
      upstreams: {
        tasks: { connected: tasksRes.ok, baseUrl: this.upstream.urls.tasksApiUrl, error: tasksRes.error },
        heroes: { connected: towersRes.ok, baseUrl: this.upstream.urls.heroesApiUrl, error: towersRes.error },
        boards: { connected: true, baseUrl: this.upstream.urls.boardsApiUrl },
      },
    };
  }

  /** Детали станции или точки пути: задачи из lemon-tasks, заметки из lemon-boards, ассеты из lemon-heroes. */
  async getTargetDetails(targetKind: 'station' | 'waypoint', targetId: string) {
    const target = targetKind === 'station' ? this.requireStation(targetId) : this.requireWaypoint(targetId);
    const towerKey = targetKind === 'station' ? (target as StationNode).towerElement : null;

    const [notesRes, allTasksRes, accountsRes, heroTowerRes, heroAssetsRes, heroAchRes] = await Promise.all([
      target.lemonBoardsSlug ? this.upstream.getBoardNotes(target.lemonBoardsSlug, 30) : Promise.resolve({ ok: false, data: null }),
      this.upstream.listAllBoardTasks(),
      this.upstream.listAllTaskAccounts(),
      towerKey ? this.upstream.getHeroTower(towerKey) : Promise.resolve({ ok: false, data: null }),
      towerKey ? this.upstream.getHeroTowerAssets(towerKey) : Promise.resolve({ ok: false, data: null }),
      towerKey ? this.upstream.getHeroTowerAchievements(towerKey) : Promise.resolve({ ok: false, data: null }),
    ]);

    const boardNotes = this.mergeNotes(notesRes.data, target.localNotes);
    const allTasks = allTasksRes.data ?? [];
    const attachedSet = new Set(target.attachedTaskIds);
    const tasks = allTasks.filter(
      (t) => attachedSet.has(t.id) || (target.tasksBoardId && t.boardId === target.tasksBoardId),
    );

    return {
      targetKind,
      target,
      tasks,
      accounts: accountsRes.data ?? [],
      notes: boardNotes,
      boardsConnected: notesRes.ok,
      tasksConnected: allTasksRes.ok,
      heroesTower: heroTowerRes.data ?? null,
      heroesAssets: heroAssetsRes.data ?? [],
      heroesAchievements: heroAchRes.data ?? [],
      heroesConnected: heroTowerRes.ok,
    };
  }

  private mergeNotes(upstreamRaw: any[] | null, localNotes: IdeaBoardNote[]): IdeaBoardNote[] {
    const seen = new Set<string>();
    const out: IdeaBoardNote[] = [];
    for (const n of upstreamRaw ?? []) {
      const mapped: IdeaBoardNote = {
        id: String(n.id),
        title: n.title ?? null,
        content: String(n.content ?? ''),
        style: String(n.style ?? 'MESSAGE'),
        semanticType: NOTE_SEMANTIC_TYPES.has(n.semanticType) ? n.semanticType : 'thought',
        actorId: n.actorId ?? null,
        actorName: n.actorName ?? null,
        tags: Array.isArray(n.tags) ? n.tags : [],
        createdAt: String(n.createdAt ?? new Date().toISOString()),
      };
      seen.add(mapped.id);
      out.push(mapped);
    }
    for (const local of localNotes) {
      if (!seen.has(local.id)) out.push(local);
    }
    return out;
  }

  moveStation(stationId: string, x: number, y: number): StationNode {
    this.requireStation(stationId);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new DomainError('VALIDATION', 'Некорректные координаты станции');
    }
    this.kernel.commit('STATION_NODE_MOVED', { stationId, x, y });
    return this.requireStation(stationId);
  }

  toggleResident(
    stationId: string,
    dto: {
      actorId: string;
      name: string;
      emoji?: string;
      towerElement?: TowerAffiliation;
      role?: string | null;
      action?: 'JOIN' | 'LEAVE';
    },
  ): StationNode {
    const st = this.requireStation(stationId);
    const actorId = (dto.actorId ?? '').trim();
    const name = (dto.name ?? '').trim();
    if (!actorId || !name) throw new DomainError('VALIDATION', 'Укажите actorId и name участника');

    const exists = st.residents.some((r) => r.actorId === actorId);
    const action = dto.action ?? (exists ? 'LEAVE' : 'JOIN');
    const resident: StationResident = {
      actorId,
      name,
      emoji: (dto.emoji ?? '🍋').trim() || '🍋',
      towerElement: dto.towerElement ?? st.towerElement ?? 'GENESIS',
      role: dto.role ?? null,
    };
    this.kernel.commit('STATION_RESIDENT_TOGGLED', { stationId, resident, action });
    return this.requireStation(stationId);
  }

  /** Создать заметку для станции или точки пути в lemon-boards (flat REST) + зафиксировать в журнале Space. */
  async addNote(
    targetKind: 'station' | 'waypoint',
    targetId: string,
    dto: {
      title?: string | null;
      content: string;
      style?: string;
      semanticType?: IdeaBoardNote['semanticType'];
      actorId?: string | null;
      actorName?: string | null;
      tags?: string[];
    },
  ): Promise<{ note: IdeaBoardNote; syncedToBoards: boolean }> {
    const target = targetKind === 'station' ? this.requireStation(targetId) : this.requireWaypoint(targetId);
    const content = (dto.content ?? '').trim();
    if (!content) throw new DomainError('VALIDATION', 'Текст заметки не может быть пустым');

    const note: IdeaBoardNote = {
      id: `note-${this.kernel.newId().slice(0, 8)}`,
      title: dto.title?.trim() || null,
      content,
      style: (dto.style ?? 'IDEA').toUpperCase(),
      semanticType: dto.semanticType && NOTE_SEMANTIC_TYPES.has(dto.semanticType) ? dto.semanticType : 'thought',
      actorId: dto.actorId ?? null,
      actorName: dto.actorName?.trim() || 'Командор Лимон',
      tags: Array.isArray(dto.tags) ? dto.tags : [],
      createdAt: new Date(this.kernel.clock.now()).toISOString(),
    };

    let syncedToBoards = false;
    if (target.lemonBoardsSlug) {
      await this.upstream.ensureBoard(target.lemonBoardsSlug, target.title, target.subtitle);
      const posted = await this.upstream.createBoardNote(target.lemonBoardsSlug, {
        title: note.title ?? undefined,
        content: note.content,
        style: note.style,
        semanticType: note.semanticType,
        actorId: note.actorId ?? undefined,
        tags: note.tags,
        x: 120,
        y: 120,
      });
      if (posted.ok && posted.data?.id) {
        note.id = String(posted.data.id);
        syncedToBoards = true;
      }
    }

    if (targetKind === 'station') {
      this.kernel.commit('STATION_NOTE_ADDED', { stationId: targetId, note });
    } else {
      this.kernel.commit('WAYPOINT_NOTE_ADDED', { waypointId: targetId, note });
    }
    return { note, syncedToBoards };
  }

  createWaypoint(dto: {
    title: string;
    subtitle?: string;
    emoji?: string;
    x?: number;
    y?: number;
    stage?: WaypointStage;
    parentId?: string | null;
    originStationId?: string | null;
    rationale?: string;
    curatorActorId?: string | null;
    curatorName?: string;
  }): HeroicWaypoint {
    const title = (dto.title ?? '').trim();
    if (!title) throw new DomainError('VALIDATION', 'Название точки пути обязательно');
    if (dto.parentId) this.requireWaypoint(dto.parentId);
    if (dto.originStationId) this.requireStation(dto.originStationId);

    const stage: WaypointStage = dto.stage && WAYPOINT_STAGES.has(dto.stage) ? dto.stage : 'idea';
    const id = `wp-${this.kernel.newId().slice(0, 8)}`;
    const now = this.kernel.clock.now();

    const parent = dto.parentId ? this.world.waypoints.get(dto.parentId) : null;
    const x = Number.isFinite(dto.x) ? Number(dto.x) : (parent ? parent.x + 170 : 0);
    const y = Number.isFinite(dto.y) ? Number(dto.y) : (parent ? parent.y + 80 : 0);

    const waypoint: HeroicWaypoint = {
      id,
      title,
      subtitle: (dto.subtitle ?? '').trim() || 'Точка сборки новой идеи',
      emoji: (dto.emoji ?? '🧭').trim() || '🧭',
      x,
      y,
      stage,
      parentId: dto.parentId ?? null,
      originStationId: dto.originStationId ?? null,
      rationale: (dto.rationale ?? '').trim() || 'Стартовая точка сборки ветки',
      curatorActorId: dto.curatorActorId ?? 'limony',
      curatorName: (dto.curatorName ?? 'Лимоний').trim() || 'Лимоний',
      approvals: [],
      tasksBoardId: null,
      attachedTaskIds: [],
      lemonBoardsSlug: `space-${id}`,
      localNotes: [],
      promotedStationId: null,
      archivedInHallOfFame: false,
      createdAt: now,
      updatedAt: now,
    };

    this.kernel.commit('WAYPOINT_CREATED', { waypoint });
    return this.requireWaypoint(id);
  }

  moveWaypoint(waypointId: string, x: number, y: number): HeroicWaypoint {
    this.requireWaypoint(waypointId);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new DomainError('VALIDATION', 'Некорректные координаты точки пути');
    }
    this.kernel.commit('WAYPOINT_MOVED', { waypointId, x, y });
    return this.requireWaypoint(waypointId);
  }

  setWaypointStage(waypointId: string, stage: WaypointStage): HeroicWaypoint {
    this.requireWaypoint(waypointId);
    if (!WAYPOINT_STAGES.has(stage)) throw new DomainError('VALIDATION', `Неизвестный этап: ${stage}`);
    this.kernel.commit('WAYPOINT_STAGE_SET', { waypointId, stage });
    return this.requireWaypoint(waypointId);
  }

  /** Неограниченное количество апрувов от разработчиков и персонажей. */
  addWaypointApproval(
    waypointId: string,
    dto: {
      actorId?: string;
      actorName: string;
      verdict?: WaypointApproval['verdict'];
      note?: string;
    },
  ): HeroicWaypoint {
    this.requireWaypoint(waypointId);
    const actorName = (dto.actorName ?? '').trim() || 'Разработчик';
    const verdict: WaypointApproval['verdict'] =
      dto.verdict === 'NEEDS_WORK' || dto.verdict === 'COMMENT' ? dto.verdict : 'APPROVED';
    const approval: WaypointApproval = {
      id: `appr-${this.kernel.newId().slice(0, 8)}`,
      actorId: (dto.actorId ?? actorName).trim().toLowerCase(),
      actorName,
      verdict,
      note: (dto.note ?? '').trim() || (verdict === 'APPROVED' ? 'Согласовано' : 'Комментарий'),
      at: this.kernel.clock.now(),
    };
    this.kernel.commit('WAYPOINT_APPROVAL_ADDED', { waypointId, approval });
    return this.requireWaypoint(waypointId);
  }

  /** Привязка или создание простой задачи в lemon-tasks для станции / точки пути. */
  async attachTask(dto: {
    targetKind: 'station' | 'waypoint';
    targetId: string;
    taskId?: string;
    title?: string;
    priority?: string;
    towerElement?: string;
  }): Promise<{ taskId: string; task: Record<string, any> | null }> {
    const target =
      dto.targetKind === 'station' ? this.requireStation(dto.targetId) : this.requireWaypoint(dto.targetId);

    let taskId = (dto.taskId ?? '').trim();
    let createdTask: Record<string, any> | null = null;

    if (!taskId) {
      const title = (dto.title ?? '').trim();
      if (!title) throw new DomainError('VALIDATION', 'Укажите taskId или title новой задачи');
      const catalogEntry = resolveTowerCatalogEntry(
        dto.towerElement ?? (dto.targetKind === 'station' ? (target as StationNode).towerElement : 'GENESIS'),
      );
      const boardId = target.tasksBoardId || catalogEntry.tasksBoardId;
      const created = await this.upstream.createBoardTask({
        boardId,
        title,
        priority: dto.priority || 'MEDIUM',
        status: 'TODO',
        taskKind: 'TASK',
        tags: ['idea-map', dto.targetKind, target.id],
      });
      createdTask = created.data;
      taskId = created.data?.id ? String(created.data.id) : `local-task-${this.kernel.newId().slice(0, 8)}`;
    }

    this.kernel.commit('IDEA_TASK_ATTACHED', {
      targetKind: dto.targetKind,
      targetId: target.id,
      taskId,
    });
    return { taskId, task: createdTask };
  }

  toggleTaskTodo(taskId: string, todoId: string, completedBy?: string) {
    return this.upstream.toggleTaskTodo(taskId, todoId, completedBy);
  }

  /** Превращение зрелой точки пути в постоянную Станцию на карте «Космос Станций». */
  promoteWaypointToStation(
    waypointId: string,
    dto?: { title?: string; subtitle?: string; x?: number; y?: number; emoji?: string },
  ): StationNode {
    const wp = this.requireWaypoint(waypointId);
    if (wp.promotedStationId && this.world.stationNodes.has(wp.promotedStationId)) {
      return this.requireStation(wp.promotedStationId);
    }

    const origin = wp.originStationId ? this.world.stationNodes.get(wp.originStationId) : null;
    const towerElement = origin?.towerElement ?? 'GENESIS';
    const accent = towerElement !== 'GENESIS' ? TOWERS[towerElement].theme.primary : '#c084fc';
    const stationId = `station-${this.kernel.newId().slice(0, 8)}`;

    const station: StationNode = {
      id: stationId,
      kind: 'project',
      title: (dto?.title ?? wp.title).trim(),
      subtitle: (dto?.subtitle ?? wp.subtitle).trim(),
      towerElement,
      emoji: (dto?.emoji ?? wp.emoji).trim() || '🛰️',
      accent,
      x: Number.isFinite(dto?.x) ? Number(dto!.x) : Math.round(wp.x),
      y: Number.isFinite(dto?.y) ? Number(dto!.y) : Math.round(wp.y),
      residents: wp.curatorActorId
        ? [
            {
              actorId: wp.curatorActorId,
              name: wp.curatorName,
              emoji: '🍋',
              towerElement,
              role: 'Основатель станции',
            },
          ]
        : [],
      tasksBoardId: wp.tasksBoardId ?? origin?.tasksBoardId ?? 'board-tower-genesis',
      attachedTaskIds: [...wp.attachedTaskIds],
      lemonBoardsSlug: wp.lemonBoardsSlug ?? `space-${stationId}`,
      localNotes: [...wp.localNotes],
      progressPct: 100,
      promotedFromWaypointId: wp.id,
      createdAt: this.kernel.clock.now(),
    };

    this.kernel.commit('WAYPOINT_GRADUATED_TO_STATION', { waypointId: wp.id, station });
    return this.requireStation(stationId);
  }

  archiveToHallOfFame(
    waypointId: string,
    dto?: { rewardText?: string; nextEpochTitle?: string },
  ): HallOfFameRecord {
    const wp = this.requireWaypoint(waypointId);
    const promoted = wp.promotedStationId ? this.world.stationNodes.get(wp.promotedStationId) : null;
    const record: HallOfFameRecord = {
      id: `hof-${this.kernel.newId().slice(0, 8)}`,
      waypointId: wp.id,
      title: wp.title,
      epochTitle: this.world.spaceCenter.epochTitle,
      curatorName: wp.curatorName,
      rewardText: (dto?.rewardText ?? '').trim() || '+250 AP · Знак Свершения',
      approvalCount: wp.approvals.length,
      promotedStationTitle: promoted?.title ?? null,
      achievedAt: this.kernel.clock.now(),
    };
    this.kernel.commit('HALL_OF_FAME_RECORDED', {
      record,
      nextEpochTitle: dto?.nextEpochTitle?.trim() || undefined,
    });
    return record;
  }

  computeStationVolume(station: StationNode): StationVolumeMetrics {
    let emittedXp = 0;
    let rewardsCount = 0;
    for (const r of this.world.pathRewards) {
      if (!this.world.isRecordVisible(r, false)) continue;
      if (r.zoneId !== station.id) continue;
      rewardsCount += 1;
      for (const pp of Object.values(r.perActorPP)) {
        emittedXp += Number(pp) || 0;
      }
    }

    let achievementsCount = 0;
    for (const g of this.world.achievementGrants) {
      if (this.world.revokedAchievementGrantIds.has(g.id)) continue;
      if (!this.world.isRecordVisible(g, false)) continue;
      if (g.zoneId !== station.id) continue;
      achievementsCount += 1;
      emittedXp += Number(g.points) || 0;
    }

    const baseScale =
      station.kind === 'emitter' || station.kind === 'tower'
        ? 1.12
        : station.parentStationId
          ? 0.72
          : 1.0;

    const xpBonus = emittedXp > 0 ? Math.min(0.45, Math.log10(1 + emittedXp / 180) * 0.28) : 0;
    const scale = Number((baseScale + xpBonus).toFixed(2));
    const hasHistory = emittedXp > 0 || rewardsCount > 0 || achievementsCount > 0;

    return {
      emittedXp,
      rewardsCount,
      achievementsCount,
      scale,
      hasHistory,
    };
  }

  private withVolume(station: StationNode): StationNode {
    return {
      ...station,
      volume: this.computeStationVolume(station),
    };
  }

  detachStation(stationId: string): StationNode {
    const st = this.requireStation(stationId);
    if (!st.parentStationId) return this.withVolume(st);

    const origin = this.world.stationNodes.get(st.parentStationId);
    const now = this.kernel.clock.now();
    const note: IdeaBoardNote = {
      id: `note-${this.kernel.newId().slice(0, 8)}`,
      title: 'Выделение в самостоятельный проект',
      content: `Проект «${st.title}» вырос из «${origin?.title ?? st.parentStationId}» и стал самостоятельным корневым узлом.`,
      style: 'IDEA',
      semanticType: 'proposal',
      actorId: 'actor-starleader',
      actorName: 'СтарЛидер',
      tags: ['lineage', 'spin-off'],
      createdAt: new Date(now).toISOString(),
    };

    const updated: StationNode = {
      ...st,
      spawnedFromStationId: st.spawnedFromStationId ?? st.parentStationId,
      parentStationId: null,
      detachedAt: now,
      localNotes: [note, ...st.localNotes],
    };

    this.kernel.commit('STATION_NODE_UPSERTED', { station: updated });
    return this.withVolume(updated);
  }

  updateSpaceCenter(dto: Partial<SpaceCenterState>): SpaceCenterState {
    const clean: Partial<SpaceCenterState> = {};
    if (dto.theme === 'cosmos' || dto.theme === 'jungle' || dto.theme === 'newyear' || dto.theme === 'cyberpunk') {
      clean.theme = dto.theme;
    }
    if (Array.isArray(dto.overlayThemes)) {
      clean.overlayThemes = dto.overlayThemes.filter(
        (t): t is SpaceCenterState['theme'] =>
          t === 'cosmos' || t === 'jungle' || t === 'newyear' || t === 'cyberpunk',
      );
    }
    if (typeof dto.epochTitle === 'string' && dto.epochTitle.trim()) clean.epochTitle = dto.epochTitle.trim();
    if (typeof dto.radioStation === 'string' && dto.radioStation.trim()) clean.radioStation = dto.radioStation.trim();
    if (typeof dto.radioPlaying === 'boolean') clean.radioPlaying = dto.radioPlaying;
    if (typeof dto.announcement === 'string') clean.announcement = dto.announcement.trim();
    if (Number.isFinite(dto.hallOfFameX)) clean.hallOfFameX = Math.round(Number(dto.hallOfFameX));
    if (Number.isFinite(dto.hallOfFameY)) clean.hallOfFameY = Math.round(Number(dto.hallOfFameY));

    this.kernel.commit('SPACE_CENTER_UPDATED', clean);
    return this.world.spaceCenter;
  }
}
