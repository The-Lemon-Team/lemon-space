import { Injectable } from '@nestjs/common';
import { TowerElement } from './towers.types';

export interface UpstreamCallResult<T> {
  ok: boolean;
  data: T | null;
  error?: string;
}

export interface UpstreamUrlsConfig {
  economyApiUrl: string;
  tasksApiUrl: string;
  timelinesApiUrl: string;
  heroesApiUrl: string;
  boardsApiUrl: string;
}

@Injectable()
export class TowersUpstreamClient {
  readonly urls: UpstreamUrlsConfig;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(opts?: {
    urls?: Partial<UpstreamUrlsConfig>;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  }) {
    this.urls = {
      economyApiUrl: (
        opts?.urls?.economyApiUrl ||
        process.env.LEMON_ECONOMY_API_URL ||
        'http://127.0.0.1:3020/api'
      ).replace(/\/+$/, ''),
      tasksApiUrl: (
        opts?.urls?.tasksApiUrl ||
        process.env.LEMON_TASKS_API_URL ||
        'http://127.0.0.1:3030/api'
      ).replace(/\/+$/, ''),
      timelinesApiUrl: (
        opts?.urls?.timelinesApiUrl ||
        process.env.LEMON_TIMELINES_API_URL ||
        'http://127.0.0.1:3010/api'
      ).replace(/\/+$/, ''),
      heroesApiUrl: (
        opts?.urls?.heroesApiUrl ||
        process.env.LEMON_HEROES_API_URL ||
        'http://127.0.0.1:3050/api'
      ).replace(/\/+$/, ''),
      boardsApiUrl: (
        opts?.urls?.boardsApiUrl ||
        process.env.LEMON_BOARDS_API_URL ||
        'http://127.0.0.1:3060/api'
      ).replace(/\/+$/, ''),
    };
    this.timeoutMs = opts?.timeoutMs ?? 3500;
    this.fetchFn = opts?.fetchImpl ?? fetch;
  }

  private async requestJson<T>(fullUrl: string, init?: RequestInit): Promise<UpstreamCallResult<T>> {
    try {
      const res = await this.fetchFn(fullUrl, {
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
        signal: AbortSignal.timeout(this.timeoutMs),
        ...init,
      });
      const body = (await res.json().catch(() => null)) as any;
      if (!res.ok) {
        return {
          ok: false,
          data: null,
          error: body?.message || `HTTP ${res.status}`,
        };
      }
      return { ok: true, data: body as T };
    } catch (err) {
      return {
        ok: false,
        data: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  /* ------------------------------ Lemon Economy ----------------------------- */

  getEconomyTowerCard(tower: TowerElement, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/space/towers/${encodeURIComponent(tower)}?realm=${realm}`,
    );
  }

  getEconomyOverview(realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/economy/overview?realm=${realm}`,
    );
  }

  listSpaceLots(tower?: TowerElement, realm: 'live' | 'sandbox' = 'live') {
    const tq = tower ? `&towerElement=${encodeURIComponent(tower)}` : '';
    return this.requestJson<any[]>(
      `${this.urls.economyApiUrl}/space/lots?realm=${realm}${tq}`,
    );
  }

  createSpaceLot(dto: Record<string, any>, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/space/lots?realm=${realm}`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  purchaseSpaceLot(lotId: string, dto: Record<string, any>, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/space/lots/${encodeURIComponent(lotId)}/purchase?realm=${realm}`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  listAllSpaceTasks(realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<any[]>(
      `${this.urls.economyApiUrl}/space/tasks?realm=${realm}`,
    );
  }

  listEconomyTransactions(tower: TowerElement, limit = 50, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<any[]>(
      `${this.urls.economyApiUrl}/economy/transactions?towerElement=${encodeURIComponent(tower)}&limit=${limit}&realm=${realm}`,
    );
  }

  createSpaceTask(dto: Record<string, any>, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/space/tasks?realm=${realm}`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  updateSpaceTaskStatus(taskId: string, dto: Record<string, any>, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/space/tasks/${encodeURIComponent(taskId)}/status?realm=${realm}`,
      { method: 'PATCH', body: JSON.stringify(dto) },
    );
  }

  recordEconomyTransaction(dto: Record<string, any>, realm: 'live' | 'sandbox' = 'live') {
    return this.requestJson<Record<string, any>>(
      `${this.urls.economyApiUrl}/economy/transactions?realm=${realm}`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  /* ------------------------------- Lemon Tasks ------------------------------ */

  getTasksBoardByTower(tower: TowerElement) {
    return this.requestJson<{ board: Record<string, any>; tasks: any[]; accounts: any[] }>(
      `${this.urls.tasksApiUrl}/boards/by-tower/${encodeURIComponent(tower)}`,
    );
  }

  listAllBoardTasks() {
    return this.requestJson<any[]>(`${this.urls.tasksApiUrl}/tasks`);
  }

  listAllTaskAccounts() {
    return this.requestJson<any[]>(`${this.urls.tasksApiUrl}/accounts`);
  }

  createBoardTask(dto: Record<string, any>) {
    return this.requestJson<Record<string, any>>(`${this.urls.tasksApiUrl}/tasks`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  updateBoardTask(taskId: string, dto: Record<string, any>) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.tasksApiUrl}/tasks/${encodeURIComponent(taskId)}`,
      { method: 'PATCH', body: JSON.stringify(dto) },
    );
  }

  assignTaskPerformer(taskId: string, dto: { actorId?: string; accountId?: string; role?: string }) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.tasksApiUrl}/tasks/${encodeURIComponent(taskId)}/performers`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  toggleTaskTodo(taskId: string, todoId: string, completedBy?: string) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.tasksApiUrl}/tasks/${encodeURIComponent(taskId)}/todos/${encodeURIComponent(todoId)}/toggle`,
      { method: 'POST', body: JSON.stringify(completedBy ? { completedBy } : {}) },
    );
  }

  addTaskComment(taskId: string, dto: Record<string, any>) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.tasksApiUrl}/tasks/${encodeURIComponent(taskId)}/comments`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }

  /* ------------------------------ Lemon Heroes ------------------------------ */

  getHeroesTower(towerSlug: string) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.heroesApiUrl}/towers/${encodeURIComponent(towerSlug)}`,
    );
  }

  listHeroesAchievements(tower?: string, heroId?: string) {
    const params = new URLSearchParams();
    if (tower) params.set('tower', tower);
    if (heroId) params.set('heroId', heroId);
    const qs = params.toString();
    return this.requestJson<any[]>(
      `${this.urls.heroesApiUrl}/achievements${qs ? `?${qs}` : ''}`,
    );
  }

  /* -------------------------- Lemon Universe TimeLines ---------------------- */

  getTimelineBoard(boardIdOrSlug: string) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.timelinesApiUrl}/timelines/boards/${encodeURIComponent(boardIdOrSlug)}`,
    );
  }

