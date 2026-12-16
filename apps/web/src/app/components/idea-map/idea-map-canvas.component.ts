import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  HeroicWaypoint,
  IdeaMapMode,
  STAGE_META,
  StationNode,
  WaypointStage,
} from '../../core/models/idea-map.models';
import {
  HeroZonePresenceView,
  HeroicPathResponseView,
  SpaceHeroPresenceSummaryView,
} from '../../core/models/heroic-path.models';

export interface GraphEdgeView {
  id: string;
  d: string;
  stroke: string;
  dashed: boolean;
  highlighted?: boolean;
}

@Component({
  selector: 'app-idea-map-canvas',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-canvas.component.html',
  styleUrl: './idea-map-canvas.component.css',
})
export class IdeaMapCanvasComponent {
  readonly mode = input.required<IdeaMapMode>();
  readonly stations = input<StationNode[]>([]);
  readonly waypoints = input<HeroicWaypoint[]>([]);
  readonly selectedKind = input<'station' | 'waypoint' | null>(null);
  readonly selectedId = input<string | null>(null);
  readonly panX = input<number>(0);
  readonly panY = input<number>(0);
  readonly zoom = input<number>(1);
  readonly presenceHeroes = input<SpaceHeroPresenceSummaryView[]>([]);
  readonly focusedActorId = input<string | null>(null);
  readonly focusedHeroPath = input<HeroicPathResponseView | null>(null);
  readonly hallOfFamePos = input<{ x: number; y: number }>({ x: 0, y: -255 });

  readonly panChange = output<{ panX: number; panY: number }>();
  readonly zoomChange = output<number>();
  readonly selectStation = output<string>();
  readonly selectWaypoint = output<string>();
  readonly selectHero = output<string>();
  readonly openHallOfFame = output<void>();
  readonly nodeMoved = output<{ kind: 'station' | 'waypoint' | 'hall-of-fame'; id: string; x: number; y: number }>();

  readonly stageMeta = STAGE_META;

