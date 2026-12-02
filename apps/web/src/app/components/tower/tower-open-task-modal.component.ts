import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { TowerDirectoryEntry } from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-open-task-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-open-task-modal.component.html',
})
export class TowerOpenTaskModalComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly isOpen = input<boolean>(false);
  readonly isSubmitting = input<boolean>(false);

  readonly closeModal = output<void>();
  readonly submitTask = output<{
    title: string;
    description: string;
    priority: string;
    rewardAmount: number;
    currency: string;
    tags: string[];
  }>();

  readonly taskTitle = signal<string>('');
  readonly taskDesc = signal<string>('');
  readonly taskPriority = signal<string>('MEDIUM');
  readonly taskReward = signal<number>(0);
  readonly taskCurrency = signal<string>('AP');
  readonly taskTags = signal<string>('open-for-all');

  constructor() {
    effect(
      () => {
        if (!this.isOpen()) return;
        const t = this.tower();
        this.taskTitle.set('');
        this.taskDesc.set('');
        this.taskPriority.set('MEDIUM');
        this.taskReward.set(0);
        this.taskCurrency.set(t.defaultCurrency.code);
        this.taskTags.set(`open-for-all, ${t.slug}`);
      },
      { allowSignalWrites: true },
    );
  }

  dismiss(): void {
    this.taskTitle.set('');
    this.taskDesc.set('');
    this.closeModal.emit();
  }

  submit(): void {
    const title = this.taskTitle().trim();
    if (!title) return;
    const tags = this.taskTags()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    this.submitTask.emit({
      title,
      description: this.taskDesc().trim(),
      priority: this.taskPriority(),
      rewardAmount: Math.max(0, Number(this.taskReward()) || 0),
      currency: this.taskCurrency(),
      tags,
    });
  }
}
