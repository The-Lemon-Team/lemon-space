import { Body, Controller, Get, Inject, Param, Patch, Post } from '@nestjs/common';
import { IdeaBoardNote, SpaceCenterState, TowerAffiliation, WaypointApproval, WaypointStage } from '../domain/types';
import { IdeaMapService } from './idea-map.service';

@Controller('space/idea-map')
export class IdeaMapController {
  constructor(@Inject(IdeaMapService) private readonly ideaMap: IdeaMapService) {}

  @Get()
  getSnapshot() {
    return this.ideaMap.getSnapshot();
  }

  @Get('stations/:stationId/details')
  getStationDetails(@Param('stationId') stationId: string) {
    return this.ideaMap.getTargetDetails('station', stationId);
  }

  @Get('waypoints/:waypointId/details')
  getWaypointDetails(@Param('waypointId') waypointId: string) {
    return this.ideaMap.getTargetDetails('waypoint', waypointId);
  }

  @Patch('stations/:stationId/position')
  moveStation(@Param('stationId') stationId: string, @Body() body: { x: number; y: number }) {
    return this.ideaMap.moveStation(stationId, Number(body.x), Number(body.y));
  }

  @Post('stations/:stationId/detach')
  detachStation(@Param('stationId') stationId: string) {
    return this.ideaMap.detachStation(stationId);
  }

  @Post('stations/:stationId/residents')
  toggleResident(
    @Param('stationId') stationId: string,
    @Body()
    body: {
      actorId: string;
      name: string;
      emoji?: string;
      towerElement?: TowerAffiliation;
      role?: string | null;
      action?: 'JOIN' | 'LEAVE';
    },
  ) {
    return this.ideaMap.toggleResident(stationId, body);
  }

  @Post('stations/:stationId/notes')
  addStationNote(
    @Param('stationId') stationId: string,
    @Body()
    body: {
      title?: string | null;
      content: string;
      style?: string;
      semanticType?: IdeaBoardNote['semanticType'];
      actorId?: string | null;
      actorName?: string | null;
      tags?: string[];
    },
  ) {
    return this.ideaMap.addNote('station', stationId, body);
  }

  @Post('waypoints')
  createWaypoint(
    @Body()
    body: {
      title: string;
      subtitle?: string;
      emoji?: string;
      x?: number;
      y?: number;
      stage?: WaypointStage;
      parentId?: string | null;
      originStationId?: string | null;
      rationale?: string;
      curatorActorId?: string | null;
      curatorName?: string;
    },
  ) {
    return this.ideaMap.createWaypoint(body);
  }

  @Patch('waypoints/:waypointId/position')
  moveWaypoint(@Param('waypointId') waypointId: string, @Body() body: { x: number; y: number }) {
    return this.ideaMap.moveWaypoint(waypointId, Number(body.x), Number(body.y));
  }

  @Patch('waypoints/:waypointId/stage')
  setWaypointStage(@Param('waypointId') waypointId: string, @Body() body: { stage: WaypointStage }) {
    return this.ideaMap.setWaypointStage(waypointId, body.stage);
  }

  @Post('waypoints/:waypointId/approvals')
  addWaypointApproval(
    @Param('waypointId') waypointId: string,
    @Body()
    body: {
      actorId?: string;
      actorName: string;
      verdict?: WaypointApproval['verdict'];
      note?: string;
    },
  ) {
    return this.ideaMap.addWaypointApproval(waypointId, body);
  }

  @Post('waypoints/:waypointId/notes')
  addWaypointNote(
    @Param('waypointId') waypointId: string,
    @Body()
    body: {
      title?: string | null;
      content: string;
      style?: string;
      semanticType?: IdeaBoardNote['semanticType'];
      actorId?: string | null;
      actorName?: string | null;
      tags?: string[];
    },
  ) {
    return this.ideaMap.addNote('waypoint', waypointId, body);
  }

  @Post('waypoints/:waypointId/promote')
  promoteWaypoint(
    @Param('waypointId') waypointId: string,
    @Body() body?: { title?: string; subtitle?: string; x?: number; y?: number; emoji?: string },
  ) {
    return this.ideaMap.promoteWaypointToStation(waypointId, body);
  }

  @Post('waypoints/:waypointId/hall-of-fame')
  archiveToHallOfFame(
    @Param('waypointId') waypointId: string,
    @Body() body?: { rewardText?: string; nextEpochTitle?: string },
  ) {
    return this.ideaMap.archiveToHallOfFame(waypointId, body);
  }

  @Post('tasks/attach')
  attachTask(
    @Body()
    body: {
      targetKind: 'station' | 'waypoint';
      targetId: string;
      taskId?: string;
      title?: string;
      priority?: string;
      towerElement?: string;
    },
  ) {
    return this.ideaMap.attachTask(body);
  }

  @Post('tasks/:taskId/todos/:todoId/toggle')
  toggleTaskTodo(
    @Param('taskId') taskId: string,
    @Param('todoId') todoId: string,
    @Body() body?: { completedBy?: string },
  ) {
    return this.ideaMap.toggleTaskTodo(taskId, todoId, body?.completedBy);
  }

  @Patch('center')
  updateSpaceCenter(@Body() body: Partial<SpaceCenterState>) {
    return this.ideaMap.updateSpaceCenter(body);
  }
}
