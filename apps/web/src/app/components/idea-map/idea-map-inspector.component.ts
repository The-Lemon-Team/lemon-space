import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TaskTrackerAccountView, TaskView } from '@lemon/tasks-sdk';
import {
  ECOSYSTEM_HEROES,
  HeroicWaypoint,
  IdeaBoardNote,
  IdeaTargetDetailsResponse,
  STAGE_META,
  StationNode,
  TOWER_LABELS,
  TowerAffiliation,
  WaypointApproval,
  WaypointStage,
} from '../../core/models/idea-map.models';

@Component({
  selector: 'app-idea-map-inspector',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './idea-map-inspector.component.html',
})
export class IdeaMapInspectorComponent {
  readonly station = input<StationNode | null>(null);
  readonly allStations = input<StationNode[]>([]);
  readonly waypoint = input<HeroicWaypoint | null>(null);
  readonly details = input<IdeaTargetDetailsResponse | null>(null);
  readonly tasks = input<TaskView[]>([]);
  readonly accounts = input<TaskTrackerAccountView[]>([]);

  readonly closed = output<void>();
  readonly detachStation = output<string>();
  readonly toggleResident = output<{
    stationId: string;
    hero: { actorId: string; name: string; emoji: string; towerElement: TowerAffiliation; role?: string };
  }>();
  readonly addNote = output<{
    title?: string;
    content: string;
    style: string;
    semanticType: IdeaBoardNote['semanticType'];
  }>();
  readonly createTask = output<{ title: string; priority: string }>();
  readonly toggleTodo = output<{ taskId: string; todoId: string }>();
  readonly changeStage = output<{ waypointId: string; stage: WaypointStage }>();
  readonly addApproval = output<{
    waypointId: string;
    actorName: string;
    verdict: WaypointApproval['verdict'];
    note: string;
  }>();
  readonly branchFromHere = output<{ parentId: string | null; originStationId: string | null }>();
  readonly promoteToStation = output<string>();
  readonly sendToHallOfFame = output<string>();

  readonly activeTab = signal<'overview' | 'tasks' | 'notes'>('overview');
  readonly heroes = ECOSYSTEM_HEROES;
  readonly towerLabels = TOWER_LABELS;
  readonly stageEntries = Object.entries(STAGE_META) as Array<[WaypointStage, (typeof STAGE_META)[WaypointStage]]>;

  noteTitle = '';
  noteContent = '';
  noteStyle = 'IDEA';
  noteSemantic: IdeaBoardNote['semanticType'] = 'proposal';

  newTaskTitle = '';
  newTaskPriority = 'MEDIUM';

  approvalAuthor = 'Лимоний';
  approvalVerdict: WaypointApproval['verdict'] = 'APPROVED';
  approvalNote = '';

  readonly notes = computed<IdeaBoardNote[]>(() => this.details()?.notes ?? []);

  isResidentOnStation(actorId: string): boolean {
    return (this.station()?.residents ?? []).some((r) => r.actorId === actorId);
  }

  stationTitleById(id: string | null | undefined): string | null {
    if (!id) return null;
    return this.allStations().find((s) => s.id === id)?.title ?? id;
  }

  submitNote(): void {
    const content = this.noteContent.trim();
    if (!content) return;
    this.addNote.emit({
      title: this.noteTitle.trim() || undefined,
      content,
      style: this.noteStyle,
      semanticType: this.noteSemantic,
    });
    this.noteTitle = '';
    this.noteContent = '';
  }

  submitTask(): void {
    const title = this.newTaskTitle.trim();
    if (!title) return;
    this.createTask.emit({ title, priority: this.newTaskPriority });
    this.newTaskTitle = '';
  }

  submitApproval(): void {
    const wp = this.waypoint();
    if (!wp) return;
    const note = this.approvalNote.trim();
    if (!note && this.approvalVerdict !== 'APPROVED') return;
    this.addApproval.emit({
      waypointId: wp.id,
      actorName: this.approvalAuthor.trim() || 'Разработчик',
      verdict: this.approvalVerdict,
      note: note || 'Согласовано',
    });
    this.approvalNote = '';
  }
}
