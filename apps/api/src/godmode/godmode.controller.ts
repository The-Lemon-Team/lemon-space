import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { AchievementsService } from '../achievements/achievements.service';
import { GodModeService, GodModeSimulateTasksInput, GodModeXpInput } from './godmode.service';

@Controller('space/godmode')
export class GodModeController {
  constructor(
    @Inject(GodModeService) private readonly godmode: GodModeService,
    @Inject(AchievementsService) private readonly achievements: AchievementsService,
  ) {}

  @Get('sessions')
  listSessions() {
    return this.godmode.listTestSessions();
  }

  @Post('xp')
  adjustXp(@Body() body: GodModeXpInput) {
    return this.godmode.adjustHeroXp(body);
  }

  @Post('place')
  placeHero(
    @Body()
    body: {
      actorId: string;
      stationId: string;
      role?: string;
      currentWorkSummary?: string;
      towerElement?: string | null;
      moveMode?: 'add' | 'teleport';
      isTest?: boolean;
      testSessionId?: string | null;
    },
  ) {
    return this.godmode.placeHero(body);
  }

  @Post('simulate-tasks')
  simulateTasks(@Body() body: GodModeSimulateTasksInput) {
    return this.godmode.simulateStationTasks(body);
  }

  @Post('achievements/revoke')
  revokeAchievement(
    @Body()
    body: {
      grantId?: string;
      actorId?: string;
      code?: string;
      reason?: string;
      revokedBy?: string;
    },
  ) {
    return this.achievements.revokeAchievement(body);
  }

  @Post('sessions/:sessionId/rollback')
  rollbackSession(
    @Param('sessionId') sessionId: string,
    @Body() body?: { reason?: string; revertedBy?: string },
  ) {
    return this.godmode.rollbackTestSession(sessionId, body?.reason, body?.revertedBy);
  }
}
