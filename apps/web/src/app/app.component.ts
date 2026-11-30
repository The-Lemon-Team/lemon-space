import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { BaseDetailModalComponent } from './components/base-detail-modal/base-detail-modal.component';
import { ProfileModalComponent } from './components/profile-modal/profile-modal.component';
import { SpaceCanvasComponent } from './components/space-canvas/space-canvas.component';
import { SpacePipeComponent } from './components/space-pipe/space-pipe.component';
import { TopRibbonComponent } from './components/top-ribbon/top-ribbon.component';
import { SpaceStoreService } from './core/services/space-store.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    TopRibbonComponent,
    SpaceCanvasComponent,
    SpacePipeComponent,
    BaseDetailModalComponent,
    ProfileModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  readonly store = inject(SpaceStoreService);

  ngOnInit(): void {
    this.store.init();
  }
}
