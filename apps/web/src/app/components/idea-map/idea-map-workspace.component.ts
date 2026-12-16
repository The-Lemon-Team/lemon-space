import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { IdeaMapStore } from '../../core/services/idea-map.store';
import { SpaceStoreService } from '../../core/services/space-store.service';
import { SpaceTheme } from '../../core/models/idea-map.models';
import { SpaceHeroPresenceSummaryView } from '../../core/models/heroic-path.models';
import { HeroicPathDrawerComponent } from './heroic-path-drawer.component';
import { IdeaMapBackdropComponent } from './idea-map-backdrop.component';
import { IdeaMapCanvasComponent } from './idea-map-canvas.component';
import { IdeaMapInspectorComponent } from './idea-map-inspector.component';
import { IdeaMapModalsComponent } from './idea-map-modals.component';

@Component({
  selector: 'app-idea-map-workspace',
  standalone: true,
  imports: [
    IdeaMapBackdropComponent,
    IdeaMapCanvasComponent,
    IdeaMapInspectorComponent,
    IdeaMapModalsComponent,
    HeroicPathDrawerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-workspace.component.html',
})
export class IdeaMapWorkspaceComponent implements OnInit {
  readonly store = inject(IdeaMapStore);
  readonly spaceStore = inject(SpaceStoreService);
  private readonly router = inject(Router);

  readonly themes: Array<{ id: SpaceTheme; label: string }> = [
    { id: 'cyberpunk', label: '🦾 Киберпанк' },
    { id: 'newyear', label: '🎄 Праздник' },
    { id: 'cosmos', label: '🌌 Космос' },
    { id: 'jungle', label: '🌴 Джунгли' },
  ];

  ngOnInit(): void {
    void this.store.loadSnapshot();
  }

  heroLabel(hero: SpaceHeroPresenceSummaryView): string {
    return hero.displayName?.trim() || hero.actorId.replace(/^actor-/, '');
  }

  setMapMode(mode: 'stations' | 'heroic'): void {
    this.store.mapMode.set(mode);
    void this.router.navigate([mode === 'heroic' ? '/idea-map/path' : '/idea-map']);
  }

  onSwitchToHeroicMap(): void {
    this.setMapMode('heroic');
  }

  onSelectWaypointFromDrawer(waypointId: string): void {
    this.store.mapMode.set('heroic');
    void this.store.selectTarget('waypoint', waypointId);
  }

  async onArchiveHallOfFame(waypointId: string): Promise<void> {
    await this.store.archiveToHallOfFame(waypointId, '+250 AP · Знак Свершения');
    this.store.showHallOfFameModal.set(true);
  }
}
