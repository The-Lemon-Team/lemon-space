import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-character-presence-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './character-presence-modal.component.html',
})
export class CharacterPresenceModalComponent {
  readonly store = inject(SpaceStoreService);
  readonly targetBaseId = signal<string>('');

  close(): void {
    this.store.closeCharacterPresence();
  }

  async moveToBase(characterId: string): Promise<void> {
    const baseId = this.targetBaseId() || this.store.mapBases()[0]?.id;
    if (!baseId) return;
    await this.store.moveCharacter(characterId, { baseId });
  }

  async moveToOrbit(characterId: string): Promise<void> {
    await this.store.moveCharacter(characterId, { x: 0, y: 0, note: 'Вышел на свободную орбиту' });
  }

  async togglePathOnMap(characterId: string): Promise<void> {
    await this.store.togglePathOverlay(characterId);
    this.close();
  }

  async quickAward(characterId: string): Promise<void> {
    await this.store.emitAchievement({
      code: 'cyber-newyear-2026',
      characterId,
      reason: 'Награждён прямо с карты Lemon Space',
    });
  }

  formatTime(ts: number): string {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
