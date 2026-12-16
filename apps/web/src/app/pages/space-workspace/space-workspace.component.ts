import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest } from 'rxjs';
import { SpaceCanvasComponent } from '../../components/space-canvas/space-canvas.component';
import { SpacePipeComponent } from '../../components/space-pipe/space-pipe.component';
import { TowerSimpleListComponent } from '../../components/tower/tower-simple-list.component';
import { IdeaMapWorkspaceComponent } from '../../components/idea-map/idea-map-workspace.component';
import { IdeaMapMode } from '../../core/models/idea-map.models';
import { EconomyRealm } from '../../core/models/tower.models';
import { IdeaMapStore } from '../../core/services/idea-map.store';
import { TowerWorkspaceStore } from '../../core/services/tower-workspace.store';

export type WorkspaceViewMode = 'CANVAS' | 'IDEA_MAP' | 'LIST';

@Component({
  selector: 'app-space-workspace',
  standalone: true,
  imports: [RouterLink, SpaceCanvasComponent, SpacePipeComponent, TowerSimpleListComponent, IdeaMapWorkspaceComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './space-workspace.component.html',
})
export class SpaceWorkspaceComponent {
  readonly ws = inject(TowerWorkspaceStore);
  private readonly ideaMap = inject(IdeaMapStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly viewMode = signal<WorkspaceViewMode>('CANVAS');

  constructor() {
    if (!this.ws.market()) {
      void this.ws.loadMarket({ silent: true });
    }

    combineLatest([this.route.data, this.route.paramMap])
      .pipe(takeUntilDestroyed())
      .subscribe(([data, params]) => {
        const mode = (data['viewMode'] as WorkspaceViewMode | undefined) ?? 'CANVAS';
        this.viewMode.set(mode);

        const mapMode = data['mapMode'] as IdeaMapMode | undefined;
        if (mapMode) {
          this.ideaMap.mapMode.set(mapMode);
        }

        const stationId = params.get('stationId');
        const waypointId = params.get('waypointId');
        if (stationId) {
          void this.ideaMap.selectTarget('station', stationId);
        } else if (waypointId) {
          void this.ideaMap.selectTarget('waypoint', waypointId);
        }
      });
  }

  setViewMode(mode: WorkspaceViewMode): void {
    this.viewMode.set(mode);
    if (mode === 'CANVAS') {
      void this.router.navigate(['/']);
    } else if (mode === 'IDEA_MAP') {
      const target = this.ideaMap.mapMode() === 'heroic' ? ['/idea-map/path'] : ['/idea-map'];
      void this.router.navigate(target);
    } else if (mode === 'LIST') {
      void this.ws.loadMarket({ silent: Boolean(this.ws.market()) });
    }
  }

  onSwitchRealm(realm: EconomyRealm): void {
    void this.ws.switchMarketRealm(realm);
  }
}
