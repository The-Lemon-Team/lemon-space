import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { Observable, Subject, merge } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { SPACE_TOKEN } from '../api/space.controller';
import { Space } from '../kernel/create-space';
import { TowersSeasonsService } from './towers-seasons.service';
import { TowersUpstreamClient } from './towers-upstream.client';
import {
  MarketLotView,
  MarketOverviewResponse,
  OpenTowerTaskView,
  resolveTowerCatalogEntry,
  TOWER_CATALOG,
  TowerCatalogEntry,
  TowerElement,
  TowerParticipantView,
  TowerSummaryCardView,
  TowerWorkspaceResponse,
} from './towers.types';

export interface TowerLiveEvent {
  tower: TowerElement;
  event: string;
  payload: Record<string, unknown>;
  at: string;
}

@Injectable()
export class TowersAggregatorService {
  private readonly towerEvents$ = new Subject<TowerLiveEvent>();

  constructor(
    @Inject(SPACE_TOKEN) private readonly space: Space,
    @Inject(TowersUpstreamClient) private readonly upstream: TowersUpstreamClient,
    @Inject(TowersSeasonsService) private readonly seasons: TowersSeasonsService,
  ) {}

  listCatalog(): TowerCatalogEntry[] {
    return TOWER_CATALOG;
  }

  streamForTower(rawTower: string): Observable<TowerLiveEvent> {
    const tower = resolveTowerCatalogEntry(rawTower);
    this.seasons.ensureSseConnected();

    const seasonsStream$ = this.seasons.impulses$.pipe(
      filter((item) => item.tower === null || item.tower === tower.element),
      map((item) => ({
        tower: tower.element,
        event: 'seasons_impulse',
        payload: { impulse: item.impulse },
        at: new Date().toISOString(),
      })),
    );

    const localStream$ = this.towerEvents$.pipe(
      filter((ev) => ev.tower === tower.element),
    );

    return merge(localStream$, seasonsStream$);
  }

