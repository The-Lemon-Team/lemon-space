import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { TowerBoardPanelComponent } from '../../components/tower/tower-board-panel.component';
import { TowerEconomyPanelComponent } from '../../components/tower/tower-economy-panel.component';
import { TowerFeedHistoryPanelComponent } from '../../components/tower/tower-feed-history-panel.component';
import { TowerOpenTaskModalComponent } from '../../components/tower/tower-open-task-modal.component';
import { TowerOpenTasksCardComponent } from '../../components/tower/tower-open-tasks-card.component';
import { TowerParticipantsPanelComponent } from '../../components/tower/tower-participants-panel.component';
import { TowerTaskDetailModalComponent } from '../../components/tower/tower-task-detail-modal.component';
import { TowerTimelinePanelComponent } from '../../components/tower/tower-timeline-panel.component';
import { TowerTransactionModalComponent } from '../../components/tower/tower-transaction-modal.component';
import {
  EconomyRealm,
  OpenTowerTaskView,
  TOWER_DIRECTORY,
  TowerBoardColumn,
  TowerDirectoryEntry,
  TowerPageTab,
  resolveTowerByParam,
} from '../../core/models/tower.models';
import { SpaceStoreService } from '../../core/services/space-store.service';
import { TowerWorkspaceStore } from '../../core/services/tower-workspace.store';

@Component({
  selector: 'app-tower-page',
  standalone: true,
  imports: [
    RouterLink,
    TowerOpenTasksCardComponent,
    TowerEconomyPanelComponent,
    TowerParticipantsPanelComponent,
    TowerBoardPanelComponent,
    TowerTimelinePanelComponent,
    TowerFeedHistoryPanelComponent,
    TowerOpenTaskModalComponent,
    TowerTransactionModalComponent,
    TowerTaskDetailModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-page.component.html',
})
export class TowerPageComponent implements OnDestroy {
  private readonly route = inject(ActivatedRoute);
  readonly store = inject(SpaceStoreService);
  readonly ws = inject(TowerWorkspaceStore);

  readonly allTowers = TOWER_DIRECTORY;
  readonly upstreamUrls = environment.upstreamUrls;
  readonly heroesWebUrl = environment.upstreamUrls.heroesWeb;
  readonly activeTab = signal<TowerPageTab>('WORKSPACE');
  readonly modalMode = signal<'OPEN_TASK' | 'TRANSACTION' | null>(null);

  readonly tabs: Array<{ id: TowerPageTab; label: string }> = [
    { id: 'WORKSPACE', label: '🧩 Обзор башни' },
    { id: 'OPEN_TASKS', label: '📌 Открытые задачи' },
    { id: 'BOARD', label: '📋 Доска задач' },
    { id: 'TIMELINE', label: '🕒 Таймлайн' },
    { id: 'ECONOMY', label: '💰 Экономика' },
    { id: 'FEED', label: '🌊 Seasons' },
    { id: 'SOCIAL', label: '🏛️ Профиль башни' },
  ];

  private readonly towerParam = toSignal(
    this.route.paramMap.pipe(map((pm) => pm.get('tower'))),
    { initialValue: this.route.snapshot.paramMap.get('tower') },
  );

  readonly tower = computed<TowerDirectoryEntry>(() => resolveTowerByParam(this.towerParam()));

  readonly activeHeroLabel = computed<string>(() => {
    const ch = this.store.activeCharacter();
    return ch ? `${ch.emoji} ${ch.name}` : 'Участник';
  });

  readonly activeActorId = computed<string>(() => {
    const ch = this.store.activeCharacter();
    if (!ch) return 'actor-alexey';
    return ch.id.startsWith('actor-') ? ch.id : `actor-${ch.id}`;
  });

  readonly localWalletBalance = computed<number>(() => {
    const prof = this.store.profile();
    const code = this.tower().defaultCurrency.code;
    return prof?.wallet.find((w) => w.code === code)?.amount ?? 0;
  });

  readonly primaryLocalBaseId = computed<string | null>(() => {
    const el = this.tower().element;
    const bases = this.store.mapBases();
    const matched = el === 'GENESIS' ? bases[0] : bases.find((b) => b.tower === el);
    return matched?.id ?? null;
  });

  readonly boardColumns = computed<TowerBoardColumn[]>(() => {
    return this.ws.workspace()?.tasksBoard.board?.columns ?? [];
  });

  constructor() {
    effect(
      () => {
        const slug = this.tower().slug;
        this.ws.selectedBoardTaskId.set(null);
        void this.ws.loadWorkspace(slug);
        this.ws.connectStream(slug);
      },
      { allowSignalWrites: true },
    );
  }

  ngOnDestroy(): void {
    this.ws.disconnectStream();
  }

  async onJoinOpenTask(task: OpenTowerTaskView): Promise<void> {
    const ch = this.store.activeCharacter();
    if (task.source === 'SPACE_KERNEL') {
      await this.store.claimTask(task.id, true);
      await this.ws.loadWorkspace(this.tower().slug, { silent: true });
      return;
    }
    await this.ws.joinOpenTask(this.tower().slug, task.id, {
      actorId: this.activeActorId(),
      displayName: ch?.name || 'Герой',
      source: task.source,
    });
    this.store.notify(`Подключились к задаче: ${task.title}`);
  }

  async onCreateOpenTask(payload: {
    title: string;
    description: string;
    priority: string;
    rewardAmount: number;
    currency: string;
    tags: string[];
  }): Promise<void> {
    await this.ws.createOpenTask(this.tower().slug, {
      ...payload,
      reporterActorId: this.activeActorId(),
    });
    this.modalMode.set(null);
    this.store.notify(`Открытая задача «${payload.title}» создана`);
  }

  async onPostTimelineNote(payload: {
    title?: string;
    text: string;
    type: string;
    tags: string[];
  }): Promise<void> {
    await this.ws.postTimelineNote(this.tower().slug, {
      ...payload,
      actorId: this.activeActorId(),
    });
    this.store.notify('Заметка добавлена в таймлайн башни');
  }

  async onSyncFeed(): Promise<void> {
    const res = await this.ws.syncSeasonsFeed(this.tower().slug);
    this.store.notify(`Seasons: синхронизировано ${res.syncedCount} записей`);
  }

  async onRecordTransaction(payload: Record<string, unknown>): Promise<void> {
    await this.ws.recordTransaction(this.tower().slug, payload);
    this.modalMode.set(null);
    this.store.notify('Транзакция проведена в леджер');
  }

  async onStationLocalHero(): Promise<void> {
    const baseId = this.primaryLocalBaseId();
    if (!baseId) return;
    await this.store.stationActiveCharacter(baseId);
    await this.ws.loadWorkspace(this.tower().slug, { silent: true });
  }

  onSwitchRealm(realm: EconomyRealm): void {
    void this.ws.switchRealm(this.tower().slug, realm);
  }
}
