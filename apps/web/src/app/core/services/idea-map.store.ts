import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { buildFallbackDetails, OFFLINE_IDEA_MAP_SNAPSHOT } from '../data/idea-map.fallback';
import {
  HallOfFameRecord,
  HeroicWaypoint,
  IdeaBoardNote,
  IdeaMapMode,
  IdeaMapSnapshotResponse,
  IdeaTargetDetailsResponse,
  SpaceCenterState,
  SpaceTheme,
  StationNode,
  StationResident,
  TowerAffiliation,
  WaypointApproval,
  WaypointStage,
  normalizeTaskView,
} from '../models/idea-map.models';
import { TaskTrackerAccountView, TaskView } from '@lemon/tasks-sdk';
import {
  AchievementGrantView,
  GrantAchievementPayload,
  HeroAchievementsResponseView,
  HeroZonePresenceView,
  HeroicPathResponseView,
  SpaceHeroPresenceSummaryView,
  SpacePresenceMapResponseView,
  UpsertHeroZonePayload,
} from '../models/heroic-path.models';

@Injectable({ providedIn: 'root' })
export class IdeaMapStore {
  private readonly http = inject(HttpClient);
  private readonly spaceApiBase = environment.apiBaseUrl;
  private readonly apiBase = `${environment.apiBaseUrl}/idea-map`;

  readonly mapMode = signal<IdeaMapMode>('stations');
  readonly stations = signal<StationNode[]>([]);
  readonly waypoints = signal<HeroicWaypoint[]>([]);
  readonly hallOfFame = signal<HallOfFameRecord[]>([]);
  readonly spaceCenter = signal<SpaceCenterState>(OFFLINE_IDEA_MAP_SNAPSHOT.world.spaceCenter);
  readonly allTasks = signal<TaskView[]>([]);
  readonly taskAccounts = signal<TaskTrackerAccountView[]>([]);
  readonly isOffline = signal<boolean>(false);
  readonly isLoading = signal<boolean>(false);

  // Heroic Path & Multi-Zone Presence state (GEN-36 / GEN-39)
  readonly presenceMap = signal<SpacePresenceMapResponseView | null>(null);
  readonly presenceHeroes = computed<SpaceHeroPresenceSummaryView[]>(() => this.presenceMap()?.heroes ?? []);
  readonly selectedHeroActorId = signal<string | null>(null);
  readonly selectedHeroPath = signal<HeroicPathResponseView | null>(null);
  readonly selectedHeroAchievements = signal<HeroAchievementsResponseView | null>(null);
  readonly isHeroPathLoading = signal<boolean>(false);
  readonly isHeroActionBusy = signal<boolean>(false);

  readonly selectedHeroSummary = computed<SpaceHeroPresenceSummaryView | null>(() => {
    const id = this.selectedHeroActorId();
    if (!id) return null;
    return this.presenceHeroes().find((h) => h.actorId.toLowerCase() === id.toLowerCase()) ?? null;
  });

  readonly selectedKind = signal<'station' | 'waypoint' | null>(null);
  readonly selectedId = signal<string | null>(null);
  readonly targetDetails = signal<IdeaTargetDetailsResponse | null>(null);
  readonly isDetailsLoading = signal<boolean>(false);

  readonly showHallOfFameModal = signal<boolean>(false);
  readonly createWaypointBranch = signal<{ parentId: string | null; originStationId: string | null } | null>(null);

  readonly stageFilter = signal<WaypointStage | 'ALL'>('ALL');
  readonly heroFilter = signal<string | 'ALL'>('ALL');

  readonly panX = signal<number>(0);
  readonly panY = signal<number>(10);
  readonly zoom = signal<number>(1);

  readonly selectedStation = computed(() =>
    this.selectedKind() === 'station' ? (this.stations().find((s) => s.id === this.selectedId()) ?? null) : null,
  );

  readonly selectedWaypoint = computed(() =>
    this.selectedKind() === 'waypoint' ? (this.waypoints().find((w) => w.id === this.selectedId()) ?? null) : null,
  );

  readonly detailTasks = computed<TaskView[]>(() => {
    const details = this.targetDetails();
    if (!details) return [];
    return (details.tasks ?? []).map(normalizeTaskView);
  });