  async getTowerWorkspace(
    rawTower: string,
    opts?: { realm?: 'live' | 'sandbox'; feedLimit?: number },
  ): Promise<TowerWorkspaceResponse> {
    const tower = resolveTowerCatalogEntry(rawTower);
    const realm = opts?.realm === 'sandbox' ? 'sandbox' : 'live';

    const [
      econCardRes,
      econTxRes,
      tasksBoardRes,
      timelineBoardRes,
      timelineNotesRes,
      heroesTowerRes,
      feedHistory,
      heroesRes,
    ] = await Promise.all([
      this.upstream.getEconomyTowerCard(tower.element, realm),
      this.upstream.listEconomyTransactions(tower.element, 40, realm),
      this.upstream.getTasksBoardByTower(tower.element),
      this.upstream.getTimelineBoard(tower.timelinesBoardId),
      this.upstream.getTimelineBoardNotes(tower.timelinesBoardId, 40),
      this.upstream.getHeroesTower(tower.slug),
      this.seasons.getTowerFeedHistory(tower, { limit: opts?.feedLimit ?? 25 }),
      this.upstream.listHeroes(),
    ]);

    const towerCard = econCardRes.data;
    const recentTransactions = Array.isArray(econTxRes.data) ? econTxRes.data : [];
    const tasksBoardData = tasksBoardRes.data;
    const boardTasks = Array.isArray(tasksBoardData?.tasks) ? tasksBoardData.tasks : [];
    const boardAccounts = Array.isArray(tasksBoardData?.accounts) ? tasksBoardData.accounts : [];
    const heroes = Array.isArray(heroesRes.data) ? heroesRes.data : [];
    const timelineNotes = Array.isArray(timelineNotesRes.data)
      ? timelineNotesRes.data
      : Array.isArray((timelineNotesRes.data as any)?.items)
        ? (timelineNotesRes.data as any).items
        : [];

    const participants = this.mergeParticipants(tower, towerCard, boardAccounts, heroes);
    const openTasks = this.collectOpenTasks(tower, boardTasks, towerCard);
    const resolvedFeedHistory = this.withLocalFeedFallback(tower, feedHistory);

    return {
      tower,
      upstreams: {
        economy: {
          connected: econCardRes.ok,
          baseUrl: this.upstream.urls.economyApiUrl,
          ...(econCardRes.error ? { error: econCardRes.error } : {}),
        },
        tasks: {
          connected: tasksBoardRes.ok,
          baseUrl: this.upstream.urls.tasksApiUrl,
          ...(tasksBoardRes.error ? { error: tasksBoardRes.error } : {}),
        },
        timelines: {
          connected: timelineBoardRes.ok || timelineNotesRes.ok,
          baseUrl: this.upstream.urls.timelinesApiUrl,
          ...(timelineNotesRes.error ? { error: timelineNotesRes.error } : {}),
        },
        seasons: {
          connected: feedHistory.connected,
          baseUrl: this.seasons.baseUrl,
          ...(feedHistory.error ? { error: feedHistory.error } : {}),
        },
        heroes: {
          connected: heroesTowerRes.ok,
          baseUrl: this.upstream.urls.heroesApiUrl,
          ...(heroesTowerRes.error ? { error: heroesTowerRes.error } : {}),
        },
      },
      economy: {
        towerCard,
        recentTransactions,
      },
      tasksBoard: {
        board: tasksBoardData?.board ?? null,
        tasks: boardTasks,
        accounts: boardAccounts,
      },
      openTasks,
      participants,
      timeline: {
        board: timelineBoardRes.data ?? null,
        notes: timelineNotes,
      },
      feedHistory: resolvedFeedHistory,
      social: {
        connected: heroesTowerRes.ok,
        baseUrl: this.upstream.urls.heroesApiUrl,
        ...(heroesTowerRes.error ? { error: heroesTowerRes.error } : {}),
        tower: heroesTowerRes.data?.tower ?? null,
        heroes: Array.isArray(heroesTowerRes.data?.heroes) ? heroesTowerRes.data.heroes : [],
        achievements: Array.isArray(heroesTowerRes.data?.achievements)
          ? heroesTowerRes.data.achievements
          : [],
        assets: Array.isArray(heroesTowerRes.data?.assets) ? heroesTowerRes.data.assets : [],
      },
    };
  }

  async createOpenTask(
    rawTower: string,
    body: {
      title?: string;
      description?: string;
      priority?: string;
      rewardAmount?: number;
      currency?: string;
      tags?: string[];
      reporterActorId?: string;
    },
  ) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const title = String(body.title || '').trim();
    if (!title) throw new BadRequestException('Task title is required');

    const boardRes = await this.upstream.getTasksBoardByTower(tower.element);
    const boardId = boardRes.data?.board?.id || tower.tasksBoardId;

    const createdBoardTask = await this.upstream.createBoardTask({
      boardId,
      title,
      description: body.description?.trim() || undefined,
      status: 'TODO',
      priority: body.priority || 'MEDIUM',
      taskKind: 'TASK',
      tags: Array.from(new Set(['open-for-all', tower.slug, ...(body.tags ?? [])])),
    });

    let spaceTask: Record<string, any> | null = null;
    const rewardAmount = Math.max(0, Math.floor(Number(body.rewardAmount ?? 0)));
    if (rewardAmount > 0) {
      const econRes = await this.upstream.createSpaceTask({
        title,
        description: body.description?.trim() || undefined,
        towerElement: tower.element,
        rewardAmount,
        currency: body.currency || tower.defaultCurrency.code,
        status: 'OPEN',
        assigneeActorId: body.reporterActorId,
      });
      spaceTask = econRes.data;
    }

    if (!createdBoardTask.ok && !spaceTask) {
      throw new BadRequestException(createdBoardTask.error || 'Failed to create open task');
    }

