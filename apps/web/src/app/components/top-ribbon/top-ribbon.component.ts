import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { CharacterView } from '../../core/models/space.models';
import { TOWER_DIRECTORY } from '../../core/models/tower.models';
import { IdeaMapStore } from '../../core/services/idea-map.store';
import { SpaceStoreService } from '../../core/services/space-store.service';
import { ThemeService } from '../../core/services/theme.service';

@Component({
  selector: 'app-top-ribbon',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './top-ribbon.component.html',
})
export class TopRibbonComponent {
  readonly store = inject(SpaceStoreService);
  readonly ideaMap = inject(IdeaMapStore);
  readonly theme = inject(ThemeService);
  readonly towers = TOWER_DIRECTORY;

  readonly apiPortLabel = computed(() => {
    const target = this.store.localBackendTarget();
    const match = /:(\d+)$/.exec(target);
    return match ? `API :${match[1]}` : 'LOCAL API';
  });

  characterPillClass(ch: CharacterView): string {
    const active = this.store.activeCharacter()?.id === ch.id;
    if (active) {
      return 'bg-primary-container text-primary border-primary-border font-medium';
    }
    return 'bg-tile-subtle text-text-secondary border-tile-border hover:bg-tile-muted hover:text-text-main font-normal';
  }

  characterStateBadge(ch: CharacterView): string {
    if (ch.breakerOpen) return 'отдых';
    if (ch.busyWith) return 'занят';
    if (ch.location) return 'на базе';
    return 'свободен';
  }
}
