import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TowerParticipantView } from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-participants-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-participants-panel.component.html',
})
export class TowerParticipantsPanelComponent {
  readonly participants = input<TowerParticipantView[]>([]);
  readonly activeHeroName = input<string | null>(null);
  readonly canStationLocally = input<boolean>(false);

  readonly stationHeroClicked = output<void>();

  balanceEntries(balances: Record<string, number>): Array<{ code: string; amount: number }> {
    return Object.entries(balances)
      .filter(([, amt]) => Number(amt) !== 0)
      .map(([code, amount]) => ({ code, amount: Number(amount) }));
  }

  avatarText(icon: string | null): string {
    if (!icon) return '🧑';
    if (icon.length <= 2) return icon;
    return '🛡️';
  }
}
