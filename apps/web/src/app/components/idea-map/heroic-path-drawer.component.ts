import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { STAGE_META, StationNode } from '../../core/models/idea-map.models';
import {
  GrantAchievementPayload,
  HeroAchievementsResponseView,
  HeroicPathResponseView,
  SpaceAchievementRarity,
  SpaceHeroPresenceSummaryView,
  UpsertHeroZonePayload,
} from '../../core/models/heroic-path.models';

@Component({
  selector: 'app-heroic-path-drawer',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './heroic-path-drawer.component.html',
})
export class HeroicPathDrawerComponent {
  readonly actorId = input.required<string>();
  readonly heroSummary = input<SpaceHeroPresenceSummaryView | null>(null);
  readonly heroPath = input<HeroicPathResponseView | null>(null);
  readonly heroAchievements = input<HeroAchievementsResponseView | null>(null);
  readonly stations = input<StationNode[]>([]);
  readonly loading = input<boolean>(false);
  readonly busy = input<boolean>(false);

  readonly closed = output<void>();
  readonly switchToHeroicMap = output<void>();
  readonly selectWaypoint = output<string>();
  readonly assignZone = output<UpsertHeroZonePayload>();
  readonly removeZone = output<string>();
  readonly grantAchievement = output<GrantAchievementPayload>();

  readonly activeTab = signal<'zones' | 'path' | 'achievements'>('zones');

  // Assign zone form
  readonly selectedStationId = signal<string>('');
  readonly zoneRole = signal<string>('');
  readonly zoneSummary = signal<string>('');

  // Quick achievement grant form
  readonly achTitle = signal<string>('');
  readonly achIcon = signal<string>('🏆');
  readonly achRarity = signal<SpaceAchievementRarity>('EPIC');
  readonly achPoints = signal<number>(150);
  readonly achReason = signal<string>('');

  readonly displayName = computed(() => {
    const summary = this.heroSummary();
    if (summary?.displayName?.trim()) return summary.displayName.trim();
    return this.actorId();
  });

  readonly activeZones = computed(() => this.heroPath()?.activeZones ?? this.heroSummary()?.activeZones ?? []);
  readonly points = computed(() => this.heroPath()?.points ?? []);
  readonly grants = computed(() => this.heroAchievements()?.grants ?? this.heroPath()?.achievements ?? []);

  readonly progression = computed(
    () =>
      this.heroPath()?.progression ??
      this.heroSummary()?.progression ?? {
        level: 1,
        totalXp: 0,
        currentLevelXp: 0,
        nextLevelXp: 100,
        progressPct: 0,
      },
  );

  stageInfo(stage: keyof typeof STAGE_META) {
    return STAGE_META[stage] ?? STAGE_META.idea;
  }

  rarityBadgeClass(rarity: SpaceAchievementRarity): string {
    switch (rarity) {
      case 'LEGENDARY':
        return 'bg-amber-400/20 text-amber-200 border-amber-400/50';
      case 'EPIC':
        return 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/50';
      case 'RARE':
        return 'bg-sky-500/20 text-sky-200 border-sky-400/50';
      default:
        return 'bg-slate-800 text-slate-300 border-slate-700';
    }
  }

  zoneProgressPct(workPoints: number, targetPoints: number | null): number {
    if (!targetPoints || targetPoints <= 0) return workPoints > 0 ? 100 : 14;
    return Math.min(100, Math.round((workPoints / targetPoints) * 100));
  }

  submitAssignZone(): void {
    const stationId = this.selectedStationId() || this.stations()[0]?.id;
    if (!stationId) return;
    const station = this.stations().find((s) => s.id === stationId);
    this.assignZone.emit({
      zoneId: stationId,
      zoneKind: station?.kind === 'project' ? 'PROJECT' : 'TOWER',
      title: station?.title ?? stationId,
      emoji: station?.emoji ?? '🛰️',
      towerElement: station?.towerElement ?? null,
      role: this.zoneRole().trim() || null,
      currentWorkSummary: this.zoneSummary().trim() || null,
      x: station?.x,
      y: station?.y,
    });
    this.zoneRole.set('');
    this.zoneSummary.set('');
  }

  submitGrantAchievement(): void {
    const title = this.achTitle().trim();
    if (!title) return;
    const primaryZone = this.activeZones()[0] ?? null;
    this.grantAchievement.emit({
      title,
      icon: this.achIcon().trim() || '🏆',
      rarity: this.achRarity(),
      points: Number(this.achPoints()) || 100,
      recipientActorIds: [this.actorId()],
      recipientNames: { [this.actorId()]: this.displayName() },
      reason: this.achReason().trim() || 'Награждён на карте Lemon Space',
      sourceProject: 'lemon-space',
      towerElement: primaryZone?.towerElement ?? null,
      zoneId: primaryZone?.zoneId ?? null,
    });
    this.achTitle.set('');
    this.achReason.set('');
  }
}
