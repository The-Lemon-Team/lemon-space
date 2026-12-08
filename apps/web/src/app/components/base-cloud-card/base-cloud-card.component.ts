import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  AssignmentItem,
  BaseDetailView,
  MapBaseCard,
  TaskItem,
} from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-base-cloud-card',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './base-cloud-card.component.html',
})
export class BaseCloudCardComponent {
  readonly store = inject(SpaceStoreService);

  readonly base = input.required<MapBaseCard>();
  readonly detail = input<BaseDetailView | null | undefined>(null);
  readonly compact = input<boolean>(false);

  readonly openInspect = output<string>();
  readonly startDrag = output<MouseEvent>();

  readonly activeTaskIndex = signal<number>(0);

  /** Смещение курсора (px), после которого press+release считается drag, а не кликом. */
  private static readonly DRAG_CLICK_THRESHOLD_PX = 3;
  private pressOrigin: { x: number; y: number } | null = null;

  readonly openTasks = computed<TaskItem[]>(() => {
    return this.detail()?.tasks.open ?? [];
  });

  readonly currentTask = computed<TaskItem | null>(() => {
    const list = this.openTasks();
    if (list.length === 0) return null;
    const idx = Math.min(this.activeTaskIndex(), list.length - 1);
    return list[Math.max(0, idx)] ?? null;
  });

  readonly currentTaskAssignment = computed<AssignmentItem | null>(() => {
    const task = this.currentTask();
    const prof = this.store.profile();
    if (!task || !prof) return null;
    return prof.activeAssignments.find((a) => a.taskId === task.id) ?? null;
  });

  /** Запоминаем точку нажатия, чтобы отличить клик по карточке от завершения drag&drop. */
  onCardMouseDown(event: MouseEvent): void {
    this.pressOrigin = { x: event.clientX, y: event.clientY };
  }

  onCardClick(event: MouseEvent): void {
    const origin = this.pressOrigin;
    this.pressOrigin = null;
    if (
      origin &&
      (Math.abs(event.clientX - origin.x) > BaseCloudCardComponent.DRAG_CLICK_THRESHOLD_PX ||
        Math.abs(event.clientY - origin.y) > BaseCloudCardComponent.DRAG_CLICK_THRESHOLD_PX)
    ) {
      // Станцию перетащили и «приземлили» — это простой drop, штаб не открываем.
      event.stopPropagation();
      event.preventDefault();
      return;
    }
    this.openInspect.emit(this.base().id);
  }

  prevTask(event: MouseEvent): void {
    event.stopPropagation();
    const len = this.openTasks().length;
    if (len <= 1) return;
    this.activeTaskIndex.update((i) => (i - 1 + len) % len);
  }

  nextTask(event: MouseEvent): void {
    event.stopPropagation();
    const len = this.openTasks().length;
    if (len <= 1) return;
    this.activeTaskIndex.update((i) => (i + 1) % len);
  }

  setTaskIndex(idx: number, event: MouseEvent): void {
    event.stopPropagation();
    this.activeTaskIndex.set(idx);
  }

  onClaimClick(taskId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.store.claimTask(taskId, false);
  }

  onSubmitClick(assignmentId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.store.submitAssignment(assignmentId, 'Выполнено с карточки базы', false);
  }

  onStationClick(event: MouseEvent): void {
    event.stopPropagation();
    this.store.stationActiveCharacter(this.base().id);
  }

  topicCount(topic: string): number {
    const found = this.base().topTopics.find((t) => t.topic === topic);
    return found?.count ?? 0;
  }

  cardBorderClass(): string {
    switch (this.base().tower) {
      case 'AIR':
        return 'border-sky-400 bg-tile text-text-main';
      case 'EARTH':
        return 'border-lime-500 bg-tile text-text-main';
      case 'WATER':
        return 'border-blue-500 bg-tile text-text-main';
      case 'FIRE':
        return 'border-orange-500 bg-tile text-text-main';
    }
  }

  headerBannerClass(): string {
    switch (this.base().tower) {
      case 'AIR':
        return 'bg-gradient-to-r from-sky-900 via-sky-800 to-cyan-900 text-sky-100';
      case 'EARTH':
        return 'bg-gradient-to-r from-stone-800 via-lime-950 to-emerald-950 text-lime-100';
      case 'WATER':
        return 'bg-gradient-to-r from-blue-950 via-indigo-900 to-cyan-950 text-blue-100';
      case 'FIRE':
        return 'bg-gradient-to-r from-orange-950 via-amber-900 to-rose-950 text-orange-100';
    }
  }

  stemClass(): string {
    switch (this.base().tower) {
      case 'AIR':
        return 'bg-sky-400';
      case 'EARTH':
        return 'bg-lime-400';
      case 'WATER':
        return 'bg-blue-400';
      case 'FIRE':
        return 'bg-orange-400';
    }
  }
}
