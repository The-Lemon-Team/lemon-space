import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import {
  TowerDirectoryEntry,
  TowerFeedHistoryView,
  UpstreamStatus,
} from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-feed-history-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-feed-history-panel.component.html',
})
export class TowerFeedHistoryPanelComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly feedHistory = input<TowerFeedHistoryView | null>(null);
  readonly upstream = input<UpstreamStatus | null>(null);
  readonly isSyncing = input<boolean>(false);

  readonly syncFeed = output<void>();
}
