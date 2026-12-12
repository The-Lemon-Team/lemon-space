import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { BaseDetailModalComponent } from './components/base-detail-modal/base-detail-modal.component';
import { CharacterPresenceModalComponent } from './components/character-presence-modal/character-presence-modal.component';
import { EcosystemModalComponent } from './components/ecosystem-modal/ecosystem-modal.component';
import { ProfileModalComponent } from './components/profile-modal/profile-modal.component';
import { TopRibbonComponent } from './components/top-ribbon/top-ribbon.component';
import { SpaceStoreService } from './core/services/space-store.service';
import { ThemeService } from './core/services/theme.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    TopRibbonComponent,
    BaseDetailModalComponent,
    ProfileModalComponent,
    EcosystemModalComponent,
    CharacterPresenceModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './app.component.html',
})
export class AppComponent implements OnInit {
  readonly store = inject(SpaceStoreService);
  private readonly theme = inject(ThemeService);

  ngOnInit(): void {
    void this.theme.state();
    this.store.init();
  }
}
