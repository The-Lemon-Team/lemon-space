import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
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
  private readonly failedSrcs = signal<ReadonlySet<string>>(new Set());

  private readonly heroesWebUrl =
    typeof window !== 'undefined' && window.location?.hostname
      ? `http://${window.location.hostname}:4250`
      : 'http://127.0.0.1:4250';

  avatarSrc(url: string | null | undefined): string | null {
    const clean = url?.trim();
    if (!clean) return null;
    const resolved =
      clean.startsWith('/avatars/') || clean.startsWith('/api/media/')
        ? `${this.heroesWebUrl}${clean}`
        : clean;
    return this.failedSrcs().has(resolved) ? null : resolved;
  }

  onAvatarError(src: string): void {
    this.failedSrcs.update((prev) => {
      if (prev.has(src)) return prev;
      const next = new Set(prev);
      next.add(src);
      return next;
    });
  }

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