    const taskTitle = createdBoardTask.data?.title || spaceTask?.title || title;
    await this.seasons.ingestTowerNote(tower, {
      externalId: `space-open-task-${createdBoardTask.data?.id || spaceTask?.id || Date.now()}`,
      title: `📌 Новая открытая задача: ${taskTitle}`,
      content: body.description?.trim() || taskTitle,
      type: 'EVENT',
      author: body.reporterActorId || tower.shortName,
      tags: ['open-task', ...(body.tags ?? [])],
    });

    this.emitTowerEvent(tower.element, 'open_task_created', {
      title: taskTitle,
      boardTaskId: createdBoardTask.data?.id ?? null,
      spaceTaskId: spaceTask?.id ?? null,
    });

    return {
      tower: tower.element,
      boardTask: createdBoardTask.data,
      spaceTask,
    };
  }

  async joinOpenTask(
    rawTower: string,
    taskId: string,
    body: {
      actorId?: string;
      accountId?: string;
      displayName?: string;
      source?: 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';
    },
  ) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const actorId = String(body.actorId || '').trim();
    if (!actorId && !body.accountId) {
      throw new BadRequestException('actorId or accountId is required to join an open task');
    }

    const source = body.source ?? 'TASKS';
    let result: Record<string, any> | null = null;

    if (source === 'SPACE_KERNEL') {
      const players = [...this.space.kernel.world.players.values()];
      const chars = [...this.space.kernel.world.characters.values()];
      const player = players[0];
      const char = chars.find((c) => c.id === actorId || c.name === body.displayName) ?? chars[0];
      if (!player || !char) {
        throw new BadRequestException('No local Space Kernel player/character available');
      }
      result = this.space.service.claim(taskId, player.id, char.id, { stay: true });
    } else if (source === 'ECONOMY') {
      const res = await this.upstream.updateSpaceTaskStatus(taskId, {
        status: 'IN_PROGRESS',
        towerElement: tower.element,
        assigneeActorId: actorId,
      });
      if (!res.ok) throw new BadRequestException(res.error || 'Failed to claim Economy bounty task');
      result = res.data;
    } else {
      const assignRes = await this.upstream.assignTaskPerformer(taskId, {
        actorId: actorId || undefined,
        accountId: body.accountId || undefined,
        role: 'PERFORMER',
      });
      if (!assignRes.ok) {
        throw new BadRequestException(assignRes.error || 'Failed to assign performer in Lemon Tasks');
      }
      const patchRes = await this.upstream.updateBoardTask(taskId, { status: 'IN_PROGRESS' });
      result = patchRes.data ?? assignRes.data;
    }

    const who = body.displayName || actorId || body.accountId || 'Герой';
    await Promise.all([
      this.upstream.createTimelineNote({
        boardId: tower.timelinesBoardId,
        type: 'action',
        actorId: actorId || undefined,
        title: `${tower.emoji} ${who} подключился к задаче`,
        text: `${who} взял открытую задачу ${taskId} в башне ${tower.shortName} (#${tower.slug}).`,
        tags: [tower.slug, 'open-task', 'joined'],
      }),
      this.seasons.ingestTowerNote(tower, {
        externalId: `space-join-${taskId}-${actorId || body.accountId}`,
        title: `🤝 ${who} подключился к открытой задаче`,
        content: `Участник ${who} взял задачу ${taskId} на доске ${tower.title}.`,
        type: 'EVENT',
        author: who,
        tags: ['open-task', 'joined'],
      }),
    ]);

    this.emitTowerEvent(tower.element, 'open_task_joined', {
      taskId,
      actorId: actorId || body.accountId,
      source,
    });

    return { joined: true, tower: tower.element, taskId, source, result };
  }

  async postTimelineNote(
    rawTower: string,
    body: { text?: string; title?: string; actorId?: string; tags?: string[]; type?: string },
  ) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const text = String(body.text || '').trim();
    if (!text) throw new BadRequestException('Note text is required');

    const res = await this.upstream.createTimelineNote({
      boardId: tower.timelinesBoardId,
      type: body.type || 'thought',
      actorId: body.actorId,
      title: body.title?.trim() || undefined,
      text,
      tags: Array.from(new Set([tower.slug, ...(body.tags ?? [])])),
    });
    if (!res.ok) {
      throw new BadRequestException(res.error || 'Failed to create TimeLine note');
    }

    await this.seasons.ingestTowerNote(tower, {
      externalId: `space-timeline-${res.data?.id || Date.now()}`,
      title: body.title?.trim() || `${tower.emoji} Заметка в таймлайне`,
      content: text,
      type: 'EVENT',
      author: res.data?.actorName || body.actorId || tower.shortName,
      tags: body.tags ?? [],
    });

    this.emitTowerEvent(tower.element, 'timeline_note_posted', { noteId: res.data?.id });
    return res.data;
  }

  async syncFeedHistory(rawTower: string) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const [econTxRes, tasksBoardRes, timelineNotesRes] = await Promise.all([
      this.upstream.listEconomyTransactions(tower.element, 20),
      this.upstream.getTasksBoardByTower(tower.element),
      this.upstream.getTimelineBoardNotes(tower.timelinesBoardId, 20),
    ]);

    const tasks = Array.isArray(tasksBoardRes.data?.tasks) ? tasksBoardRes.data!.tasks : [];
    const timelineNotes = Array.isArray(timelineNotesRes.data)
      ? timelineNotesRes.data
      : Array.isArray((timelineNotesRes.data as any)?.items)
        ? (timelineNotesRes.data as any).items
        : [];
    const transactions = Array.isArray(econTxRes.data) ? econTxRes.data : [];

    const report = await this.seasons.syncTowerHistory(tower, {
      tasks,
      timelineNotes,
      transactions,
    });
    this.emitTowerEvent(tower.element, 'seasons_synced', {
      syncedCount: report.syncedCount,
      failedCount: report.failedCount,
    });
    return report;
  }

  async getFeedHistory(rawTower: string, limit = 25, offset = 0, refresh = false) {
    const tower = resolveTowerCatalogEntry(rawTower);
    return this.seasons.getTowerFeedHistory(tower, { limit, offset, refresh });
  }

  async updateBoardTask(rawTower: string, taskId: string, body: Record<string, any>) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const res = await this.upstream.updateBoardTask(taskId, body);
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to update task');
    this.emitTowerEvent(tower.element, 'task_updated', { taskId });
    return res.data;
  }

  async toggleBoardTaskTodo(rawTower: string, taskId: string, todoId: string, completedBy?: string) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const res = await this.upstream.toggleTaskTodo(taskId, todoId, completedBy);
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to toggle todo');
    this.emitTowerEvent(tower.element, 'todo_toggled', { taskId, todoId });
    return res.data;
  }

  async addBoardTaskComment(rawTower: string, taskId: string, body: Record<string, any>) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const res = await this.upstream.addTaskComment(taskId, body);
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to add comment');
    this.emitTowerEvent(tower.element, 'comment_added', { taskId });
    return res.data;
  }

  async recordTowerTransaction(rawTower: string, body: Record<string, any>) {
    const tower = resolveTowerCatalogEntry(rawTower);
    const res = await this.upstream.recordEconomyTransaction({
      ...body,
      towerElement: body.towerElement || tower.element,
    });
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to record economy transaction');
    this.emitTowerEvent(tower.element, 'transaction_recorded', { txId: res.data?.id });
    return res.data;
  }

  async getMarketOverview(realm: 'live' | 'sandbox' = 'live'): Promise<MarketOverviewResponse> {
    const cleanRealm = realm === 'sandbox' ? 'sandbox' : 'live';
    const [overviewRes, econTasksRes, lotsRes, boardTasksRes, boardAccountsRes] = await Promise.all([
      this.upstream.getEconomyOverview(cleanRealm),
      this.upstream.listAllSpaceTasks(cleanRealm),
      this.upstream.listSpaceLots(undefined, cleanRealm),
      this.upstream.listAllBoardTasks(),
      this.upstream.listAllTaskAccounts(),
    ]);

    const econTowers = Array.isArray(overviewRes.data?.towers) ? overviewRes.data!.towers : [];
    const econTasks = Array.isArray(econTasksRes.data) ? econTasksRes.data : [];
    const lotsRaw = Array.isArray(lotsRes.data) ? lotsRes.data : [];
    const boardTasks = Array.isArray(boardTasksRes.data) ? boardTasksRes.data : [];
    const boardAccounts = Array.isArray(boardAccountsRes.data) ? boardAccountsRes.data : [];

    const openTasks: OpenTowerTaskView[] = [];
    const towers: TowerSummaryCardView[] = TOWER_CATALOG.map((catalog) => {
      const econCard = econTowers.find((t: any) => t?.towerElement === catalog.element) ?? null;
      const tasksForTower = boardTasks.filter(
        (t: any) =>
          t?.boardId === catalog.tasksBoardId ||
          String(t?.towerElement || '').toUpperCase() === catalog.element,
      );
      const econTasksForTower = econTasks.filter(
        (st: any) => String(st?.towerElement || 'GENESIS').toUpperCase() === catalog.element,
      );
      const towerOpenTasks = this.collectOpenTasks(catalog, tasksForTower, { tasks: econTasksForTower });
      openTasks.push(...towerOpenTasks);

      const lotsForTower = lotsRaw.filter(
        (l: any) => String(l?.towerElement || '').toUpperCase() === catalog.element,
      );
      const mergedParticipants = this.mergeParticipants(catalog, econCard, boardAccounts);

      return {
        tower: catalog,
        treasuryBalances: econCard?.ownBalances ?? econCard?.towerAccount?.balances ?? {},
        totalBalances: econCard?.totalBalances ?? {},
        openTasksCount: towerOpenTasks.length,
        boardTasksCount: tasksForTower.length,
        lotsCount: lotsForTower.length,
        participantsCount: mergedParticipants.length,
        isOpen: econCard?.isOpen ?? true,
      };
    });

    const lots: MarketLotView[] = lotsRaw.map((l: any) => ({
      id: String(l.id),
      towerElement: resolveTowerCatalogEntry(l.towerElement).element,
      ownerActorId: l.ownerActorId ?? null,
      title: String(l.title || ''),
      description: l.description ?? null,
      kind: l.kind || 'SERVICE',
      priceAmount: Number(l.priceAmount ?? 0),
      currency: String(l.currency || 'AP'),
      status: String(l.status || 'OPEN'),
      createdAt: l.createdAt ?? null,
    }));

    return {
      upstreams: {
        economy: {
          connected: overviewRes.ok || econTasksRes.ok,
          baseUrl: this.upstream.urls.economyApiUrl,
          ...(overviewRes.error ? { error: overviewRes.error } : {}),
        },
        tasks: {
          connected: boardTasksRes.ok,
          baseUrl: this.upstream.urls.tasksApiUrl,
          ...(boardTasksRes.error ? { error: boardTasksRes.error } : {}),
        },
      },
      towers,
      openTasks,
      lots,
    };
  }

  async createMarketLot(body: {
    towerElement?: string;
    title?: string;
    description?: string;
    kind?: string;
    priceAmount?: number;
    currency?: string;
    ownerActorId?: string;
    realm?: 'live' | 'sandbox';
  }) {
    const tower = resolveTowerCatalogEntry(body.towerElement);
    const title = String(body.title || '').trim();
    if (!title) throw new BadRequestException('Lot title is required');

    const res = await this.upstream.createSpaceLot(
      {
        towerElement: tower.element,
        title,
        description: body.description?.trim() || undefined,
        kind: body.kind || 'SERVICE',
        priceAmount: Math.max(0, Math.floor(Number(body.priceAmount ?? 0))),
        currency: body.currency || tower.defaultCurrency.code,
        ownerActorId: body.ownerActorId,
      },
      body.realm === 'sandbox' ? 'sandbox' : 'live',
    );
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to publish lot');

    await this.seasons.ingestTowerNote(tower, {
      externalId: `space-lot-${res.data?.id || Date.now()}`,
      title: `🏷️ Новый лот на рынке: ${title}`,
      content: `${body.description?.trim() || title} · Цена: ${body.priceAmount ?? 0} ${body.currency || tower.defaultCurrency.code}`,
      type: 'EVENT',
      author: body.ownerActorId || tower.shortName,
      tags: ['market', 'lot'],
    });
    this.emitTowerEvent(tower.element, 'lot_published', { lotId: res.data?.id });
    return res.data;
  }

  async purchaseMarketLot(
    lotId: string,
    body: { buyerAccountId?: string; actorId?: string; realm?: 'live' | 'sandbox' },
  ) {
    const buyerAccountId =
      body.buyerAccountId?.trim() ||
      (body.actorId?.trim() ? `acc:char:${body.actorId.trim()}` : '');
    if (!buyerAccountId) {
      throw new BadRequestException('buyerAccountId or actorId is required to purchase a lot');
    }
    const res = await this.upstream.purchaseSpaceLot(
      lotId,
      { buyerAccountId },
      body.realm === 'sandbox' ? 'sandbox' : 'live',
    );
    if (!res.ok) throw new BadRequestException(res.error || 'Failed to purchase lot');
    return res.data;
  }

  private emitTowerEvent(tower: TowerElement, event: string, payload: Record<string, unknown>) {
    this.towerEvents$.next({ tower, event, payload, at: new Date().toISOString() });
  }

  private mergeParticipants(
    tower: TowerCatalogEntry,
    towerCard: Record<string, any> | null,
    boardAccounts: any[],
    heroes: Array<{ id?: string; avatarIcon?: string | null; avatarImageUrl?: string | null }> = [],
  ): TowerParticipantView[] {
    const byActor = new Map<string, TowerParticipantView>();

    const upsert = (
      actorId: string,
      patch: Partial<TowerParticipantView>,
      source: 'ECONOMY' | 'TASKS' | 'SPACE_KERNEL',
    ) => {
      const existing = byActor.get(actorId);
      if (!existing) {
        byActor.set(actorId, {
          actorId,
          displayName: patch.displayName || actorId,
          towerElement: patch.towerElement ?? tower.element,
          avatarIcon: patch.avatarIcon ?? null,
          avatarImageUrl: patch.avatarImageUrl ?? null,
          roleLabel: patch.roleLabel ?? null,
          economyAccountId: patch.economyAccountId ?? null,
          tasksAccountId: patch.tasksAccountId ?? null,
          balances: patch.balances ?? {},
          sources: [source],
        });
        return;
      }
      if (!existing.sources.includes(source)) existing.sources.push(source);
      if (patch.displayName && existing.displayName === existing.actorId) {
        existing.displayName = patch.displayName;
      }
      if (patch.avatarIcon && !existing.avatarIcon) existing.avatarIcon = patch.avatarIcon;
      if (patch.avatarImageUrl && !existing.avatarImageUrl) existing.avatarImageUrl = patch.avatarImageUrl;
      if (patch.roleLabel && !existing.roleLabel) existing.roleLabel = patch.roleLabel;
      if (patch.economyAccountId) existing.economyAccountId = patch.economyAccountId;
      if (patch.tasksAccountId) existing.tasksAccountId = patch.tasksAccountId;
      if (patch.balances) existing.balances = { ...existing.balances, ...patch.balances };
    };

    const econMembers = Array.isArray(towerCard?.memberAccounts) ? towerCard.memberAccounts : [];
    for (const acc of econMembers) {
      const actorId = String(acc?.ownerId || acc?.id || '').trim();
      if (!actorId) continue;
      upsert(
        actorId,
        {
          displayName: acc.displayName || actorId,
          towerElement: (acc.towerElement as TowerElement) ?? tower.element,
          avatarIcon: acc.avatarIcon ?? null,
          roleLabel: acc.roleLabel ?? null,
          economyAccountId: acc.id ?? null,
          balances: acc.balances ?? {},
        },
        'ECONOMY',
      );
    }

    for (const acc of boardAccounts) {
      const accTower = String(acc?.towerElement || '').toUpperCase();
      if (tower.element !== 'GENESIS' && accTower && accTower !== tower.element) continue;
      const actorId = String(acc?.actorId || acc?.id || '').trim();
      if (!actorId) continue;
      upsert(
        actorId,
        {
          displayName: acc.displayName || actorId,
          towerElement: (accTower as TowerElement) || tower.element,
          avatarIcon: acc.avatarIcon ?? null,
          avatarImageUrl: acc.avatarImageUrl ?? null,
          roleLabel: acc.roleLabel ?? null,
          tasksAccountId: acc.id ?? null,
        },
        'TASKS',
      );
    }

    for (const base of this.space.kernel.world.bases.values()) {
      if (tower.element !== 'GENESIS' && base.tower !== tower.element) continue;
      for (const p of this.space.kernel.world.participantsOf(base.id)) {
        const ch = this.space.kernel.world.characters.get(p.characterId);
        upsert(
          p.characterId,
          {
            displayName: ch?.name || p.characterId,
            towerElement: base.tower as TowerElement,
            avatarIcon: ch?.emoji ?? null,
            roleLabel: `Space Base · ${p.source}`,
          },
          'SPACE_KERNEL',
        );
      }
    }

    for (const station of this.space.kernel.world.stationNodes.values()) {
      if (tower.element !== 'GENESIS' && station.towerElement !== tower.element) continue;
      for (const r of station.residents) {
        if (byActor.has(r.actorId)) continue;
        upsert(
          r.actorId,
          {
            displayName: r.name || r.actorId,
            towerElement: (r.towerElement || tower.element) as TowerElement,
            avatarIcon: r.emoji ?? null,
            roleLabel: r.role ? `${station.title} · ${r.role}` : station.title,
          },
          'SPACE_KERNEL',
        );
      }
    }

    for (const zoneMap of this.space.kernel.world.heroZones.values()) {
      for (const z of zoneMap.values()) {
        if (tower.element !== 'GENESIS' && z.towerElement !== tower.element) continue;
        if (byActor.has(z.actorId)) continue;
        upsert(
          z.actorId,
          {
            displayName: z.actorId,
            towerElement: (z.towerElement || tower.element) as TowerElement,
            avatarIcon: z.emoji ?? null,
            roleLabel: z.role ? `${z.title} · ${z.role}` : z.title,
          },
          'SPACE_KERNEL',
        );
      }
    }

    const heroById = new Map<string, { avatarIcon?: string | null; avatarImageUrl?: string | null }>();
    for (const h of heroes) {
      if (h?.id) heroById.set(h.id, h);
    }
    for (const p of byActor.values()) {
      const hero = heroById.get(p.actorId);
      if (!hero) continue;
      if (hero.avatarImageUrl) p.avatarImageUrl = hero.avatarImageUrl;
      if (hero.avatarIcon && !p.avatarIcon) p.avatarIcon = hero.avatarIcon;
    }

    return Array.from(byActor.values());
  }

  private withLocalFeedFallback(
    tower: TowerCatalogEntry,
    feedHistory: Awaited<ReturnType<TowersSeasonsService['getTowerFeedHistory']>>,
  ) {
    if (feedHistory.items && feedHistory.items.length > 0) return feedHistory;

    const towerTag = tower.element.toLowerCase();
    const chronicleItems = this.space.kernel.world.chronicle
      .filter(
        (c) =>
          tower.element === 'GENESIS' ||
          c.tags?.some((t) => t.toLowerCase() === towerTag || t.toLowerCase() === tower.slug),
      )
      .slice(-25)
      .reverse()
      .map((c) => {
        const iso = new Date(c.at).toISOString();
        return {
          id: c.id,
          externalId: c.id,
          type: c.type || 'EVENT',
          title: c.title,
          summary: c.summary,
          content: c.summary,
          author: c.actor?.name || c.actor?.actorId || tower.shortName,
          tags: c.tags ?? [],
          startDate: iso,
          createdAt: iso,
        };
      });

    return {
      ...feedHistory,
      items: chronicleItems,
      total: chronicleItems.length,
    };
  }

  private collectOpenTasks(
    tower: TowerCatalogEntry,
    boardTasks: any[],
    towerCard: Record<string, any> | null,
  ): OpenTowerTaskView[] {
    const out: OpenTowerTaskView[] = [];

    for (const t of boardTasks) {
      const status = String(t?.status || 'TODO').toUpperCase();
      const performers = Array.isArray(t?.performers) ? t.performers : [];
      const isOpenStatus = status === 'BACKLOG' || status === 'TODO';
      const hasOpenFlag =
        Array.isArray(t?.tags) &&
        t.tags.some((tag: string) => String(tag).toLowerCase() === 'open-for-all');
      if (!isOpenStatus && !hasOpenFlag) continue;

      const todos = Array.isArray(t?.todoItems) ? t.todoItems : [];
      out.push({
        id: String(t.id),
        source: 'TASKS',
        towerElement: tower.element,
        key: t.key ?? null,
        title: String(t.title || ''),
        description: t.description ?? null,
        status,
        priority: String(t.priority || 'MEDIUM'),
        rewardAmount: null,
        currency: null,
        tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
        performerActorIds: performers
          .map((p: any) => String(p?.actorId || p?.accountId || ''))
          .filter(Boolean),
        todoTotal: todos.length,
        todoCompleted: todos.filter((item: any) => Boolean(item?.completed)).length,
        openForAnyone: isOpenStatus || performers.length === 0 || hasOpenFlag,
        createdAt: t.createdAt ?? null,
      });
    }

    const econTasks = Array.isArray(towerCard?.tasks) ? towerCard.tasks : [];
    for (const st of econTasks) {
      const status = String(st?.status || 'OPEN').toUpperCase();
      if (status !== 'OPEN') continue;
      out.push({
        id: String(st.id),
        source: 'ECONOMY',
        towerElement: tower.element,
        key: st.id,
        title: String(st.title || ''),
        description: st.description ?? null,
        status,
        priority: 'MEDIUM',
        rewardAmount: Number(st.rewardAmount ?? 0),
        currency: st.currency || tower.defaultCurrency.code,
        rewards: Array.isArray(st.rewards) ? st.rewards : undefined,
        tags: ['bounty', tower.slug],
        performerActorIds: st.assigneeActorId ? [String(st.assigneeActorId)] : [],
        todoTotal: Array.isArray(st.steps) ? st.steps.length : 0,
        todoCompleted: Array.isArray(st.steps)
          ? st.steps.filter((s: any) => s?.status === 'DONE').length
          : 0,
        openForAnyone: true,
        createdAt: st.createdAt ?? null,
      });
    }

    for (const base of this.space.kernel.world.bases.values()) {
      if (tower.element !== 'GENESIS' && base.tower !== tower.element) continue;
      for (const task of this.space.kernel.world.tasks.values()) {
        if (task.baseId !== base.id || task.status !== 'OPEN') continue;
        out.push({
          id: task.id,
          source: 'SPACE_KERNEL',
          towerElement: tower.element,
          key: null,
          title: task.title,
          description: task.description || null,
          status: task.status,
          priority: 'MEDIUM',
          rewardAmount: task.reward,
          currency: tower.defaultCurrency.code,
          tags: [...task.tags],
          performerActorIds: [],
          todoTotal: 0,
          todoCompleted: 0,
          openForAnyone: true,
          createdAt: new Date(task.createdAt).toISOString(),
        });
      }
    }

    return out;
  }
}
