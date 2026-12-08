import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ModalOverlayDirective } from '../../core/directives/modal-overlay.directive';
import { HallOfFameRecord, StationNode, WaypointStage } from '../../core/models/idea-map.models';

@Component({
  selector: 'app-idea-map-modals',
  standalone: true,
  imports: [FormsModule, ModalOverlayDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-modals.component.html',
})
export class IdeaMapModalsComponent {
  readonly showHallOfFame = input<boolean>(false);
  readonly hallOfFame = input<HallOfFameRecord[]>([]);
  readonly branchDraft = input<{ parentId: string | null; originStationId: string | null } | null>(null);
  readonly stations = input<StationNode[]>([]);

  readonly closeHallOfFame = output<void>();
  readonly closeBranchModal = output<void>();
  readonly createWaypoint = output<{
    title: string;
    subtitle: string;
    rationale: string;
    stage: WaypointStage;
    parentId: string | null;
    originStationId: string | null;
    curatorName: string;
  }>();

  wpTitle = '';
  wpSubtitle = '';
  wpRationale = '';
  wpStage: WaypointStage = 'idea';
  wpCurator = 'Лимоний';

  submitWaypoint(): void {
    const draft = this.branchDraft();
    const title = this.wpTitle.trim();
    if (!draft || !title) return;
    this.createWaypoint.emit({
      title,
      subtitle: this.wpSubtitle.trim(),
      rationale: this.wpRationale.trim() || 'Новая ветка разработки на карте Героического Пути',
      stage: this.wpStage,
      parentId: draft.parentId,
      originStationId: draft.originStationId,
      curatorName: this.wpCurator.trim() || 'Лимоний',
    });
    this.wpTitle = '';
    this.wpSubtitle = '';
    this.wpRationale = '';
    this.closeBranchModal.emit();
  }
}
