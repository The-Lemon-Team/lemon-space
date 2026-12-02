import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { MarketLotKind, TOWER_DIRECTORY, TowerElement } from '../../core/models/tower.models';

@Component({
  selector: 'app-market-lot-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './market-lot-modal.component.html',
})
export class MarketLotModalComponent {
  readonly towers = TOWER_DIRECTORY;

  readonly isOpen = input<boolean>(false);
  readonly isSubmitting = input<boolean>(false);
  readonly defaultTower = input<TowerElement>('GENESIS');

  readonly closeModal = output<void>();
  readonly submitLot = output<{
    towerElement: TowerElement;
    title: string;
    description: string;
    kind: MarketLotKind;
    priceAmount: number;
    currency: string;
  }>();

  readonly towerElement = signal<TowerElement>('GENESIS');
  readonly lotTitle = signal<string>('');
  readonly lotDesc = signal<string>('');
  readonly lotKind = signal<MarketLotKind>('ORDER');
  readonly priceAmount = signal<number>(100);
  readonly currency = signal<string>('AP');

  constructor() {
    effect(
      () => {
        if (!this.isOpen()) return;
        this.resetFields();
      },
      { allowSignalWrites: true },
    );
  }

  onTowerChange(nextTower: TowerElement): void {
    this.towerElement.set(nextTower);
    const entry = this.towers.find((t) => t.element === nextTower);
    if (entry) {
      this.currency.set(entry.defaultCurrency.code);
    }
  }

  dismiss(): void {
    this.resetFields();
    this.closeModal.emit();
  }

  submit(): void {
    const title = this.lotTitle().trim();
    if (!title) return;
    this.submitLot.emit({
      towerElement: this.towerElement(),
      title,
      description: this.lotDesc().trim(),
      kind: this.lotKind(),
      priceAmount: Math.max(1, Number(this.priceAmount()) || 50),
      currency: this.currency(),
    });
  }

  private resetFields(): void {
    const def = this.defaultTower();
    const entry = this.towers.find((t) => t.element === def) ?? this.towers[0];
    this.towerElement.set(entry.element);
    this.currency.set(entry.defaultCurrency.code);
    this.lotTitle.set('');
    this.lotDesc.set('');
    this.lotKind.set('ORDER');
    this.priceAmount.set(100);
  }
}
