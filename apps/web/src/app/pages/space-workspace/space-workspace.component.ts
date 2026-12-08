import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SpaceCanvasComponent } from '../../components/space-canvas/space-canvas.component';
import { SpacePipeComponent } from '../../components/space-pipe/space-pipe.component';
import { TowerSimpleListComponent } from '../../components/tower/tower-simple-list.component';
import { IdeaMapWorkspaceComponent } from '../../components/idea-map/idea-map-workspace.component';
import { EconomyRealm } from '../../core/models/tower.models';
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
  readonly viewMode = signal<WorkspaceViewMode>('CANVAS');

  constructor() {
    if (!this.ws.market()) {
      void this.ws.loadMarket({ silent: true });
    }
  }

  setViewMode(mode: WorkspaceViewMode): void {
    this.viewMode.set(mode);
    if (mode === 'LIST') {
      void this.ws.loadMarket({ silent: Boolean(this.ws.market()) });
    }
  }

  onSwitchRealm(realm: EconomyRealm): void {
    void this.ws.switchMarketRealm(realm);
  }
}