  async loadSnapshot(): Promise<void> {
    this.isLoading.set(true);
    try {
      const snap = await firstValueFrom(this.http.get<IdeaMapSnapshotResponse>(this.apiBase));
      this.applySnapshot(snap);
      this.isOffline.set(false);
    } catch {
      this.applySnapshot(OFFLINE_IDEA_MAP_SNAPSHOT);
      this.isOffline.set(true);
    } finally {
      this.isLoading.set(false);
    }
    void this.loadPresenceMap();
  }

  readonly includeTestSessions = signal<boolean>(
    typeof localStorage !== 'undefined' && localStorage.getItem('lemon_space_include_test_sessions_v1') === 'true',
  );

  toggleIncludeTestSessions(): void {
    const next = !this.includeTestSessions();
    this.includeTestSessions.set(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('lemon_space_include_test_sessions_v1', String(next));
      }
    } catch {
      // ignore storage error
    }
    void this.loadPresenceMap();
    const selected = this.selectedHeroActorId();
    if (selected) {
      void this.selectHero(selected);
    }
  }

  async loadPresenceMap(query?: { zoneId?: string; towerElement?: string; epochId?: string }): Promise<void> {
    try {
      const qs = new URLSearchParams();
      if (query?.zoneId) qs.set('zoneId', query.zoneId);
      if (query?.towerElement) qs.set('towerElement', query.towerElement);
      if (query?.epochId) qs.set('epochId', query.epochId);
      if (this.includeTestSessions()) qs.set('includeTest', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const map = await firstValueFrom(
        this.http.get<SpacePresenceMapResponseView>(`${this.spaceApiBase}/heroes/presence${suffix}`),
      );
      this.presenceMap.set(map);
    } catch {
      // Keep last known presence map if offline
    }
  }

  async selectHero(actorId: string | null): Promise<void> {
    if (!actorId) {
      this.selectedHeroActorId.set(null);
      this.selectedHeroPath.set(null);
      this.selectedHeroAchievements.set(null);
      return;
    }
    const clean = actorId.trim();
    this.closeInspector();
    this.selectedHeroActorId.set(clean);
    this.isHeroPathLoading.set(true);
    try {
      const testQs = this.includeTestSessions() ? '?includeTest=true' : '';
      const [path, achievements] = await Promise.all([
        firstValueFrom(
          this.http.get<HeroicPathResponseView>(
            `${this.spaceApiBase}/heroes/${encodeURIComponent(clean)}/path${testQs}`,
          ),
        ),
        firstValueFrom(
          this.http.get<HeroAchievementsResponseView>(
            `${this.spaceApiBase}/heroes/${encodeURIComponent(clean)}/achievements${testQs}`,
          ),
        ),
      ]);
      if (this.selectedHeroActorId() === clean) {
        this.selectedHeroPath.set(path);
        this.selectedHeroAchievements.set(achievements);
      }
    } catch {
      // ignore offline
    } finally {
      if (this.selectedHeroActorId() === clean) {
        this.isHeroPathLoading.set(false);
      }
    }
  }

  async upsertHeroZone(actorId: string, payload: UpsertHeroZonePayload): Promise<void> {
    this.isHeroActionBusy.set(true);
    try {
      await firstValueFrom(
        this.http.post<HeroZonePresenceView[]>(
          `${this.spaceApiBase}/heroes/${encodeURIComponent(actorId)}/zones`,
          payload,
        ),
      );
      await Promise.all([this.loadPresenceMap(), this.selectHero(actorId)]);
    } finally {
      this.isHeroActionBusy.set(false);
    }
  }

  async leaveHeroZone(actorId: string, zoneId: string): Promise<void> {
    this.isHeroActionBusy.set(true);
    try {
      await firstValueFrom(
        this.http.delete<HeroZonePresenceView[]>(
          `${this.spaceApiBase}/heroes/${encodeURIComponent(actorId)}/zones/${encodeURIComponent(zoneId)}`,
        ),
      );
      await Promise.all([this.loadPresenceMap(), this.selectHero(actorId)]);
    } finally {
      this.isHeroActionBusy.set(false);
    }
  }

  async grantHeroAchievement(payload: GrantAchievementPayload): Promise<AchievementGrantView | null> {
    this.isHeroActionBusy.set(true);
    try {
      const grant = await firstValueFrom(
        this.http.post<AchievementGrantView>(`${this.spaceApiBase}/achievements/grant`, payload),
      );
      await this.loadPresenceMap();
      const activeId = this.selectedHeroActorId();
      if (activeId) {
        await this.selectHero(activeId);
      }
      return grant;
    } catch {
      return null;
    } finally {
      this.isHeroActionBusy.set(false);
    }
  }

  private applySnapshot(snap: IdeaMapSnapshotResponse): void {
    this.stations.set(snap.world.stations);
    this.waypoints.set(snap.world.waypoints);
    this.hallOfFame.set(snap.world.hallOfFame);
    this.spaceCenter.set(snap.world.spaceCenter);
    this.allTasks.set((snap.tasks ?? []).map(normalizeTaskView));
    this.taskAccounts.set(snap.taskAccounts ?? []);
  }

  async selectTarget(kind: 'station' | 'waypoint', id: string): Promise<void> {
    this.selectedKind.set(kind);
    this.selectedId.set(id);
    this.isDetailsLoading.set(true);
    const localTarget =
      kind === 'station'
        ? this.stations().find((s) => s.id === id)
        : this.waypoints().find((w) => w.id === id);

    try {
      const path = kind === 'station' ? `stations/${encodeURIComponent(id)}/details` : `waypoints/${encodeURIComponent(id)}/details`;
      const details = await firstValueFrom(this.http.get<IdeaTargetDetailsResponse>(`${this.apiBase}/${path}`));
      if (!details.tasks?.length && localTarget) {
        details.tasks = buildFallbackDetails(kind, localTarget, this.allTasks(), this.taskAccounts()).tasks;
      }
      this.targetDetails.set(details);
    } catch {
      if (localTarget) {
        this.targetDetails.set(buildFallbackDetails(kind, localTarget, this.allTasks(), this.taskAccounts()));
      }
    } finally {
      this.isDetailsLoading.set(false);
    }
  }

  closeInspector(): void {
    this.selectedKind.set(null);
    this.selectedId.set(null);
    this.targetDetails.set(null);
  }

  async setTheme(theme: SpaceTheme): Promise<void> {
    this.spaceCenter.update((c) => ({ ...c, theme }));
    try {
      const updated = await firstValueFrom(this.http.patch<SpaceCenterState>(`${this.apiBase}/center`, { theme }));
      this.spaceCenter.set(updated);
    } catch {
      // keep optimistic theme
    }
  }

  async toggleRadio(): Promise<void> {
    const next = !this.spaceCenter().radioPlaying;
    this.spaceCenter.update((c) => ({ ...c, radioPlaying: next }));
    try {
      const updated = await firstValueFrom(
        this.http.patch<SpaceCenterState>(`${this.apiBase}/center`, { radioPlaying: next }),
      );
      this.spaceCenter.set(updated);
    } catch {
      // keep optimistic radio state
    }
  }

  async moveNode(kind: 'station' | 'waypoint' | 'hall-of-fame', id: string, x: number, y: number): Promise<void> {
    const rx = Math.round(x);
    const ry = Math.round(y);
    if (kind === 'station') {
      this.stations.update((list) => list.map((s) => (s.id === id ? { ...s, x: rx, y: ry } : s)));
      await firstValueFrom(this.http.patch(`${this.apiBase}/stations/${encodeURIComponent(id)}/position`, { x: rx, y: ry })).catch(() => null);
    } else if (kind === 'hall-of-fame') {
      this.spaceCenter.update((c) => ({ ...c, hallOfFameX: rx, hallOfFameY: ry }));
      await firstValueFrom(this.http.patch(`${this.apiBase}/center`, { hallOfFameX: rx, hallOfFameY: ry })).catch(() => null);
    } else {
      this.waypoints.update((list) => list.map((w) => (w.id === id ? { ...w, x: rx, y: ry } : w)));
      await firstValueFrom(this.http.patch(`${this.apiBase}/waypoints/${encodeURIComponent(id)}/position`, { x: rx, y: ry })).catch(() => null);
    }
  }

  async detachStation(stationId: string): Promise<void> {
    try {
      const updated = await firstValueFrom(
        this.http.post<StationNode>(`${this.apiBase}/stations/${encodeURIComponent(stationId)}/detach`, {}),
      );
      this.stations.update((list) => list.map((s) => (s.id === stationId ? updated : s)));
      if (this.selectedKind() === 'station' && this.selectedId() === stationId) {
        await this.selectTarget('station', stationId);
      }
      await this.loadSnapshot();
    } catch {
      // optimistic local detach when offline
      this.stations.update((list) =>
        list.map((s) =>
          s.id === stationId
            ? {
                ...s,
                spawnedFromStationId: s.spawnedFromStationId ?? s.parentStationId ?? null,
                parentStationId: null,
                detachedAt: Date.now(),
              }
            : s,
        ),
      );
    }
  }

  async toggleResident(
    stationId: string,
    hero: { actorId: string; name: string; emoji: string; towerElement: TowerAffiliation; role?: string },
  ): Promise<void> {
    const st = this.stations().find((s) => s.id === stationId);
    if (!st) return;
    const isPresent = st.residents.some((r) => r.actorId === hero.actorId);
    const action = isPresent ? 'LEAVE' : 'JOIN';

    const optimisticResidents: StationResident[] = isPresent
      ? st.residents.filter((r) => r.actorId !== hero.actorId)
      : [...st.residents, { ...hero }];
    this.stations.update((list) => list.map((s) => (s.id === stationId ? { ...s, residents: optimisticResidents } : s)));

    try {
      const updated = await firstValueFrom(
        this.http.post<StationNode>(`${this.apiBase}/stations/${encodeURIComponent(stationId)}/residents`, {
          ...hero,
          action,
        }),
      );
      this.stations.update((list) => list.map((s) => (s.id === stationId ? updated : s)));
    } catch {
      // optimistic kept when offline
    }
  }

  async addNote(
    kind: 'station' | 'waypoint',
    targetId: string,
    payload: { title?: string; content: string; style: string; semanticType: IdeaBoardNote['semanticType'] },
  ): Promise<void> {
    const path = kind === 'station' ? `stations/${encodeURIComponent(targetId)}/notes` : `waypoints/${encodeURIComponent(targetId)}/notes`;
    try {
      const res = await firstValueFrom(this.http.post<{ note: IdeaBoardNote }>(`${this.apiBase}/${path}`, payload));
      this.appendLocalNote(kind, targetId, res.note);
    } catch {
      this.appendLocalNote(kind, targetId, {
        id: `local-note-${Date.now()}`,
        title: payload.title?.trim() || null,
        content: payload.content,
        style: payload.style,
        semanticType: payload.semanticType,
        actorId: 'limony',
        actorName: 'Лимоний',
        tags: [],
        createdAt: new Date().toISOString(),
      });
    }
  }

  private appendLocalNote(kind: 'station' | 'waypoint', id: string, note: IdeaBoardNote): void {
    this.targetDetails.update((d) => (d ? { ...d, notes: [note, ...d.notes] } : d));
    if (kind === 'station') {
      this.stations.update((list) => list.map((s) => (s.id === id ? { ...s, localNotes: [note, ...s.localNotes] } : s)));
    } else {
      this.waypoints.update((list) => list.map((w) => (w.id === id ? { ...w, localNotes: [note, ...w.localNotes] } : w)));
    }
  }

  async createWaypoint(dto: {
    title: string;
    subtitle?: string;
    rationale: string;
    stage: WaypointStage;
    parentId: string | null;
    originStationId: string | null;
    curatorName: string;
  }): Promise<void> {
    try {
      const created = await firstValueFrom(this.http.post<HeroicWaypoint>(`${this.apiBase}/waypoints`, dto));
      this.waypoints.update((list) => [...list, created]);
      this.mapMode.set('heroic');
      await this.selectTarget('waypoint', created.id);
    } catch {
      const localWp: HeroicWaypoint = {
        id: `wp-${Date.now()}`,
        title: dto.title,
        subtitle: dto.subtitle || 'Новая точка сборки',
        emoji: '🧭',
        x: Math.round((Math.random() - 0.5) * 260),
        y: Math.round((Math.random() - 0.5) * 180),
        stage: dto.stage,
        parentId: dto.parentId,
        originStationId: dto.originStationId,
        rationale: dto.rationale,
        curatorActorId: 'limony',
        curatorName: dto.curatorName || 'Лимоний',
        approvals: [],
        tasksBoardId: null,
        attachedTaskIds: [],
        lemonBoardsSlug: null,
        localNotes: [],
        promotedStationId: null,
        archivedInHallOfFame: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.waypoints.update((list) => [...list, localWp]);
      this.mapMode.set('heroic');
      await this.selectTarget('waypoint', localWp.id);
    }
  }

  async setWaypointStage(waypointId: string, stage: WaypointStage): Promise<void> {
    this.waypoints.update((list) => list.map((w) => (w.id === waypointId ? { ...w, stage } : w)));
    await firstValueFrom(this.http.patch(`${this.apiBase}/waypoints/${encodeURIComponent(waypointId)}/stage`, { stage })).catch(() => null);
  }

  async addApproval(
    waypointId: string,
    dto: { actorName: string; verdict: WaypointApproval['verdict']; note: string },
  ): Promise<void> {
    try {
      const updated = await firstValueFrom(
        this.http.post<HeroicWaypoint>(`${this.apiBase}/waypoints/${encodeURIComponent(waypointId)}/approvals`, dto),
      );
      this.waypoints.update((list) => list.map((w) => (w.id === waypointId ? updated : w)));
    } catch {
      const approval: WaypointApproval = {
        id: `appr-${Date.now()}`,
        actorId: dto.actorName.toLowerCase(),
        actorName: dto.actorName,
        verdict: dto.verdict,
        note: dto.note,
        at: Date.now(),
      };
      this.waypoints.update((list) =>
        list.map((w) => (w.id === waypointId ? { ...w, approvals: [...w.approvals, approval] } : w)),
      );
    }
  }

  async attachNewTask(kind: 'station' | 'waypoint', targetId: string, title: string, priority: string): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ taskId: string; task: any }>(`${this.apiBase}/tasks/attach`, {
          targetKind: kind,
          targetId,
          title,
          priority,
        }),
      );
      const taskView = normalizeTaskView(res.task ?? { id: res.taskId, title, priority, status: 'TODO' });
      this.targetDetails.update((d) => (d ? { ...d, tasks: [taskView, ...d.tasks] } : d));
    } catch {
      const fallbackTask = normalizeTaskView({ id: `local-task-${Date.now()}`, title, priority, status: 'TODO' });
      this.targetDetails.update((d) => (d ? { ...d, tasks: [fallbackTask, ...d.tasks] } : d));
    }
  }

  async toggleTaskTodo(taskId: string, todoId: string): Promise<void> {
    this.targetDetails.update((d) => {
      if (!d) return d;
      const tasks = d.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              todoItems: (t.todoItems ?? []).map((it: any) =>
                it.id === todoId ? { ...it, completed: !it.completed, done: !it.done } : it,
              ),
            }
          : t,
      );
      return { ...d, tasks };
    });
    await firstValueFrom(
      this.http.post(`${this.apiBase}/tasks/${encodeURIComponent(taskId)}/todos/${encodeURIComponent(todoId)}/toggle`, {}),
    ).catch(() => null);
  }

  async promoteWaypointToStation(waypointId: string): Promise<void> {
    try {
      const station = await firstValueFrom(
        this.http.post<StationNode>(`${this.apiBase}/waypoints/${encodeURIComponent(waypointId)}/promote`, {}),
      );
      this.stations.update((list) => [...list.filter((s) => s.id !== station.id), station]);
      this.waypoints.update((list) =>
        list.map((w) => (w.id === waypointId ? { ...w, stage: 'done', promotedStationId: station.id } : w)),
      );
      this.mapMode.set('stations');
      await this.selectTarget('station', station.id);
    } catch {
      // ignore offline
    }
  }

  async archiveToHallOfFame(waypointId: string, rewardText: string, nextEpochTitle?: string): Promise<void> {
    try {
      const record = await firstValueFrom(
        this.http.post<HallOfFameRecord>(`${this.apiBase}/waypoints/${encodeURIComponent(waypointId)}/hall-of-fame`, {
          rewardText,
          nextEpochTitle,
        }),
      );
      this.hallOfFame.update((list) => [record, ...list]);
      this.waypoints.update((list) =>
        list.map((w) => (w.id === waypointId ? { ...w, archivedInHallOfFame: true, stage: 'done' } : w)),
      );
      if (nextEpochTitle?.trim()) {
        this.spaceCenter.update((c) => ({ ...c, epochTitle: nextEpochTitle.trim(), epochNumber: c.epochNumber + 1 }));
      }
    } catch {
      // ignore offline
    }
  }
}
