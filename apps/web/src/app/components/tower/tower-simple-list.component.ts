import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import {
  EconomyRealm,
  TOWER_DIRECTORY,
  TowerDirectoryEntry,
  TowerSummaryCardView,
} from '../../core/models/tower.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

export interface SimpleTowerCardVm {
  tower: TowerDirectoryEntry;
  treasuryPrimary: number;
  totalPrimary: number;
  apBalance: number;
  openTasksCount: number;
  boardTasksCount: number;
  lotsCount: number;
  participantsCount: number;
  localBasesCount: number;
  isOpen: boolean;
}

@Component({
  selector: 'app-tower-simple-list',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-simple-list.component.html',
})
export class TowerSimpleListComponent {
  readonly store = inject(SpaceStoreService);
  readonly upstreamUrls = environment.upstreamUrls;

  readonly cards = input<TowerSummaryCardView[]>([]);
  readonly isLoading = input<boolean>(false);
  readonly realm = input<EconomyRealm>('live');
  readonly marketError = input<string | null>(null);

  readonly switchRealm = output<EconomyRealm>();
  readonly refreshList = output<void>();

  readonly mergedCards = computed<SimpleTowerCardVm[]>(() => {
    const serverByEl = new Map(this.cards().map((c) => [c.tower.element, c]));
    const localBases = this.store.mapBases();
    const wallet = this.store.walletByTower();

    return TOWER_DIRECTORY.map((entry) => {
      const srv = serverByEl.get(entry.element);
      const code = entry.defaultCurrency.code;
      const localWalletAmt = wallet.find((w) => w.code === code)?.amount ?? 0;
      const basesForTower =
        entry.element === 'GENESIS'
          ? localBases
          : localBases.filter((b) => b.tower === entry.element);
      const localOpenTasks = basesForTower.reduce((sum, b) => sum + (b.openTasks ?? 0), 0);

      const treasuryPrimary = srv ? (srv.treasuryBalances?.[code] ?? 0) : localWalletAmt;
      const totalPrimary = srv ? (srv.totalBalances?.[code] ?? treasuryPrimary) : localWalletAmt;
      const apBalance = srv ? (srv.treasuryBalances?.['AP'] ?? 0) : 0;

      return {
        tower: entry,
        treasuryPrimary,
        totalPrimary,
        apBalance,
        openTasksCount: srv ? srv.openTasksCount : localOpenTasks,
        boardTasksCount: srv?.boardTasksCount ?? 0,
        lotsCount: srv?.lotsCount ?? 0,
        participantsCount: srv?.participantsCount ?? 0,
        localBasesCount: basesForTower.length,
        isOpen: srv?.isOpen ?? true,
      };
    });
  });

  readonly totals = computed(() => {
    const list = this.mergedCards();
    return {
      openTasks: list.reduce((acc, item) => acc + item.openTasksCount, 0),
      boardTasks: list.reduce((acc, item) => acc + item.boardTasksCount, 0),
      lots: list.reduce((acc, item) => acc + item.lotsCount, 0),
      participants: list.reduce((acc, item) => acc + item.participantsCount, 0),
    };
  });
}
