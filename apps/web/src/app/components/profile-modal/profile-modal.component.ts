import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { TowerClass } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-profile-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-modal.component.html',
})
export class ProfileModalComponent {
  readonly store = inject(SpaceStoreService);

  readonly newCharName = signal<string>('');
  readonly newCharEmoji = signal<string>('🦊');
  readonly newCharColor = signal<string>('#38bdf8');

  readonly newBaseTower = signal<TowerClass>('AIR');
  readonly newBaseName = signal<string>('');
  readonly newBaseDesc = signal<string>('');
  readonly newBaseInterests = signal<string>('c++, воздух, статьи');

  closeProfile(): void {
    this.newCharName.set('');
    this.newCharEmoji.set('🦊');
    this.newCharColor.set('#38bdf8');
    this.store.isProfileModalOpen.set(false);
  }

  closeNewBase(): void {
    this.newBaseTower.set('AIR');
    this.newBaseName.set('');
    this.newBaseDesc.set('');
    this.newBaseInterests.set('c++, воздух, статьи');
    this.store.isNewBaseModalOpen.set(false);
  }

  async addCharacter(): Promise<void> {
    const name = this.newCharName().trim();
    if (!name) return;
    await this.store.createCharacter(name, this.newCharEmoji(), this.newCharColor());
    this.newCharName.set('');
  }

  async createBase(): Promise<void> {
    const name = this.newBaseName().trim();
    if (!name) return;
    const interests = this.newBaseInterests()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await this.store.foundBase({
      tower: this.newBaseTower(),
      name,
      description: this.newBaseDesc().trim(),
      interests,
    });
    this.newBaseName.set('');
    this.newBaseDesc.set('');
  }

  formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
}
