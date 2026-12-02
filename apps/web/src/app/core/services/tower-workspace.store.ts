import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  EconomyRealm,
  MarketLotKind,
  MarketOverviewResponse,
  TowerBoardTask,
  TowerElement,
  TowerWorkspaceResponse,
} from '../models/tower.models';

@Injectable({ providedIn: 'root' })
export class TowerWorkspaceStore {
  private readonly http = inject(HttpClient);
  private readonly apiBase = `${environment.apiBaseUrl}/towers`;
  private streamSource: EventSource | null = null;
  private reloadTimer: ReturnType<typeof setTimeout> | null = null;
  private currentSlug: string | null = null;

  readonly workspace = signal<TowerWorkspaceResponse | null>(null);
  readonly market = signal<MarketOverviewResponse | null>(null);
  readonly realm = signal<EconomyRealm>('live');
  readonly isLoading = signal<boolean>(false);
  readonly isMarketLoading = signal<boolean>(false);
  readonly isSyncingFeed = signal<boolean>(false);
  readonly isSubmitting = signal<boolean>(false);
  readonly loadError = signal<string | null>(null);
  readonly marketError = signal<string | null>(null);
  readonly selectedBoardTaskId = signal<string | null>(null);

  readonly selectedBoardTask = computed<TowerBoardTask | null>(() => {
    const id = this.selectedBoardTaskId();
    if (!id) return null;
    return this.workspace()?.tasksBoard.tasks.find((t) => t.id === id) ?? null;
  });

  async loadWorkspace(towerSlug: string, opts?: { silent?: boolean }): Promise<void> {
    this.currentSlug = towerSlug;
    if (!opts?.silent) this.isLoading.set(true);
    this.loadError.set(null);
    try {
      const data = await firstValueFrom(
        this.http.get<TowerWorkspaceResponse>(
          `${this.apiBase}/${encodeURIComponent(towerSlug)}/workspace?realm=${this.realm()}`,
        ),
      );
      this.workspace.set(data);
    } catch (err) {
      this.loadError.set(err instanceof Error ? err.message : 'Не удалось загрузить данные башни');
    } finally {
      this.isLoading.set(false);
    }
  }

