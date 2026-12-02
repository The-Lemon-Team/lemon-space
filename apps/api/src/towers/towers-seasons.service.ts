import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  FeedNeuron,
  IngestSeasonNoteInput,
  SeasonsApiClient,
  SeasonsCombinatorBridge,
  SeasonsLiveNoteImpulse,
  SeasonsSseBus,
} from '@lemon/seasons-neurons';
import { Observable, Subject } from 'rxjs';
import {
  TOWER_CATALOG,
  TowerCatalogEntry,
  TowerElement,
  TowerFeedHistoryView,
  TowerFeedItemView,
} from './towers.types';

export const SPACE_SEASONS_STREAM_SLUG = 'lemon-space';

function mapSeasonNote(raw: any): TowerFeedItemView {
  return {
    id: String(raw?.id ?? ''),
    externalId: raw?.externalId ?? null,
    title: String(raw?.title || 'Событие башни'),
    content: String(raw?.rawContent ?? raw?.description ?? raw?.content ?? ''),
    summary: raw?.summary ?? null,
    type: String(raw?.type || 'EVENT'),
    author: raw?.author ?? null,
    tags: Array.isArray(raw?.tags) ? raw.tags.map(String) : [],
    startDate: raw?.startDate ?? null,
    createdAt: raw?.createdAt ?? null,
  };
}

@Injectable()
export class TowersSeasonsService implements OnModuleDestroy {
  private readonly logger = new Logger(TowersSeasonsService.name);
  readonly baseUrl: string;
  private readonly client: SeasonsApiClient;
  private readonly bridge: SeasonsCombinatorBridge;
  private readonly sseBus: SeasonsSseBus;
  private readonly feedNeurons = new Map<TowerElement, FeedNeuron>();
  private readonly liveEvents$ = new Subject<{ tower: TowerElement | null; impulse: SeasonsLiveNoteImpulse }>();
  private topologyEnsured = false;
  private sseStarted = false;

  constructor(opts?: { baseUrl?: string; token?: string; fetchImpl?: typeof fetch }) {
    this.baseUrl = (opts?.baseUrl || process.env.LEMON_SEASONS_URL || 'http://127.0.0.1:3001').replace(
      /\/+$/,
      '',
    );
    const token =
      opts?.token ||
      process.env.LEMON_SEASONS_TOKEN ||
      process.env.ADMIN_TOKEN ||
      'lenta_adm_master_permanent_7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c';

    this.client = new SeasonsApiClient({
      baseUrl: this.baseUrl,
      token,
      fetchImpl: opts?.fetchImpl,
    });
    this.bridge = new SeasonsCombinatorBridge({
      seasons: this.client,
      defaultStreamSlug: SPACE_SEASONS_STREAM_SLUG,
      defaultPrivacy: 'public',
      bestEffortTelemetry: true,
    });
    this.sseBus = new SeasonsSseBus({
      baseUrl: this.baseUrl,
      token,
      streamSlug: SPACE_SEASONS_STREAM_SLUG,
      includeTopology: false,
    });
  }

  get impulses$(): Observable<{ tower: TowerElement | null; impulse: SeasonsLiveNoteImpulse }> {
    return this.liveEvents$.asObservable();
  }

  onModuleDestroy(): void {
    for (const neuron of this.feedNeurons.values()) {
      neuron.disconnect();
    }
    this.feedNeurons.clear();
    this.bridge.destroy();
    this.sseBus.disconnect();
    this.liveEvents$.complete();
  }

