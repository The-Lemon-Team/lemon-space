import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  TowerBoardColumn,
  TowerBoardTask,
  TowerDirectoryEntry,
  UpstreamStatus,
} from '../../core/models/tower.models';

const FALLBACK_COLUMNS: TowerBoardColumn[] = [
  { id: 'BACKLOG', title: 'Бэклог', color: 'slate', order: 0 },
  { id: 'TODO', title: 'К выполнению', color: 'sky', order: 1 },
  { id: 'IN_PROGRESS', title: 'В работе', color: 'amber', order: 2 },
  { id: 'IN_REVIEW', title: 'На проверке', color: 'violet', order: 3 },
  { id: 'DONE', title: 'Готово', color: 'emerald', order: 4 },
];

@Component({
  selector: 'app-tower-board-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-board-panel.component.html',
})
export class TowerBoardPanelComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly columns = input<TowerBoardColumn[]>([]);
  readonly tasks = input<TowerBoardTask[]>([]);
  readonly upstream = input<UpstreamStatus | null>(null);
  readonly tasksWebUrl = input<string>('http://localhost:4230');

  readonly moveTask = output<{ taskId: string; status: string }>();
  readonly selectTask = output<TowerBoardTask>();
  readonly createTaskClicked = output<void>();

  readonly activeColumns = computed<TowerBoardColumn[]>(() => {
    const cols = this.columns();
    const list = cols.length > 0 ? [...cols] : [...FALLBACK_COLUMNS];
    return list.sort((a, b) => a.order - b.order);
  });

  tasksInColumn(columnId: string): TowerBoardTask[] {
    return this.tasks().filter((t) => t.status === columnId);
  }

  completedTodosCount(task: TowerBoardTask): number {
    return task.todoItems.filter((item) => item.completed).length;
  }

  priorityClass(priority: string): string {
    switch (priority) {
      case 'CRITICAL':
        return 'bg-danger/15 text-danger border-danger/30';
      case 'HIGH':
        return 'bg-warning/15 text-warning border-warning/30';
      case 'LOW':
        return 'bg-tile text-text-muted border-tile-border';
      default:
        return 'bg-info/15 text-info border-info/30';
    }
  }
}
