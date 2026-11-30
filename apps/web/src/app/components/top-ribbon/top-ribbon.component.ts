import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CharacterView } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-top-ribbon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './top-ribbon.component.html',
})
export class TopRibbonComponent {
  readonly store = inject(SpaceStoreService);

  characterPillClass(ch: CharacterView): string {
    const active = this.store.activeCharacter()?.id === ch.id;
    if (active) {
      return 'bg-amber-400 text-slate-950 border-slate-950 shadow-cartoon-sm font-black';
    }
    return 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700 font-semibold';
  }

  characterStateBadge(ch: CharacterView): string {
    if (ch.breakerOpen) return '⏳ отдых';
    if (ch.busyWith) return '⚒️ занят';
    if (ch.location) return '🏰 на базе';
    return '✨ свободен';
  }
}
