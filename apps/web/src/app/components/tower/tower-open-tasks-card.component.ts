import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { OpenTowerTaskView, TowerDirectoryEntry } from '../../core/models/tower.models';

export type OpenTaskSourceFilter = 'ALL' | 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';

@Component({
  selector: 'app-tower-open-tasks-card',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-open-tasks-card.component.html',
})
export class TowerOpenTasksCardComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly tasks = input<OpenTowerTaskView[]>([]);
  readonly activeHeroLabel = input<string>('не выбран');
  readonly isSubmitting = input<boolean>(false);

  readonly joinTask = output<OpenTowerTaskView>();
  readonly createOpenTask = output<void>();

  readonly sourceFilter = signal<OpenTaskSourceFilter>('ALL');
  readonly searchQuery = signal<string>('');

  readonly filteredTasks = computed<OpenTowerTaskView[]>(() => {
    const src = this.sourceFilter();
    const q = this.searchQuery().trim().toLowerCase();
    return this.tasks().filter((t) => {
      if (src !== 'ALL' && t.source !== src) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  });

  sourceBadgeLabel(source: OpenTowerTaskView['source']): string {
    switch (source) {
      case 'TASKS':
        return 'Lemon Tasks';
      case 'ECONOMY':
        return 'Bounty';
      case 'SPACE_KERNEL':
        return 'Space Quest';
    }
  }

  sourceBadgeClass(source: OpenTowerTaskView['source']): string {
    switch (source) {
      case 'TASKS':
        return 'bg-info/15 text-info border-info/30';
      case 'ECONOMY':
        return 'bg-warning/15 text-warning border-warning/30';
      case 'SPACE_KERNEL':
        return 'bg-success/15 text-success border-success/30';
    }
  }
}
