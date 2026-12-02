import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  TowerDirectoryEntry,
  TowerTimelineNote,
  UpstreamStatus,
} from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-timeline-panel',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-timeline-panel.component.html',
})
export class TowerTimelinePanelComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly notes = input<TowerTimelineNote[]>([]);
  readonly upstream = input<UpstreamStatus | null>(null);
  readonly universeWebUrl = input<string>('http://localhost:4210');
  readonly activeHeroLabel = input<string>('Герой');
  readonly isSubmitting = input<boolean>(false);

  readonly postNote = output<{ title?: string; text: string; type: string; tags: string[] }>();

  readonly draftTitle = signal<string>('');
  readonly draftText = signal<string>('');
  readonly draftType = signal<'thought' | 'action' | 'proposal'>('thought');

  submitNote(): void {
    const text = this.draftText().trim();
    if (!text) return;
    this.postNote.emit({
      title: this.draftTitle().trim() || undefined,
      text,
      type: this.draftType(),
      tags: [this.tower().slug],
    });
    this.draftTitle.set('');
    this.draftText.set('');
  }
}
