import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { SpaceTheme } from '../../core/models/idea-map.models';
import { AchievementRarity } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-ecosystem-modal',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ecosystem-modal.component.html',
})
export class EcosystemModalComponent {
  readonly store = inject(SpaceStoreService);

  // Epoch creator state
  readonly newEpochTitle = signal('');
  readonly newEpochEmoji = signal('⚡');
  readonly newEpochDesc = signal('');
  readonly newEpochThemes = signal<SpaceTheme[]>(['cyberpunk']);

  // Achievement emitter state
  readonly achCharId = signal<string>('');
  readonly achCode = signal<string>('cyber-newyear-2026');
  readonly achCustomTitle = signal('');
  readonly achCustomIcon = signal('🏅');
  readonly achCustomPoints = signal(50);
  readonly achCustomRarity = signal<AchievementRarity>('RARE');
  readonly achReason = signal('За вклад в развитие проекта');

  // Chronicle gateway filter & test publisher
  readonly chronicleFilterProject = signal<string>('ALL');
  readonly extProject = signal('lemon-heroes');
  readonly extTitle = signal('');
  readonly extSummary = signal('');

  readonly availableThemes: Array<{ id: SpaceTheme; label: string }> = [
    { id: 'cyberpunk', label: '🦾 Киберпанк' },
    { id: 'newyear', label: '🎄 Новый Год 2026' },
    { id: 'cosmos', label: '🌌 Космос' },
    { id: 'jungle', label: '🌴 Джунгли' },
  ];

  readonly filteredChronicle = computed(() => {
    const proj = this.chronicleFilterProject();
    return this.store.chronicle().filter((c) => proj === 'ALL' || c.sourceProject === proj);
  });

  readonly chronicleProjects = computed(() => {
    const set = new Set(this.store.chronicle().map((c) => c.sourceProject));
    return ['ALL', ...Array.from(set)];
  });

  close(): void {
    this.store.isEcosystemModalOpen.set(false);
  }

  toggleThemeSelection(id: SpaceTheme): void {
    const current = this.newEpochThemes();
    if (current.includes(id)) {
      if (current.length > 1) this.newEpochThemes.set(current.filter((t) => t !== id));
    } else {
      this.newEpochThemes.set([...current, id]);
    }
  }

  async submitEpoch(): Promise<void> {
    const title = this.newEpochTitle().trim();
    if (!title) return;
    await this.store.createEpoch({
      title,
      emoji: this.newEpochEmoji().trim() || '🌌',
      description: this.newEpochDesc().trim(),
      themes: this.newEpochThemes(),
    });
    this.newEpochTitle.set('');
    this.newEpochDesc.set('');
  }

  async submitAchievement(): Promise<void> {
    const charId = this.achCharId() || this.store.activeCharacter()?.id || this.store.allCharacters()[0]?.id || null;
    const custom = this.achCustomTitle().trim();
    if (custom) {
      await this.store.emitAchievement({
        title: custom,
        icon: this.achCustomIcon().trim() || '🏅',
        points: Number(this.achCustomPoints()) || 25,
        rarity: this.achCustomRarity(),
        characterId: charId,
        reason: this.achReason().trim() || 'Выдано вручную',
      });
      this.achCustomTitle.set('');
    } else {
      await this.store.emitAchievement({
        code: this.achCode(),
        characterId: charId,
        reason: this.achReason().trim() || 'Выдано через Эмитент',
      });
    }
  }

  async submitExternalEvent(): Promise<void> {
    const title = this.extTitle().trim();
    if (!title) return;
    await this.store.publishChronicleEvent({
      sourceProject: this.extProject().trim() || 'external-app',
      title,
      summary: this.extSummary().trim() || title,
      characterId: this.store.activeCharacter()?.id ?? null,
    });
    this.extTitle.set('');
    this.extSummary.set('');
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
