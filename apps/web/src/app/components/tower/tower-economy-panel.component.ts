import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  EconomyRealm,
  TowerDirectoryEntry,
  TowerEconomyCardData,
  TowerTransactionItem,
  UpstreamStatus,
} from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-economy-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-economy-panel.component.html',
})
export class TowerEconomyPanelComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly economyCard = input<TowerEconomyCardData | null>(null);
  readonly transactions = input<TowerTransactionItem[]>([]);
  readonly localWalletBalance = input<number>(0);
  readonly realm = input<EconomyRealm>('live');
  readonly upstream = input<UpstreamStatus | null>(null);
  readonly economyWebUrl = input<string>('http://localhost:4220');

  readonly realmChanged = output<EconomyRealm>();
  readonly recordTransactionClicked = output<void>();

  readonly treasuryEntries = computed<Array<{ currency: string; amount: number }>>(() => {
    const balances =
      this.economyCard()?.towerAccount?.balances ??
      this.economyCard()?.ownBalances ??
      {};
    return Object.entries(balances)
      .filter(([, amt]) => Number(amt) !== 0)
      .map(([currency, amount]) => ({ currency, amount: Number(amount) }));
  });

  readonly totalEntries = computed<Array<{ currency: string; amount: number }>>(() => {
    const totals = this.economyCard()?.totalBalances ?? {};
    return Object.entries(totals)
      .filter(([, amt]) => Number(amt) !== 0)
      .map(([currency, amount]) => ({ currency, amount: Number(amount) }));
  });
}
