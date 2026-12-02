import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SignalItem } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

export type PipeKindFilter = 'ALL' | 'MESSAGE' | 'ANOMALY' | 'EVENT';

@Component({
  selector: 'app-space-pipe',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './space-pipe.component.html',
})
export class SpacePipeComponent {
  readonly store = inject(SpaceStoreService);

  readonly kindFilter = signal<PipeKindFilter>('ALL');
  readonly draftText = signal<string>('');
  readonly quickTags = ['c++', 'воздух', 'стройка', 'потоки', 'gateway', 'ai'];

  /**
   * В трубе сообщения рождаются внизу («СЕЙЧАС») и уходят вверх в прошлое:
   * сверху — более ранние по времени, внизу у сопла ввода — самые свежие.
   */
  readonly orderedSignals = computed<SignalItem[]>(() => {
    const kind = this.kindFilter();
    const topic = this.store.pipeTopicFilter();
    const filtered = this.store.signals().filter((s) => {
      if (kind !== 'ALL' && s.kind !== kind) return false;
      if (topic && !s.topics.includes(topic)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => a.seq - b.seq);
  });

  setKindFilter(k: PipeKindFilter): void {
    this.kindFilter.set(k);
  }

  appendTag(tag: string): void {
    const cur = this.draftText().trim();
    const token = `#${tag}`;
    if (cur.toLowerCase().includes(token.toLowerCase())) return;
    this.draftText.set(cur ? `${cur} ${token}` : `${token} `);
  }

  async sendMessage(): Promise<void> {
    const text = this.draftText().trim();
    if (!text) return;
    this.draftText.set('');
    await this.store.postMessage(text, null);
  }

  formatTime(ts: number): string {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }

  actorLabel(item: SignalItem): string {
    if (item.kind === 'ANOMALY') return '⚡ Радар Аномалий';
    if (item.kind === 'EVENT') return '🛰️ Импульс Базы';
    const prof = this.store.profile();
    const chId = item.actor?.characterId;
    if (prof && chId) {
      const ch = prof.characters.find((c) => c.id === chId);
      if (ch) return `${ch.emoji} ${ch.name}`;
    }
    return '👑 Путник';
  }

  bubbleClass(item: SignalItem): string {
    switch (item.kind) {
      case 'ANOMALY':
        return 'bg-danger/10 border-danger/50 text-text-main';
      case 'EVENT':
        return 'bg-tile border-info/50 text-text-main';
      case 'MESSAGE':
        return 'bg-primary-container border-primary-border text-text-main';
    }
  }
}
