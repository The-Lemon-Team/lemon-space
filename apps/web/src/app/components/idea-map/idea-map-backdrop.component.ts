import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { SpaceTheme } from '../../core/models/idea-map.models';

@Component({
  selector: 'app-idea-map-backdrop',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-backdrop.component.html',
  styleUrl: './idea-map-backdrop.component.css',
})
export class IdeaMapBackdropComponent {
  readonly theme = input<SpaceTheme>('cosmos');
  readonly overlayThemes = input<SpaceTheme[]>([]);
  readonly soft = input<boolean>(false);

  readonly activeThemes = computed<SpaceTheme[]>(() => {
    const out: SpaceTheme[] = [this.theme()];
    for (const t of this.overlayThemes()) {
      if (!out.includes(t)) out.push(t);
    }
    return out;
  });

  hasTheme(id: SpaceTheme): boolean {
    return this.activeThemes().includes(id);
  }
}