  connectStream(towerSlug: string): void {
    this.disconnectStream();
    this.currentSlug = towerSlug;
    if (typeof EventSource === 'undefined') return;
    const es = new EventSource(`${this.apiBase}/${encodeURIComponent(towerSlug)}/stream`);
    this.streamSource = es;
    const schedule = () => {
      if (this.reloadTimer) clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => {
        if (this.currentSlug) void this.loadWorkspace(this.currentSlug, { silent: true });
      }, 250);
    };
    for (const evName of [
      'open_task_created',
      'open_task_joined',
      'task_updated',
      'todo_toggled',
      'comment_added',
      'timeline_note_posted',
      'seasons_synced',
      'seasons_impulse',
      'transaction_recorded',
    ]) {
      es.addEventListener(evName, schedule);
    }
  }

  disconnectStream(): void {
    if (this.reloadTimer) {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = null;
    }
    if (this.streamSource) {
      this.streamSource.close();
      this.streamSource = null;
    }
  }

  async switchRealm(towerSlug: string, nextRealm: EconomyRealm): Promise<void> {
    this.realm.set(nextRealm);
    await this.loadWorkspace(towerSlug);
  }

  async createOpenTask(
    towerSlug: string,
    payload: {
      title: string;
      description?: string;
      priority?: string;
      rewardAmount?: number;
      currency?: string;
      tags?: string[];
      reporterActorId?: string;
    },
  ): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${this.apiBase}/${encodeURIComponent(towerSlug)}/open-tasks`, payload),
      );
      await this.loadWorkspace(towerSlug, { silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async joinOpenTask(
    towerSlug: string,
    taskId: string,
    payload: {
      actorId?: string;
      accountId?: string;
      displayName?: string;
      source?: 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';
    },
  ): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(
          `${this.apiBase}/${encodeURIComponent(towerSlug)}/open-tasks/${encodeURIComponent(taskId)}/join`,
          payload,
        ),
      );
      await this.loadWorkspace(towerSlug, { silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async moveBoardTask(towerSlug: string, taskId: string, status: string): Promise<void> {
    await firstValueFrom(
      this.http.patch(
        `${this.apiBase}/${encodeURIComponent(towerSlug)}/tasks/${encodeURIComponent(taskId)}`,
        { status },
      ),
    );
    await this.loadWorkspace(towerSlug, { silent: true });
  }

  async toggleTodo(
    towerSlug: string,
    taskId: string,
    todoId: string,
    completedBy?: string,
  ): Promise<void> {
    await firstValueFrom(
      this.http.post(
        `${this.apiBase}/${encodeURIComponent(towerSlug)}/tasks/${encodeURIComponent(taskId)}/todos/${encodeURIComponent(todoId)}/toggle`,
        completedBy ? { completedBy } : {},
      ),
    );
    await this.loadWorkspace(towerSlug, { silent: true });
  }

  async addTaskComment(
    towerSlug: string,
    taskId: string,
    payload: { authorAccountId: string; body: string },
  ): Promise<void> {
    await firstValueFrom(
      this.http.post(
        `${this.apiBase}/${encodeURIComponent(towerSlug)}/tasks/${encodeURIComponent(taskId)}/comments`,
        payload,
      ),
    );
    await this.loadWorkspace(towerSlug, { silent: true });
  }

  async postTimelineNote(
    towerSlug: string,
    payload: { text: string; title?: string; actorId?: string; tags?: string[]; type?: string },
  ): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${this.apiBase}/${encodeURIComponent(towerSlug)}/timeline-notes`, payload),
      );
      await this.loadWorkspace(towerSlug, { silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async syncSeasonsFeed(towerSlug: string): Promise<{ syncedCount: number; failedCount: number }> {
    this.isSyncingFeed.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<{ syncedCount: number; failedCount: number }>(
          `${this.apiBase}/${encodeURIComponent(towerSlug)}/feed/sync`,
          {},
        ),
      );
      await this.loadWorkspace(towerSlug, { silent: true });
      return res;
    } finally {
      this.isSyncingFeed.set(false);
    }
  }

  async recordTransaction(
    towerSlug: string,
    payload: Record<string, unknown>,
  ): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${this.apiBase}/${encodeURIComponent(towerSlug)}/transactions`, payload),
      );
      await this.loadWorkspace(towerSlug, { silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async loadMarket(opts?: { silent?: boolean }): Promise<void> {
    if (!opts?.silent) this.isMarketLoading.set(true);
    this.marketError.set(null);
    try {
      const data = await firstValueFrom(
        this.http.get<MarketOverviewResponse>(`${this.apiBase}/market?realm=${this.realm()}`),
      );
      this.market.set(data);
    } catch (err) {
      this.marketError.set(err instanceof Error ? err.message : 'Не удалось загрузить рынок задач');
    } finally {
      this.isMarketLoading.set(false);
    }
  }

  async switchMarketRealm(nextRealm: EconomyRealm): Promise<void> {
    this.realm.set(nextRealm);
    await this.loadMarket();
  }

  async createMarketLot(payload: {
    towerElement: TowerElement;
    title: string;
    description?: string;
    kind: MarketLotKind;
    priceAmount: number;
    currency: string;
    ownerActorId?: string;
  }): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${this.apiBase}/market/lots`, {
          ...payload,
          realm: this.realm(),
        }),
      );
      await this.loadMarket({ silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async purchaseMarketLot(lotId: string, actorId: string): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(`${this.apiBase}/market/lots/${encodeURIComponent(lotId)}/purchase`, {
          actorId,
          realm: this.realm(),
        }),
      );
      await this.loadMarket({ silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }

  async joinMarketTask(
    towerSlug: string,
    taskId: string,
    payload: {
      actorId?: string;
      accountId?: string;
      displayName?: string;
      source?: 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';
    },
  ): Promise<void> {
    this.isSubmitting.set(true);
    try {
      await firstValueFrom(
        this.http.post(
          `${this.apiBase}/${encodeURIComponent(towerSlug)}/open-tasks/${encodeURIComponent(taskId)}/join`,
          payload,
        ),
      );
      await this.loadMarket({ silent: true });
    } finally {
      this.isSubmitting.set(false);
    }
  }
}
