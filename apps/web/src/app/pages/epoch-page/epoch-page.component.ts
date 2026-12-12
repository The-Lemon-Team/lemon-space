import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IdeaMapBackdropComponent } from '../../components/idea-map/idea-map-backdrop.component';
import { SpaceTheme } from '../../core/models/idea-map.models';
import { EpochDetailView, EpochStatus } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-epoch-page',
  standalone: true,
  imports: [FormsModule, RouterLink, IdeaMapBackdropComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './epoch-page.component.html',
})
export class EpochPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly store = inject(SpaceStoreService);

  readonly view = signal<EpochDetailView | null>(null);
  readonly isLoading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  readonly feedFilter = signal<'ALL' | 'HASHTAG' | 'ACHIEVEMENT'>('ALL');

  // Add contribution form ("конкретно для эпохи или в целом")
  readonly postTitle = signal('');
  readonly postSummary = signal('');
  readonly postCharId = signal<string>('');
  readonly postScope = signal<'EPOCH' | 'GLOBAL'>('EPOCH');
  readonly postAward = signal<boolean>(false);

  // Add participant form
  readonly partCharId = signal<string>('');
  readonly partCustomName = signal('');
  readonly partRole = signal('Участник эпохи');
  readonly partNote = signal('');

  readonly primaryTheme = computed<SpaceTheme>(() => {
    return this.view()?.epoch.themes[0] ?? 'cosmos';
  });

  readonly overlayThemes = computed<SpaceTheme[]>(() => {
    return this.view()?.epoch.themes.slice(1) ?? [];
  });

  readonly filteredFeed = computed(() => {
    const items = this.view()?.feed ?? [];
    const f = this.feedFilter();
    if (f === 'HASHTAG') return items.filter((i) => i.attachedByHashtag);
    if (f === 'ACHIEVEMENT') return items.filter((i) => i.category === 'ACHIEVEMENT');
    return items;
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('epochId');
      if (id) void this.load(id);
    });
  }

  async load(idOrSlug: string): Promise<void> {
    this.isLoading.set(true);
    this.error.set(null);
    try {
      const data = await this.store.loadEpochView(idOrSlug);
      this.view.set(data);
    } catch (err: any) {
      this.error.set(err?.error?.message ?? 'Не удалось загрузить страницу эпохи');
    } finally {
      this.isLoading.set(false);
    }
  }

  async submitFeedEntry(): Promise<void> {
    const ep = this.view()?.epoch;
    const title = this.postTitle().trim();
    if (!ep || !title) return;

    const charId = this.postCharId() || this.store.activeCharacter()?.id || null;
    const updated = await this.store.addEpochFeedEntry(ep.id, {
      title,
      summary: this.postSummary().trim() || title,
      characterId: charId,
      scope: this.postScope(),
      awardAchievement: this.postAward(),
    });
    if (updated) this.view.set(updated);
    this.postTitle.set('');
    this.postSummary.set('');
    this.postAward.set(false);
  }

  async submitParticipant(): Promise<void> {
    const ep = this.view()?.epoch;
    if (!ep) return;
    const customName = this.partCustomName().trim();
    const charId = customName ? null : this.partCharId() || this.store.allCharacters()[0]?.id || null;
    if (!charId && !customName) return;

    const updated = await this.store.addEpochParticipant(ep.id, {
      characterId: charId,
      name: customName || undefined,
      role: this.partRole().trim() || null,
      note: this.partNote().trim() || undefined,
    });
    if (updated) this.view.set(updated);
    this.partCustomName.set('');
    this.partNote.set('');
  }

  async toggleEpochActive(): Promise<void> {
    const ep = this.view()?.epoch;
    if (!ep) return;
    if (ep.status === 'ACTIVE') {
      await this.store.endEpoch(ep.id);
    } else {
      await this.store.activateEpoch(ep.id);
    }
    await this.load(ep.id);
  }

  async toggleEpochTheme(themeId: SpaceTheme): Promise<void> {
    const ep = this.view()?.epoch;
    if (!ep) return;
    const cur = ep.themes;
    let next: SpaceTheme[];
    if (cur.includes(themeId)) {
      if (cur.length <= 1) return;
      next = cur.filter((t) => t !== themeId);
    } else {
      next = [...cur, themeId];
    }
    await this.store.updateEpoch(ep.id, { themes: next });
    await this.load(ep.id);
  }

  openParticipantProfile(characterId: string | null): void {
    if (characterId) {
      void this.store.inspectCharacter(characterId);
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

  formatTime(ts: number): string {
    return new Date(ts).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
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
}
