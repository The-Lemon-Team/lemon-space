import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { TowerBoardColumn, TowerBoardTask } from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-task-detail-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-task-detail-modal.component.html',
})
export class TowerTaskDetailModalComponent {
  readonly task = input<TowerBoardTask | null>(null);
  readonly boardColumns = input<TowerBoardColumn[]>([]);
  readonly activeHeroName = input<string>('Участник');

  readonly closeModal = output<void>();
  readonly moveTaskStatus = output<{ taskId: string; status: string }>();
  readonly toggleTodo = output<{ taskId: string; todoId: string }>();
  readonly addComment = output<{ taskId: string; body: string }>();

  readonly commentDraft = signal<string>('');

  dismiss(): void {
    this.commentDraft.set('');
    this.closeModal.emit();
  }

  submitComment(taskId: string): void {
    const body = this.commentDraft().trim();
    if (!body) return;
    this.addComment.emit({ taskId, body });
    this.commentDraft.set('');
  }
}
