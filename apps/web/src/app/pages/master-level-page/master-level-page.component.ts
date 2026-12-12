import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { SpaceTheme } from '../../core/models/idea-map.models';
import { EpochStatus, EpochView } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-master-level-page',
  standalone: true,
  imports: [FormsModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './master-level-page.component.html',
})
export class MasterLevelPageComponent {
  readonly store = inject(SpaceStoreService);
  private readonly router = inject(Router);

  readonly statusFilter = signal<'ALL' | EpochStatus>('ALL');
  readonly editingEpochId = signal<string | null>(null);

  // Create form state
  readonly newTitle = signal('');
  readonly newEmoji = signal('🚀');
  readonly newHashtag = signal('');
  readonly newDesc = signal('');
  readonly newAnnouncement = signal('');
  readonly newPriority = signal(15);
  readonly newStartsDate = signal('');
  readonly newEndsDate = signal('');
  readonly newThemes = signal<SpaceTheme[]>(['cyberpunk', 'newyear']);

  // Edit form state
  readonly editTitle = signal('');
  readonly editEmoji = signal('');
  readonly editHashtag = signal('');
  readonly editDesc = signal('');
  readonly editAnnouncement = signal('');
  readonly editPriority = signal(10);
  readonly editThemes = signal<SpaceTheme[]>(['cosmos']);

  readonly availableThemes: Array<{ id: SpaceTheme; label: string; emoji: string }> = [
    { id: 'cyberpunk', label: 'Киберпанк', emoji: '🦾' },
    { id: 'newyear', label: 'Новый Год', emoji: '🎄' },
    { id: 'cosmos', label: 'Космос', emoji: '🌌' },
    { id: 'jungle', label: 'Джунгли', emoji: '🌴' },
  ];

  readonly filteredEpochs = computed(() => {
    const filter = this.statusFilter();
    return this.store.epochs().filter((e) => filter === 'ALL' || e.status === filter);
  });

  openEpochPage(epoch: EpochView): void {
    void this.router.navigate(['/epochs', epoch.id]);
  }

  toggleNewTheme(id: SpaceTheme): void {
    const cur = this.newThemes();
    if (cur.includes(id)) {
      if (cur.length > 1) this.newThemes.set(cur.filter((t) => t !== id));
    } else {
      this.newThemes.set([...cur, id]);
    }
  }

  toggleEditTheme(id: SpaceTheme): void {
    const cur = this.editThemes();
    if (cur.includes(id)) {
      if (cur.length > 1) this.editThemes.set(cur.filter((t) => t !== id));
    } else {
      this.editThemes.set([...cur, id]);
    }
  }

  startEditing(ep: EpochView, event: Event): void {
    event.stopPropagation();
    if (this.editingEpochId() === ep.id) {
      this.editingEpochId.set(null);
      return;
    }
    this.editingEpochId.set(ep.id);
    this.editTitle.set(ep.title);
    this.editEmoji.set(ep.emoji);
    this.editHashtag.set(ep.hashtag || ep.slug);
    this.editDesc.set(ep.description);
    this.editAnnouncement.set(ep.announcement);
    this.editPriority.set(ep.priority);
    this.editThemes.set([...ep.themes]);
  }

  async saveEdit(epochId: string, event: Event): Promise<void> {
    event.stopPropagation();
    await this.store.updateEpoch(epochId, {
      title: this.editTitle().trim(),
      emoji: this.editEmoji().trim() || '🌌',
      hashtag: this.editHashtag().trim(),
      description: this.editDesc().trim(),
      announcement: this.editAnnouncement().trim(),
      priority: Number(this.editPriority()) || 10,
      themes: this.editThemes(),
    });
    this.editingEpochId.set(null);
  }

  async toggleEpochStatus(ep: EpochView, event: Event): Promise<void> {
    event.stopPropagation();
    if (ep.status === 'ACTIVE') {
      await this.store.endEpoch(ep.id);
    } else {
      await this.store.activateEpoch(ep.id);
    }
  }

  async createEpoch(openAfter = false): Promise<void> {
    const title = this.newTitle().trim();
    if (!title) return;

    const startsAt = this.newStartsDate() ? new Date(this.newStartsDate()).getTime() : undefined;
    const endsAt = this.newEndsDate() ? new Date(this.newEndsDate()).getTime() : null;

    const created = await this.store.createEpoch({
      title,
      emoji: this.newEmoji().trim() || '🌌',
      hashtag: this.newHashtag().trim() || undefined,
      description: this.newDesc().trim(),
      announcement: this.newAnnouncement().trim() || undefined,
      priority: Number(this.newPriority()) || 15,
      startsAt: Number.isFinite(startsAt) ? startsAt : undefined,
      endsAt: endsAt && Number.isFinite(endsAt) ? endsAt : null,
      themes: this.newThemes(),
    });

    this.newTitle.set('');
    this.newHashtag.set('');
    this.newDesc.set('');
    this.newAnnouncement.set('');

    if (openAfter && created) {
      void this.router.navigate(['/epochs', created.id]);
    }
  }

  applyPreset(preset: 'synth-spring' | 'cyber-summer' | 'frost-2027'): void {
    if (preset === 'synth-spring') {
      this.newEmoji.set('🌸');
      this.newTitle.set('Неоновая Весна');
      this.newHashtag.set('neon-spring');
      this.newDesc.set('Период обновления проектов в эстетике синтвейва и джунглей.');
      this.newThemes.set(['cyberpunk', 'jungle']);
    } else if (preset === 'cyber-summer') {
      this.newEmoji.set('⚡');
      this.newTitle.set('Орбитальный Хакатон');
      this.newHashtag.set('hackathon');
      this.newDesc.set('Интенсив по выпуску новых станций и инструментов экосистемы.');
      this.newThemes.set(['cosmos', 'cyberpunk']);
    } else {
      this.newEmoji.set('❄️');
      this.newTitle.set('Зимний Фестиваль 2027');
      this.newHashtag.set('winter-2027');
      this.newDesc.set('Снежный марафон достижений и историй.');
      this.newThemes.set(['newyear', 'cosmos']);
    }
  }

  formatDate(ts: number | null): string {
    if (!ts) return 'бессрочно';
    return new Date(ts).toLocaleDateString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  statusLabel(status: EpochStatus): string {
    switch (status) {
      case 'ACTIVE':
        return 'Активна';
      case 'SCHEDULED':
        return 'Запланирована';
      case 'ENDED':
        return 'Завершена';
    }
  }

  themeLabel(id: SpaceTheme): string {
    const found = this.availableThemes.find((t) => t.id === id);
    return found ? `${found.emoji} ${found.label}` : id;
  }
}