  getTimelineBoardNotes(boardIdOrSlug: string, limit = 40) {
    return this.requestJson<any[] | { items?: any[] }>(
      `${this.urls.timelinesApiUrl}/timelines/boards/${encodeURIComponent(boardIdOrSlug)}/notes?limit=${limit}&order=latest`,
    );
  }

  createTimelineNote(dto: Record<string, any>) {
    return this.requestJson<Record<string, any>>(`${this.urls.timelinesApiUrl}/timelines/notes`, {
      method: 'POST',
      body: JSON.stringify(dto),
    });
  }

  /* ------------------------------- Lemon Heroes ----------------------------- */

  listHeroes() {
    return this.requestJson<Array<{ id: string; avatarIcon?: string | null; avatarImageUrl?: string | null }>>(
      `${this.urls.heroesApiUrl}/heroes`,
    );
  }

  listHeroesTowers() {
    return this.requestJson<any[]>(`${this.urls.heroesApiUrl}/towers`);
  }

  getHeroTower(slugOrElement: string) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.heroesApiUrl}/towers/${encodeURIComponent(slugOrElement)}`,
    );
  }

  getHeroTowerAssets(slugOrElement: string) {
    return this.requestJson<any[]>(
      `${this.urls.heroesApiUrl}/towers/${encodeURIComponent(slugOrElement)}/assets`,
    );
  }

  getHeroTowerAchievements(slugOrElement: string) {
    return this.requestJson<any[]>(
      `${this.urls.heroesApiUrl}/towers/${encodeURIComponent(slugOrElement)}/achievements`,
    );
  }

  /* ------------------------------- Lemon Boards ----------------------------- */

  getBoardNotes(slug: string, limit = 30) {
    return this.requestJson<any[]>(
      `${this.urls.boardsApiUrl}/boards/${encodeURIComponent(slug)}/notes?limit=${limit}&sort=recent`,
    );
  }

  ensureBoard(slug: string, title: string, description?: string) {
    return this.requestJson<Record<string, any>>(`${this.urls.boardsApiUrl}/boards`, {
      method: 'POST',
      body: JSON.stringify({
        slug,
        title,
        description: description ?? undefined,
        mode: 'SIMPLE',
        privacy: 'PUBLIC',
        allowAgents: true,
      }),
    });
  }

  createBoardNote(slug: string, dto: Record<string, any>) {
    return this.requestJson<Record<string, any>>(
      `${this.urls.boardsApiUrl}/boards/${encodeURIComponent(slug)}/notes`,
      { method: 'POST', body: JSON.stringify(dto) },
    );
  }
}
