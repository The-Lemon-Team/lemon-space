import {
  Body,
  Controller,
  Get,
  Inject,
  MessageEvent,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Sse,
} from '@nestjs/common';
import { Observable, map } from 'rxjs';
import { SpaceNatsBridgeService } from '../bus/space-nats.service';
import { DatabaseService } from '../database/database.service';
import { EpochRepository } from '../database/epoch.repository';
import { TOWERS } from '../domain/catalog';
import {
  AchievementRarity,
  ChronicleCategory,
  EpochPalette,
  EpochStatus,
  ParticipantSource,
  ProjectStepDef,
  SpaceTheme,
  TaskDraft,
  TowerClass,
} from '../domain/types';
import { Space } from '../kernel/create-space';

export const SPACE_TOKEN = Symbol('SPACE_TOKEN');

@Controller('space')
export class SpaceController {
  constructor(
    @Inject(SPACE_TOKEN) private readonly space: Space,
    @Optional() private readonly db?: DatabaseService,
    @Optional() private readonly epochRepo?: EpochRepository,
    @Optional() private readonly natsBridge?: SpaceNatsBridgeService,
  ) {}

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
      epochs: this.space.kernel.world.epochs.size,
      storage: this.db ? this.db.status() : { driver: 'memory', connected: false },
      nats: this.natsBridge ? this.natsBridge.status() : { driver: 'memory', connected: false },
      combinator: this.space.kernel.bus.metrics(),
    };
  }

  @Get('bus/status')
  async busStatus() {
    const counts = this.epochRepo?.isReady ? await this.epochRepo.getCounts() : null;
    return {
      storage: this.db ? this.db.status() : { driver: 'memory', connected: false },
      nats: this.natsBridge ? this.natsBridge.status() : { driver: 'memory', connected: false },
      dbCounts: counts,
      combinator: this.space.kernel.bus.metrics(),
    };
  }

  @Get('bus/envelopes')
  async listBusEnvelopes(@Query('domain') domain?: string, @Query('limit') limit?: string) {
    if (!this.natsBridge) {
      return { items: [] };
    }
    const items = await this.natsBridge.listRecentBusEvents({
      domain,
      limit: limit ? Number(limit) : 50,
    });
    return { items };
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
      characters: this.svc.listCharacters(),
      map: bases,
      baseDetails: Object.fromEntries(bases.map((b) => [b.id, this.svc.baseView(b.id)])),
      hub: {
        counters: this.svc.hubCounters(),
        signals: this.svc.listSignals({ limit: 80 }),
      },
      epochs: this.svc.listEpochs(),
      epochsContext: this.svc.activeEpochsContext(),
      themes: this.svc.listThemes(),
      achievements: {
        definitions: this.svc.listAchievementDefinitions(),
        issued: this.svc.listIssuedAchievements({ limit: 60 }),
      },
      chronicle: this.svc.listChronicle({ limit: 60 }),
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

  // ---- Персонажи: присутствие на карте, последние действия и путь ----

  @Get('characters')
  listCharacters() {
    return this.svc.listCharacters();
  }

  @Get('characters/:characterId/presence')
  getCharacterPresence(@Param('characterId') characterId: string) {
    return this.svc.characterPresence(characterId);
  }

  @Post('characters/:characterId/move')
  moveCharacter(
    @Param('characterId') characterId: string,
    @Body() body: { baseId?: string | null; stationId?: string | null; x?: number; y?: number; note?: string },
  ) {
    return this.svc.moveCharacter(characterId, body);
  }

  // ---- Эпохи и темы оформления ----

  @Get('themes')
  listThemes() {
    return this.svc.listThemes();
  }

  @Get('epochs')
  listEpochs(@Query('status') status?: EpochStatus) {
    return this.svc.listEpochs(status);
  }

  @Get('epochs/active')
  getActiveEpochsContext() {
    return this.svc.activeEpochsContext();
  }

  @Get('epochs/:epochId')
  getEpochView(@Param('epochId') epochId: string) {
    return this.svc.epochView(epochId);
  }

  @Post('epochs')
  createEpoch(
    @Body()
    body: {
      id?: string;
      slug?: string;
      hashtag?: string;
      title: string;
      description?: string;
      emoji?: string;
      startsAt?: number;
      endsAt?: number | null;
      status?: EpochStatus;
      priority?: number;
      themes?: SpaceTheme[];
      palette?: Partial<EpochPalette>;
      tags?: string[];
      announcement?: string;
      createdBy?: string;
    },
  ) {
    return this.svc.createEpoch(body);
  }

  @Patch('epochs/:epochId')
  updateEpoch(
    @Param('epochId') epochId: string,
    @Body() body: Record<string, any>,
  ) {
    return this.svc.updateEpoch(epochId, body);
  }

  @Post('epochs/:epochId/activate')
  activateEpoch(@Param('epochId') epochId: string) {
    return this.svc.activateEpoch(epochId);
  }

  @Post('epochs/:epochId/end')
  endEpoch(@Param('epochId') epochId: string, @Body() body?: { reason?: string }) {
    return this.svc.endEpoch(epochId, body?.reason);
  }

  @Post('epochs/:epochId/feed')
  addEpochFeedEntry(
    @Param('epochId') epochId: string,
    @Body()
    body: {
      title: string;
      summary?: string;
      characterId?: string | null;
      playerId?: string | null;
      authorName?: string;
      sourceProject?: string;
      scope?: 'EPOCH' | 'GLOBAL';
      tags?: string[];
      awardAchievement?: boolean;
    },
  ) {
    return this.svc.addEpochFeedEntry(epochId, body);
  }

  @Post('epochs/:epochId/participants')
  addEpochParticipant(
    @Param('epochId') epochId: string,
    @Body()
    body: {
      characterId?: string | null;
      actorId?: string | null;
      name?: string;
      emoji?: string;
      role?: string | null;
      note?: string | null;
    },
  ) {
    return this.svc.addEpochParticipant(epochId, body);
  }

  // ---- Эмитент достижений ----

  @Get('achievements')
  listAchievements(
    @Query('characterId') characterId?: string,
    @Query('playerId') playerId?: string,
    @Query('epochId') epochId?: string,
    @Query('project') project?: string,
    @Query('code') code?: string,
    @Query('limit') limit?: string,
  ) {
    return {
      definitions: this.svc.listAchievementDefinitions(),
      issued: this.svc.listIssuedAchievements({
        characterId,
        playerId,
        epochId,
        project,
        code,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Get('achievements/definitions')
  listAchievementDefinitions() {
    return this.svc.listAchievementDefinitions();
  }

  @Post('achievements/definitions')
  defineAchievement(
    @Body()
    body: {
      code: string;
      title: string;
      description?: string;
      icon?: string;
      rarity?: AchievementRarity;
      points?: number;
      epochId?: string | null;
      project?: string;
    },
  ) {
    return this.svc.defineAchievement(body);
  }

  @Post('achievements/emit')
  emitAchievement(
    @Body()
    body: {
      definitionId?: string;
      code?: string;
      title?: string;
      description?: string;
      icon?: string;
      rarity?: AchievementRarity;
      points?: number;
      characterId?: string | null;
      playerId?: string | null;
      recipientName?: string;
      issuer?: string;
      sourceProject?: string;
      reason?: string;
      allowDuplicate?: boolean;
      meta?: Record<string, unknown>;
    },
  ) {
    return this.svc.emitAchievement(body);
  }

  // ---- Общий шлюз событий и хронология для всех проектов ----

  @Get('bus/events')
  listBusEvents(
    @Query('before') before?: string,
    @Query('limit') limit?: string,
    @Query('sourceProject') sourceProject?: string,
    @Query('category') category?: string,
    @Query('epochId') epochId?: string,
    @Query('characterId') characterId?: string,
    @Query('actorId') actorId?: string,
    @Query('type') type?: string,
  ) {
    return this.svc.listChronicle({
      before: before ? Number(before) : undefined,
      limit: limit ? Number(limit) : undefined,
      sourceProject,
      category,
      epochId,
      characterId,
      actorId,
      type,
    });
  }

  @Post('bus/events')
  publishBusEvent(
    @Body()
    body: {
      sourceProject: string;
      category?: ChronicleCategory;
      type?: string;
      title: string;
      summary?: string;
      actor?: {
        playerId?: string | null;
        characterId?: string | null;
        actorId?: string | null;
        name?: string | null;
      } | null;
      baseId?: string | null;
      stationId?: string | null;
      tags?: string[];
      meta?: Record<string, unknown>;
    },
  ) {
    return this.svc.publishChronicleEvent(body);
  }

  @Get('chronicle')
  listChronicle(
    @Query('before') before?: string,
    @Query('limit') limit?: string,
    @Query('sourceProject') sourceProject?: string,
    @Query('category') category?: string,
    @Query('epochId') epochId?: string,
    @Query('characterId') characterId?: string,
    @Query('actorId') actorId?: string,
    @Query('type') type?: string,
  ) {
    return this.svc.listChronicle({
      before: before ? Number(before) : undefined,
      limit: limit ? Number(limit) : undefined,
      sourceProject,
      category,
      epochId,
      characterId,
      actorId,
      type,
    });
  }

  @Post('chronicle')
  publishChronicle(
    @Body()
    body: {
      sourceProject: string;
      category?: ChronicleCategory;
      type?: string;
      title: string;
      summary?: string;
      actor?: {
        playerId?: string | null;
        characterId?: string | null;
        actorId?: string | null;
        name?: string | null;
      } | null;
      baseId?: string | null;
      stationId?: string | null;
      tags?: string[];
      meta?: Record<string, unknown>;
    },
  ) {
    return this.svc.publishChronicleEvent(body);
  }

  @Sse('bus/stream')
  busStream(): Observable<MessageEvent> {
    return this.space.kernel.bus.engine.stream$().pipe(
      map((packet) => ({
        id: packet.id,
        type: packet.type,
        data: {
          packet,
          activeEpochs: this.svc.listEpochs('ACTIVE'),
        },
      })),
    );
  }
}
