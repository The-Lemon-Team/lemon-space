import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs/operators';
import { MarketLotModalComponent } from '../../components/tower/market-lot-modal.component';
import {
  EconomyRealm,
  MarketLotKind,
  MarketLotView,
  OpenTowerTaskView,
  TOWER_DIRECTORY,
  TowerDirectoryEntry,
  TowerElement,
} from '../../core/models/tower.models';
import { SpaceStoreService } from '../../core/services/space-store.service';
import { TowerWorkspaceStore } from '../../core/services/tower-workspace.store';

export type MarketTab = 'TASKS' | 'LOTS';
export type TowerFilter = 'ALL' | TowerElement;
export type SourceFilter = 'ALL' | 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';

@Component({
  selector: 'app-market-page',
  standalone: true,
  imports: [RouterLink, FormsModule, MarketLotModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './market-page.component.html',
})
export class MarketPageComponent {
  private readonly route = inject(ActivatedRoute);
  readonly store = inject(SpaceStoreService);
  readonly ws = inject(TowerWorkspaceStore);

  readonly towers = TOWER_DIRECTORY;
  readonly activeTab = signal<MarketTab>('TASKS');
  readonly selectedTower = signal<TowerFilter>('ALL');
  readonly selectedSource = signal<SourceFilter>('ALL');
  readonly searchQuery = signal<string>('');
  readonly isLotModalOpen = signal<boolean>(false);

  private readonly towerQuery = toSignal(
    this.route.queryParamMap.pipe(map((pm) => pm.get('tower'))),
    { initialValue: this.route.snapshot.queryParamMap.get('tower') },
  );

  readonly activeActorId = computed<string>(() => {
    const ch = this.store.activeCharacter();
    if (!ch) return 'actor-alexey';
    return ch.id.startsWith('actor-') ? ch.id : `actor-${ch.id}`;
  });

  readonly modalDefaultTower = computed<TowerElement>(() => {
    const f = this.selectedTower();
    return f === 'ALL' ? 'GENESIS' : f;
  });

  readonly filteredTasks = computed<OpenTowerTaskView[]>(() => {
    const tasks = this.ws.market()?.openTasks ?? [];
    const tower = this.selectedTower();
    const source = this.selectedSource();
    const q = this.searchQuery().trim().toLowerCase();

    return tasks.filter((t) => {
      if (tower !== 'ALL' && (t.towerElement ?? 'GENESIS') !== tower) return false;
      if (source !== 'ALL' && t.source !== source) return false;
      if (!q) return true;
      const hay = `${t.key ?? ''} ${t.title} ${t.description ?? ''} ${t.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  });

  readonly filteredLots = computed<MarketLotView[]>(() => {
    const lots = this.ws.market()?.lots ?? [];
    const tower = this.selectedTower();
    const q = this.searchQuery().trim().toLowerCase();

    return lots.filter((l) => {
      if (tower !== 'ALL' && l.towerElement !== tower) return false;
      if (!q) return true;
      const hay = `${l.title} ${l.description ?? ''} ${l.kind} ${l.currency}`.toLowerCase();
      return hay.includes(q);
    });
  });

  constructor() {
    const initialTower = this.towerQuery()?.toUpperCase();
    if (
      initialTower === 'GENESIS' ||
      initialTower === 'EARTH' ||
      initialTower === 'WATER' ||
      initialTower === 'FIRE' ||
      initialTower === 'AIR'
    ) {
      this.selectedTower.set(initialTower);
    }
    void this.ws.loadMarket();
  }

  towerMeta(el?: TowerElement | null): TowerDirectoryEntry {
    return this.towers.find((t) => t.element === el) ?? this.towers[0];
  }

  onSwitchRealm(realm: EconomyRealm): void {
    void this.ws.switchMarketRealm(realm);
  }

  async onJoinTask(task: OpenTowerTaskView): Promise<void> {
    if (task.source === 'SPACE_KERNEL') {
      await this.store.claimTask(task.id, true);
      await this.ws.loadMarket({ silent: true });
      return;
    }
    const meta = this.towerMeta(task.towerElement);
    const ch = this.store.activeCharacter();
    await this.ws.joinMarketTask(meta.slug, task.id, {
      actorId: this.activeActorId(),
      displayName: ch?.name || 'Герой',
      source: task.source,
    });
    this.store.notify(`Вы подключились к задаче «${task.title}»`);
  }

  async onCreateLot(payload: {
    towerElement: TowerElement;
    title: string;
    description: string;
    kind: MarketLotKind;
    priceAmount: number;
    currency: string;
  }): Promise<void> {
    await this.ws.createMarketLot({
      ...payload,
      ownerActorId: this.activeActorId(),
    });
    this.isLotModalOpen.set(false);
    this.activeTab.set('LOTS');
    this.store.notify(`Лот «${payload.title}» опубликован на рынке`);
  }

  async onPurchaseLot(lot: MarketLotView): Promise<void> {
    await this.ws.purchaseMarketLot(lot.id, this.activeActorId());
    this.store.notify(`Заказ на лот «${lot.title}» оформлен`);
  }
}