  async ensureTopology(): Promise<boolean> {
    if (this.topologyEnsured) return true;
    try {
      await this.bridge.ensureTopology({
        streamSlug: SPACE_SEASONS_STREAM_SLUG,
        streamTitle: 'Lemon Space — Башни Стихий',
        streamIcon: '🌌',
        streamColor: '#f59e0b',
        privacy: 'public',
        feeds: TOWER_CATALOG.map((t) => ({
          slug: t.seasonsFeedSlug,
          title: `${t.emoji} ${t.title}`,
          description: t.subtitle,
          icon: t.emoji,
          privacy: 'public',
          hashtags: ['lemon-space', t.slug],
        })),
      });
      this.topologyEnsured = true;
      return true;
    } catch (err) {
      this.logger.debug(`Seasons topology ensure skipped: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private getOrCreateFeedNeuron(tower: TowerCatalogEntry): FeedNeuron {
    const existing = this.feedNeurons.get(tower.element);
    if (existing) return existing;
    const neuron = new FeedNeuron({
      feedSlug: tower.seasonsFeedSlug,
      apiClient: this.client,
      sseBus: this.sseBus,
      pageSize: 30,
      baseQuery: { sortBy: 'startDate', sortOrder: 'desc' },
    });
    this.feedNeurons.set(tower.element, neuron);
    return neuron;
  }

  ensureSseConnected(): void {
    if (this.sseStarted) return;
    this.sseStarted = true;
    try {
      this.sseBus.connect();
      this.sseBus.impulses$().subscribe((impulse: SeasonsLiveNoteImpulse) => {
        const matchedTower =
          TOWER_CATALOG.find((t) => t.seasonsFeedSlug === impulse.feedSlug)?.element ?? null;
        this.liveEvents$.next({ tower: matchedTower, impulse });
      });
    } catch (err) {
      this.sseStarted = false;
      this.logger.debug(`Seasons SSE skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async getTowerFeedHistory(
    tower: TowerCatalogEntry,
    opts?: { limit?: number; offset?: number; refresh?: boolean },
  ): Promise<TowerFeedHistoryView> {
    const limit = Math.min(100, Math.max(1, opts?.limit ?? 25));
    const offset = Math.max(0, opts?.offset ?? 0);
    try {
      await this.ensureTopology();
      if (offset === 0 && opts?.refresh) {
        const neuron = this.getOrCreateFeedNeuron(tower);
        const state = await neuron.connect(true);
        return {
          connected: true,
          streamSlug: tower.seasonsStreamSlug,
          feedSlug: tower.seasonsFeedSlug,
          total: state.total,
          limit: state.limit,
          offset: state.offset,
          hasMore: state.hasMore,
          items: state.items.map(mapSeasonNote),
        };
      }

      const page = await this.client.getFeedNotesPage(tower.seasonsFeedSlug, {
        limit,
        offset,
        sortBy: 'startDate',
        sortOrder: 'desc',
      });
      return {
        connected: true,
        streamSlug: tower.seasonsStreamSlug,
        feedSlug: tower.seasonsFeedSlug,
        total: page.total,
        limit: page.limit,
        offset: page.offset,
        hasMore: page.hasMore,
        items: page.items.map(mapSeasonNote),
      };
    } catch (err) {
      return {
        connected: false,
        streamSlug: tower.seasonsStreamSlug,
        feedSlug: tower.seasonsFeedSlug,
        total: 0,
        limit,
        offset,
        hasMore: false,
        items: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async ingestTowerNote(
    tower: TowerCatalogEntry,
    input: Omit<IngestSeasonNoteInput, 'feedSlug' | 'streamSlug'>,
  ): Promise<{ synced: boolean; noteId?: string; error?: string }> {
    try {
      await this.ensureTopology();
      const res = await this.client.ingestNote({
        ...input,
        streamSlug: tower.seasonsStreamSlug,
        feedSlug: tower.seasonsFeedSlug,
        privacy: input.privacy ?? 'public',
        status: input.status ?? 'PUBLISHED',
        origin: input.origin ?? 'lemon-space',
        tags: Array.from(new Set(['lemon-space', tower.slug, ...(input.tags ?? [])])),
      });
      return { synced: true, noteId: res.noteId };
    } catch (err) {
      return {
        synced: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  async syncTowerHistory(
    tower: TowerCatalogEntry,
    payload: { tasks: any[]; timelineNotes: any[]; transactions: any[] },
  ): Promise<{ syncedCount: number; failedCount: number; feedHistory: TowerFeedHistoryView }> {
    let syncedCount = 0;
    let failedCount = 0;

    const candidates: Array<Omit<IngestSeasonNoteInput, 'feedSlug' | 'streamSlug'>> = [];

    for (const note of payload.timelineNotes.slice(0, 15)) {
      if (!note?.id) continue;
      candidates.push({
        externalId: `space-timeline-${note.id}`,
        title: note.title || `${tower.emoji} ${note.actorName || tower.shortName}`,
        content: String(note.text || note.title || ''),
        type: 'EVENT',
        author: note.actorName || note.actorId || tower.shortName,
        startDate: note.dateKey ? `${note.dateKey}T${note.time || '12:00'}:00.000Z` : note.createdAt,
        tags: Array.isArray(note.tags) ? note.tags : [],
        metadata: { source: 'lemon-universe', boardId: tower.timelinesBoardId, noteId: note.id },
      });
    }

    for (const task of payload.tasks.slice(0, 15)) {
      if (!task?.id) continue;
      candidates.push({
        externalId: `space-task-${task.id}`,
        title: `${task.key ? `[${task.key}] ` : ''}${task.title}`,
        content: String(task.description || task.title || ''),
        type: task.status === 'DONE' || task.status === 'COMPLETED' ? 'DONE' : 'EVENT',
        author: tower.shortName,
        startDate: task.updatedAt || task.createdAt,
        tags: Array.isArray(task.tags) ? task.tags : [],
        metadata: { source: 'lemon-tasks', boardId: tower.tasksBoardId, taskId: task.id, status: task.status },
      });
    }

    for (const tx of payload.transactions.slice(0, 10)) {
      if (!tx?.id) continue;
      candidates.push({
        externalId: `space-tx-${tx.id}`,
        title: `${tx.kind}: ${tx.amount} ${tx.currency}`,
        content: String(tx.reason || `${tx.kind} ${tx.amount} ${tx.currency}`),
        type: 'EVENT',
        author: tx.issuer || tower.shortName,
        startDate: tx.createdAt,
        tags: ['economy', String(tx.kind || 'tx').toLowerCase()],
        metadata: { source: 'lemon-economy', txId: tx.id, kind: tx.kind },
      });
    }

    for (const item of candidates) {
      const res = await this.ingestTowerNote(tower, item);
      if (res.synced) syncedCount++;
      else failedCount++;
    }

    const feedHistory = await this.getTowerFeedHistory(tower, { refresh: true });
    return { syncedCount, failedCount, feedHistory };
  }
}
