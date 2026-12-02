import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { TowerDirectoryEntry } from '../../core/models/tower.models';

@Component({
  selector: 'app-tower-transaction-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tower-transaction-modal.component.html',
})
export class TowerTransactionModalComponent {
  readonly tower = input.required<TowerDirectoryEntry>();
  readonly isOpen = input<boolean>(false);
  readonly isSubmitting = input<boolean>(false);

  readonly closeModal = output<void>();
  readonly submitTransaction = output<{
    kind: string;
    currency: string;
    amount: number;
    fromAccountId?: string;
    toAccountId?: string;
    reason: string;
  }>();

  readonly txKind = signal<string>('TRANSFER');
  readonly txCurrency = signal<string>('AP');
  readonly txAmount = signal<number>(50);
  readonly txFrom = signal<string>('');
  readonly txTo = signal<string>('');
  readonly txReason = signal<string>('');

  constructor() {
    effect(
      () => {
        if (!this.isOpen()) return;
        const t = this.tower();
        this.txKind.set('TRANSFER');
        this.txCurrency.set(t.defaultCurrency.code);
        this.txAmount.set(50);
        this.txFrom.set('acc:emitter');
        this.txTo.set(t.economyAccountId);
        this.txReason.set('');
      },
      { allowSignalWrites: true },
    );
  }

  dismiss(): void {
    this.txReason.set('');
    this.closeModal.emit();
  }

  submit(): void {
    const amount = Math.floor(Number(this.txAmount()));
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.submitTransaction.emit({
      kind: this.txKind(),
      currency: this.txCurrency(),
      amount,
      fromAccountId: this.txFrom().trim() || undefined,
      toAccountId: this.txTo().trim() || undefined,
      reason: this.txReason().trim() || `Операция в башне ${this.tower().shortName}`,
    });
  }
}
