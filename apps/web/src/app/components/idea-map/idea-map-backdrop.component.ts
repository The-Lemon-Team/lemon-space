import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SpaceTheme } from '../../core/models/idea-map.models';

@Component({
  selector: 'app-idea-map-backdrop',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-backdrop.component.html',
  styleUrl: './idea-map-backdrop.component.css',
})
export class IdeaMapBackdropComponent {
  readonly theme = input.required<SpaceTheme>();
}
