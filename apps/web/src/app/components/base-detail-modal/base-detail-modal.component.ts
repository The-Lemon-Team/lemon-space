import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { AssignmentItem, TaskItem, TaskKind } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

export type BaseModalTab = 'TASKS' | 'PROJECTS' | 'ANALYTICS';

@Component({
  selector: 'app-base-detail-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './base-detail-modal.component.html',
})
export class BaseDetailModalComponent {
  readonly store = inject(SpaceStoreService);

  readonly activeTab = signal<BaseModalTab>('TASKS');
  readonly stayAfterQuest = signal<boolean>(false);

  readonly newTaskTitle = signal<string>('');
  readonly newTaskDesc = signal<string>('');
  readonly newTaskKind = signal<TaskKind>('ORDER');
  readonly newTaskSlots = signal<number>(2);
  readonly newTaskReward = signal<number>(50);
  readonly newTaskTags = signal<string>('воздух, заказ');

  close(): void {
    this.activeTab.set('TASKS');
    this.stayAfterQuest.set(false);
    this.newTaskTitle.set('');
    this.newTaskDesc.set('');
    this.newTaskKind.set('ORDER');
    this.newTaskSlots.set(2);
    this.newTaskReward.set(50);
    this.newTaskTags.set('воздух, заказ');
    this.store.closeBaseDetail();
  }

  myAssignmentFor(task: TaskItem): AssignmentItem | null {
    const prof = this.store.profile();
    if (!prof) return null;
    return prof.activeAssignments.find((a) => a.taskId === task.id) ?? null;
  }

  async createNewTask(baseId: string): Promise<void> {
    const title = this.newTaskTitle().trim();
    if (!title) return;
    const tags = this.newTaskTags()
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    await this.store.publishTask(baseId, {
      title,
      description: this.newTaskDesc().trim(),
      kind: this.newTaskKind(),
      slots: this.newTaskSlots(),
      reward: Number(this.newTaskReward()) || 25,
      tags,
    });
    this.newTaskTitle.set('');
    this.newTaskDesc.set('');
  }
}
