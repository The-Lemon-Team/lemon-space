import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { BaseCloudCardComponent } from '../base-cloud-card/base-cloud-card.component';
import { MapBaseCard } from '../../core/models/space.models';
import { SpaceStoreService } from '../../core/services/space-store.service';

@Component({
  selector: 'app-space-canvas',
  standalone: true,
  imports: [BaseCloudCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './space-canvas.component.html',
})
export class SpaceCanvasComponent {
  readonly store = inject(SpaceStoreService);

  readonly panX = signal<number>(0);
  readonly panY = signal<number>(45);
  readonly scale = signal<number>(0.72);

  readonly isPanning = signal<boolean>(false);
  private panStartX = 0;
  private panStartY = 0;

  readonly draggingBaseId = signal<string | null>(null);
  private dragStartMouseX = 0;
  private dragStartMouseY = 0;
  private dragStartBaseX = 0;
  private dragStartBaseY = 0;
  readonly dragPreviewOffset = signal<{ x: number; y: number }>({ x: 0, y: 0 });

  readonly isCompactZoom = computed(() => this.scale() < 0.6);
  readonly zoomPercent = computed(() => Math.round(this.scale() * 100));

  readonly worldTransform = computed(() => {
    return `translate3d(${this.panX()}px, ${this.panY()}px, 0) scale(${this.scale()})`;
  });

  baseX(base: MapBaseCard): number {
    if (this.draggingBaseId() === base.id) {
      return base.x + this.dragPreviewOffset().x;
    }
    return base.x;
  }

  baseY(base: MapBaseCard): number {
    if (this.draggingBaseId() === base.id) {
      return base.y + this.dragPreviewOffset().y;
    }
    return base.y;
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    const next = Math.min(2.0, Math.max(0.4, Number((this.scale() * factor).toFixed(2))));
    this.scale.set(next);
  }

  onCanvasMouseDown(event: MouseEvent): void {
    if (event.button !== 0 || this.draggingBaseId()) return;
    this.isPanning.set(true);
    this.panStartX = event.clientX - this.panX();
    this.panStartY = event.clientY - this.panY();
  }

  onBaseDragStart(base: MapBaseCard, event: MouseEvent): void {
    event.stopPropagation();
    event.preventDefault();
    this.draggingBaseId.set(base.id);
    this.dragStartMouseX = event.clientX;
    this.dragStartMouseY = event.clientY;
    this.dragStartBaseX = base.x;
    this.dragStartBaseY = base.y;
    this.dragPreviewOffset.set({ x: 0, y: 0 });
  }

  @HostListener('window:mousemove', ['$event'])
  onWindowMouseMove(event: MouseEvent): void {
    if (this.draggingBaseId()) {
      const s = this.scale();
      const dx = (event.clientX - this.dragStartMouseX) / s;
      const dy = (event.clientY - this.dragStartMouseY) / s;
      this.dragPreviewOffset.set({ x: Math.round(dx), y: Math.round(dy) });
      return;
    }
    if (this.isPanning()) {
      this.panX.set(event.clientX - this.panStartX);
      this.panY.set(event.clientY - this.panStartY);
    }
  }

  @HostListener('window:mouseup')
  onWindowMouseUp(): void {
    const draggedId = this.draggingBaseId();
    if (draggedId) {
      const off = this.dragPreviewOffset();
      this.draggingBaseId.set(null);
      this.dragPreviewOffset.set({ x: 0, y: 0 });
      if (Math.abs(off.x) > 3 || Math.abs(off.y) > 3) {
        this.store.moveBase(draggedId, this.dragStartBaseX + off.x, this.dragStartBaseY + off.y);
      }
    }
    this.isPanning.set(false);
  }

  zoomIn(): void {
    this.scale.update((s) => Math.min(2.0, Number((s + 0.12).toFixed(2))));
  }

  zoomOut(): void {
    this.scale.update((s) => Math.max(0.4, Number((s - 0.12).toFixed(2))));
  }

  resetView(): void {
    this.panX.set(0);
    this.panY.set(45);
    this.scale.set(0.72);
  }

  beamColor(tower: MapBaseCard['tower']): string {
    switch (tower) {
      case 'AIR':
        return '#38bdf8';
      case 'EARTH':
        return '#a3e635';
      case 'WATER':
        return '#60a5fa';
      case 'FIRE':
        return '#fb923c';
    }
  }
}
