import {
  Body,
  Controller,
  Get,
  Inject,
  MessageEvent,
  Param,
  Patch,
  Post,
  Query,
  Sse,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { TOWERS } from '../domain/catalog';
import { ParticipantSource, ProjectStepDef, TaskDraft, TowerClass } from '../domain/types';
import { Space } from '../kernel/create-space';

export const SPACE_TOKEN = Symbol('SPACE_TOKEN');

@Controller('space')
export class SpaceController {
  constructor(@Inject(SPACE_TOKEN) private readonly space: Space) {}

  private get svc() {
    return this.space.service;
  }

  @Get('health')
  health() {
    return {
      status: 'ok',
      lastSeq: this.space.kernel.world.lastSeq,
      bases: this.space.kernel.world.bases.size,
      tasks: this.space.kernel.world.tasks.size,
      combinator: this.space.kernel.bus.metrics(),
    };
  }

  /** Сводный снимок мира для быстрой инициализации UI холста, профиля и трубы. */
  @Get('bootstrap')
  bootstrap(@Query('playerId') playerId?: string) {
    const players = [...this.space.kernel.world.players.values()];
    const activePlayer = (playerId ? this.space.kernel.world.players.get(playerId) : players[0]) ?? null;
    const bases = this.svc.map();
    return {
      towers: TOWERS,
      players,
      activeProfile: activePlayer ? this.svc.profile(activePlayer.id) : null,
      map: bases,
      baseDetails: Object.fromEntries(bases.map((b) => [b.id, this.svc.baseView(b.id)])),
      hub: {
        counters: this.svc.hubCounters(),
        signals: this.svc.listSignals({ limit: 80 }),
      },
      combinator: this.space.kernel.bus.metrics(),
    };
  }

  /** SSE-поток импульсов Core Combinator в реальном времени. */
  @Sse('stream')
  stream(): Observable<MessageEvent> {
    return this.space.kernel.bus.engine.stream$().pipe(
      map((packet) => ({
        id: packet.id,
        type: 'impulse',
        data: packet,
      })),
    );
  }

  // ---- Игроки и персонажи ----

  @Post('players')
  registerPlayer(@Body() body: { handle: string; displayName?: string }) {
    return this.svc.registerPlayer(body);
  }

  @Get('players/:playerId/profile')
  getProfile(@Param('playerId') playerId: string) {
    return this.svc.profile(playerId);
  }

  @Post('players/:playerId/characters')
  createCharacter(
    @Param('playerId') playerId: string,
    @Body() body: { name: string; emoji?: string; color?: string },
  ) {
    return this.svc.createCharacter(playerId, body);
  }

  @Post('players/:playerId/characters/:characterId/recall')
  recallCharacter(
    @Param('playerId') playerId: string,
    @Param('characterId') characterId: string,
  ) {
    return this.svc.recall(playerId, characterId);
  }

  // ---- Карта и базы ----

  @Get('map')
  getMap() {
    return this.svc.map();
  }

  @Post('bases')
  foundBase(
    @Body()
    body: {
      tower: TowerClass;
      name: string;
      description?: string;
      x?: number;
      y?: number;
      interests?: string[];
    },
  ) {
    return this.svc.foundBase(body);
  }

  @Get('bases/:baseId')
  getBase(@Param('baseId') baseId: string) {
    return this.svc.baseView(baseId);
  }

  @Patch('bases/:baseId/position')
  moveBase(@Param('baseId') baseId: string, @Body() body: { x: number; y: number }) {
    return this.svc.moveBase(baseId, Number(body.x), Number(body.y));
  }

  @Patch('bases/:baseId/interests')
  setInterests(@Param('baseId') baseId: string, @Body() body: { interests: string[] }) {
    return this.svc.setInterests(baseId, body.interests ?? []);
  }

  @Post('bases/:baseId/reactions')
  setReaction(
    @Param('baseId') baseId: string,
    @Body() body: { id?: string; topic: string; template: TaskDraft; cooldownMs?: number },
  ) {
    return this.svc.setReaction(baseId, body);
  }

  @Post('bases/:baseId/tasks')
  publishTask(@Param('baseId') baseId: string, @Body() body: TaskDraft) {
    return this.svc.publishTask(baseId, body);
  }

  @Post('bases/:baseId/rotations')
  publishRotation(
    @Param('baseId') baseId: string,
    @Body() body: { title: string; durationSec?: number; tasks: TaskDraft[] },
  ) {
    return this.svc.publishRotation(baseId, body);
  }

  @Post('bases/:baseId/projects')
  createProject(
    @Param('baseId') baseId: string,
    @Body() body: { title: string; steps: ProjectStepDef[] },
  ) {
    return this.svc.createProject(baseId, body);
  }

  @Post('bases/:baseId/participants')
  stationCharacter(
    @Param('baseId') baseId: string,
    @Body() body: { playerId: string; characterId: string; source?: ParticipantSource },
  ) {
    return this.svc.station(baseId, body.playerId, body.characterId, body.source ?? 'HIRED');
  }

  // ---- Задания и закрепления (Claims) ----

  @Post('tasks/:taskId/claim')
  claimTask(
    @Param('taskId') taskId: string,
    @Body() body: { playerId: string; characterId: string; stay?: boolean },
  ) {
    return this.svc.claim(taskId, body.playerId, body.characterId, { stay: body.stay });
  }

  @Post('tasks/:taskId/archive')
  archiveTask(@Param('taskId') taskId: string) {
    this.svc.archiveTask(taskId);
    return { archived: true };
  }

  @Post('assignments/:assignmentId/progress')
  progressAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() body: { playerId: string; note?: string },
  ) {
    return this.svc.progress(assignmentId, body.playerId, body.note);
  }

  @Post('assignments/:assignmentId/submit')
  submitAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() body: { playerId: string; note?: string; stay?: boolean },
  ) {
    return this.svc.submit(assignmentId, body.playerId, { note: body.note, stay: body.stay });
  }

  @Post('assignments/:assignmentId/release')
  releaseAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() body: { playerId: string },
  ) {
    return this.svc.release(assignmentId, body.playerId);
  }

  @Post('assignments/:assignmentId/verify')
  verifyAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() body: { reviewerId: string },
  ) {
    return this.svc.verify(assignmentId, body.reviewerId);
  }

  @Post('assignments/:assignmentId/reject')
  rejectAssignment(
    @Param('assignmentId') assignmentId: string,
    @Body() body: { reviewerId: string; reason?: string },
  ) {
    return this.svc.reject(assignmentId, body.reviewerId, body.reason);
  }

  // ---- Хаб: труба «Сообщения в космос» и тик анализа ----

  @Get('hub/signals')
  listSignals(
    @Query('before') before?: string,
    @Query('limit') limit?: string,
    @Query('topic') topic?: string,
    @Query('baseId') baseId?: string,
    @Query('kind') kind?: string,
  ) {
    return this.svc.listSignals({
      before: before ? Number(before) : undefined,
      limit: limit ? Number(limit) : undefined,
      topic,
      baseId,
      kind,
    });
  }

  @Get('hub/counters')
  hubCounters() {
    return this.svc.hubCounters();
  }

  @Post('hub/messages')
  postMessage(
    @Body() body: { playerId: string; characterId?: string | null; text: string; baseId?: string | null },
  ) {
    return this.svc.postMessage(
      { playerId: body.playerId, characterId: body.characterId ?? null },
      body.text,
      body.baseId ?? null,
    );
  }

  @Post('hub/tick')
  triggerTick() {
    this.svc.tick();
    return {
      tickedAt: this.space.kernel.clock.now(),
      counters: this.svc.hubCounters(),
    };
  }
}
