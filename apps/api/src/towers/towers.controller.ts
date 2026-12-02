import { Body, Controller, Get, Inject, MessageEvent, Param, Patch, Post, Query, Sse } from '@nestjs/common';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { TowersAggregatorService } from './towers-aggregator.service';

@Controller('space/towers')
export class TowersController {
  constructor(
    @Inject(TowersAggregatorService) private readonly aggregator: TowersAggregatorService,
  ) {}

  @Get()
  listTowers() {
    return this.aggregator.listCatalog();
  }

  @Get('market')
  getMarketOverview(@Query('realm') realm?: 'live' | 'sandbox') {
    return this.aggregator.getMarketOverview(realm);
  }

  @Post('market/lots')
  createMarketLot(@Body() body: Record<string, any>) {
    return this.aggregator.createMarketLot(body);
  }

  @Post('market/lots/:lotId/purchase')
  purchaseMarketLot(@Param('lotId') lotId: string, @Body() body: Record<string, any>) {
    return this.aggregator.purchaseMarketLot(lotId, body);
  }

  @Get(':tower/workspace')
  getTowerWorkspace(
    @Param('tower') tower: string,
    @Query('realm') realm?: 'live' | 'sandbox',
    @Query('feedLimit') feedLimit?: string,
  ) {
    return this.aggregator.getTowerWorkspace(tower, {
      realm,
      feedLimit: feedLimit ? Number(feedLimit) : undefined,
    });
  }

  @Post(':tower/open-tasks')
  createOpenTask(
    @Param('tower') tower: string,
    @Body()
    body: {
      title?: string;
      description?: string;
      priority?: string;
      rewardAmount?: number;
      currency?: string;
      tags?: string[];
      reporterActorId?: string;
    },
  ) {
    return this.aggregator.createOpenTask(tower, body);
  }

  @Post(':tower/open-tasks/:taskId/join')
  joinOpenTask(
    @Param('tower') tower: string,
    @Param('taskId') taskId: string,
    @Body()
    body: {
      actorId?: string;
      accountId?: string;
      displayName?: string;
      source?: 'TASKS' | 'ECONOMY' | 'SPACE_KERNEL';
    },
  ) {
    return this.aggregator.joinOpenTask(tower, taskId, body);
  }

  @Patch(':tower/tasks/:taskId')
  updateTask(
    @Param('tower') tower: string,
    @Param('taskId') taskId: string,
    @Body() body: Record<string, any>,
  ) {
    return this.aggregator.updateBoardTask(tower, taskId, body);
  }

  @Post(':tower/tasks/:taskId/todos/:todoId/toggle')
  toggleTodo(
    @Param('tower') tower: string,
    @Param('taskId') taskId: string,
    @Param('todoId') todoId: string,
    @Body() body?: { completedBy?: string },
  ) {
    return this.aggregator.toggleBoardTaskTodo(tower, taskId, todoId, body?.completedBy);
  }

  @Post(':tower/tasks/:taskId/comments')
  addComment(
    @Param('tower') tower: string,
    @Param('taskId') taskId: string,
    @Body() body: Record<string, any>,
  ) {
    return this.aggregator.addBoardTaskComment(tower, taskId, body);
  }

  @Post(':tower/timeline-notes')
  postTimelineNote(
    @Param('tower') tower: string,
    @Body() body: { text?: string; title?: string; actorId?: string; tags?: string[]; type?: string },
  ) {
    return this.aggregator.postTimelineNote(tower, body);
  }

  @Get(':tower/feed')
  getFeedHistory(
    @Param('tower') tower: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.aggregator.getFeedHistory(
      tower,
      limit ? Number(limit) : 25,
      offset ? Number(offset) : 0,
      refresh === 'true' || refresh === '1',
    );
  }

  @Post(':tower/feed/sync')
  syncFeedHistory(@Param('tower') tower: string) {
    return this.aggregator.syncFeedHistory(tower);
  }

  @Post(':tower/transactions')
  recordTransaction(@Param('tower') tower: string, @Body() body: Record<string, any>) {
    return this.aggregator.recordTowerTransaction(tower, body);
  }

  @Sse(':tower/stream')
  streamTower(@Param('tower') tower: string): Observable<MessageEvent> {
    return this.aggregator.streamForTower(tower).pipe(
      map((ev) => ({
        type: ev.event,
        data: ev,
      })),
    );
  }
}
