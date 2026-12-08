import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  HeroicWaypoint,
  IdeaMapMode,
  STAGE_META,
  StationNode,
  WaypointStage,
} from '../../core/models/idea-map.models';

export interface GraphEdgeView {
  id: string;
  d: string;
  stroke: string;
  dashed: boolean;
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

  readonly panChange = output<{ panX: number; panY: number }>();
  readonly zoomChange = output<number>();
  readonly selectStation = output<string>();
  readonly selectWaypoint = output<string>();
  readonly openHallOfFame = output<void>();
  readonly nodeMoved = output<{ kind: 'station' | 'waypoint'; id: string; x: number; y: number }>();

  readonly stageMeta = STAGE_META;

  private panDrag: { startX: number; startY: number; origPanX: number; origPanY: number } | null = null;
  private nodeDrag: {
    kind: 'station' | 'waypoint';
    id: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null = null;

  readonly stationTethers = computed<GraphEdgeView[]>(() => {
    const list = this.stations();
    const byElement = new Map(list.filter((s) => s.kind !== 'project' && s.towerElement).map((s) => [s.towerElement!, s]));
    const genesis = list.find((s) => s.kind === 'emitter');
    const edges: GraphEdgeView[] = [];

    for (const st of list) {
      if (st.kind === 'project') {
        const anchor = (st.towerElement && byElement.get(st.towerElement)) ?? genesis;
        if (!anchor) continue;
        edges.push({
          id: `tether-${st.id}-${anchor.id}`,
          d: this.curvePath(st.x, st.y, anchor.x, anchor.y),
          stroke: st.accent,
          dashed: true,
        });
      }
    }
    return edges;
  });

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
    return this.stations().filter((s) => usedIds.has(s.id));
  });

  private curvePath(x1: number, y1: number, x2: number, y2: number): string {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2 - 24;
    return `M ${x1 + 1000} ${y1 + 1000} Q ${mx + 1000} ${my + 1000} ${x2 + 1000} ${y2 + 1000}`;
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
    const next = Math.min(1.8, Math.max(0.5, Number((this.zoom() * factor).toFixed(2))));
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

  onNodePointerDown(event: PointerEvent, kind: 'station' | 'waypoint', node: { id: string; x: number; y: number }): void {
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
      else this.selectWaypoint.emit(this.nodeDrag.id);
    }
    this.panDrag = null;
    this.nodeDrag = null;
  }
}