  private panDrag: { startX: number; startY: number; origPanX: number; origPanY: number } | null = null;
  private nodeDrag: {
    kind: 'station' | 'waypoint' | 'hall-of-fame';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null = null;

  readonly stationTethers = computed<GraphEdgeView[]>(() => {
    const list = this.stations();
    const byId = new Map(list.map((s) => [s.id, s]));
    const edges: GraphEdgeView[] = [];

    for (const st of list) {
      if (st.parentStationId) {
        const parent = byId.get(st.parentStationId);
        if (!parent) continue;
        edges.push({
          id: `tether-${parent.id}-${st.id}`,
          d: this.curvePath(parent.x, parent.y, st.x, st.y),
          stroke: st.accent,
          dashed: true,
        });
      }
    }
    return edges;
  });

  readonly lineageEdges = computed<GraphEdgeView[]>(() => {
    const list = this.stations();
    const byId = new Map(list.map((s) => [s.id, s]));
    const edges: GraphEdgeView[] = [];

    for (const st of list) {
      if (!st.parentStationId && st.spawnedFromStationId) {
        const origin = byId.get(st.spawnedFromStationId);
        if (!origin) continue;
        edges.push({
          id: `lineage-${origin.id}-${st.id}`,
          d: this.curvePath(origin.x, origin.y, st.x, st.y),
          stroke: '#fbbf24',
          dashed: true,
        });
      }
    }
    return edges;
  });

  stationScale(st: StationNode): number {
    if (st.volume?.scale) return st.volume.scale;
    if (st.kind === 'emitter' || st.kind === 'tower') return 1.12;
    return st.parentStationId ? 0.72 : 1.0;
  }

  readonly heroicEdges = computed<GraphEdgeView[]>(() => {
    const wps = this.waypoints();
    const wpMap = new Map(wps.map((w) => [w.id, w]));
    const stMap = new Map(this.stations().map((s) => [s.id, s]));
    const edges: GraphEdgeView[] = [];

    for (const wp of wps) {
      if (wp.parentId) {
        const parent = wpMap.get(wp.parentId);
        if (parent) {
          edges.push({
            id: `branch-${parent.id}-${wp.id}`,
            d: this.curvePath(parent.x, parent.y, wp.x, wp.y),
            stroke: STAGE_META[wp.stage].ring,
            dashed: false,
          });
        }
      } else if (wp.originStationId) {
        const st = stMap.get(wp.originStationId);
        if (st) {
          edges.push({
            id: `origin-${st.id}-${wp.id}`,
            d: this.curvePath(st.x, st.y, wp.x, wp.y),
            stroke: STAGE_META[wp.stage].ring,
            dashed: true,
          });
        }
      }
    }
    return edges;
  });

  readonly anchorStations = computed(() => {
    const usedIds = new Set(this.waypoints().map((w) => w.originStationId).filter(Boolean) as string[]);
    for (const z of this.focusedHeroPath()?.activeZones ?? []) {
      usedIds.add(z.zoneId);
    }
    return this.stations().filter((s) => usedIds.has(s.id));
  });

  readonly activeHeroesByStation = computed(() => {
    const map = new Map<string, SpaceHeroPresenceSummaryView[]>();
    for (const hero of this.presenceHeroes()) {
      for (const z of hero.activeZones) {
        const list = map.get(z.zoneId) ?? [];
        if (!list.some((h) => h.actorId === hero.actorId)) {
          list.push(hero);
        }
        map.set(z.zoneId, list);
      }
    }
    return map;
  });

  readonly focusedZoneIdSet = computed(() => {
    const path = this.focusedHeroPath();
    if (!path) return new Set<string>();
    return new Set(path.activeZones.map((z) => z.zoneId));
  });

  readonly focusedPointMap = computed(() => {
    const map = new Map<string, { heroWorkPoints: number; heroRole: string }>();
    const path = this.focusedHeroPath();
    if (!path) return map;
    for (const pt of path.points) {
      map.set(pt.id, { heroWorkPoints: pt.heroWorkPoints, heroRole: pt.heroRole });
    }
    return map;
  });

  /** Floating active zones for the focused hero that don't correspond to a known StationNode */
  readonly extraFocusedZones = computed<HeroZonePresenceView[]>(() => {
    const path = this.focusedHeroPath();
    if (!path) return [];
    const stationIds = new Set(this.stations().map((s) => s.id));
    return path.activeZones.filter((z) => !stationIds.has(z.zoneId));
  });

  /** Highlighted route connecting a focused hero's active zones to their Heroic Path waypoints */
  readonly focusedHeroRouteEdges = computed<GraphEdgeView[]>(() => {
    const path = this.focusedHeroPath();
    if (!path) return [];
    const edges: GraphEdgeView[] = [];
    const stationById = new Map(this.stations().map((s) => [s.id, s]));
    const waypointById = new Map(this.waypoints().map((w) => [w.id, w]));

    const resolvedZones = path.activeZones.map((z) => {
      const st = stationById.get(z.zoneId);
      return { id: z.zoneId, x: st?.x ?? z.x, y: st?.y ?? z.y };
    });

    // Connect hero's multi-presence zones together
    for (let i = 0; i < resolvedZones.length - 1; i++) {
      const a = resolvedZones[i];
      const b = resolvedZones[i + 1];
      edges.push({
        id: `hero-zone-link-${a.id}-${b.id}`,
        d: this.curvePath(a.x, a.y, b.x, b.y),
        stroke: '#34d399',
        dashed: true,
        highlighted: true,
      });
    }

    // Connect hero's points chronologically or to their zone
    for (const pt of path.points) {
      const wp = waypointById.get(pt.id);
      const px = wp?.x ?? pt.x;
      const py = wp?.y ?? pt.y;
      if (pt.zoneId) {
        const st = stationById.get(pt.zoneId);
        const z = path.activeZones.find((az) => az.zoneId === pt.zoneId);
        if (st || z) {
          edges.push({
            id: `hero-pt-zone-${pt.id}-${pt.zoneId}`,
            d: this.curvePath(st?.x ?? z!.x, st?.y ?? z!.y, px, py),
            stroke: '#facc15',
            dashed: false,
            highlighted: true,
          });
        }
      }
    }

    return edges;
  });

  heroesAtStation(stationId: string): SpaceHeroPresenceSummaryView[] {
    return this.activeHeroesByStation().get(stationId) ?? [];
  }

  heroShortName(hero: SpaceHeroPresenceSummaryView): string {
    if (hero.displayName?.trim()) return hero.displayName.trim();
    return hero.actorId.replace(/^actor-/, '');
  }

  isStationFocusedForHero(stationId: string): boolean {
    return this.focusedZoneIdSet().has(stationId);
  }

  isWaypointInHeroPath(waypointId: string): boolean {
    return this.focusedPointMap().has(waypointId);
  }

  heroPointWorkPoints(waypointId: string): number {
    return this.focusedPointMap().get(waypointId)?.heroWorkPoints ?? 0;
  }

  onHeroChipClick(event: MouseEvent, actorId: string): void {
    event.stopPropagation();
    this.selectHero.emit(actorId);
  }

  private curvePath(x1: number, y1: number, x2: number, y2: number): string {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - 24;
    return `M ${x1 + 2000} ${y1 + 2000} Q ${mx + 2000} ${my + 2000} ${x2 + 2000} ${y2 + 2000}`;
  }

  residentNames(st: StationNode): string {
    return st.residents.length > 0 ? st.residents.map((r) => r.name).join(' · ') : 'Свободная орбита';
  }

  stageInfo(stage: WaypointStage) {
    return STAGE_META[stage] ?? STAGE_META.idea;
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.08 : 0.92;
    const next = Math.min(1.8, Math.max(0.35, Number((this.zoom() * factor).toFixed(2))));
    this.zoomChange.emit(next);
  }

  onCanvasPointerDown(event: PointerEvent): void {
    if ((event.target as HTMLElement).closest('[data-node-interactive="true"]')) return;
    this.panDrag = {
      startX: event.clientX,
      startY: event.clientY,
      origPanX: this.panX(),
      origPanY: this.panY(),
    };
  }

  onNodePointerDown(
    event: PointerEvent,
    kind: 'station' | 'waypoint' | 'hall-of-fame',
    node: { id: string; x: number; y: number },
  ): void {
    event.stopPropagation();
    this.nodeDrag = {
      kind,
      id: node.id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      origX: node.x,
      origY: node.y,
      moved: false,
    };
  }

  onPointerMove(event: PointerEvent): void {
    if (this.panDrag) {
      this.panChange.emit({
        panX: this.panDrag.origPanX + (event.clientX - this.panDrag.startX),
        panY: this.panDrag.origPanY + (event.clientY - this.panDrag.startY),
      });
      return;
    }
    if (this.nodeDrag) {
      const dx = event.clientX - this.nodeDrag.startClientX;
      const dy = event.clientY - this.nodeDrag.startClientY;
      if (!this.nodeDrag.moved && Math.hypot(dx, dy) < 4) return;
      this.nodeDrag.moved = true;
      const z = this.zoom() || 1;
      this.nodeMoved.emit({
        kind: this.nodeDrag.kind,
        id: this.nodeDrag.id,
        x: this.nodeDrag.origX + dx / z,
        y: this.nodeDrag.origY + dy / z,
      });
    }
  }

  onPointerUp(): void {
    if (this.nodeDrag && !this.nodeDrag.moved) {
      if (this.nodeDrag.kind === 'station') this.selectStation.emit(this.nodeDrag.id);
      else if (this.nodeDrag.kind === 'hall-of-fame') this.openHallOfFame.emit();
      else this.selectWaypoint.emit(this.nodeDrag.id);
    }
    this.panDrag = null;
    this.nodeDrag = null;
  }
}
