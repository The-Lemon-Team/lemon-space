import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { GrantAchievementInput } from '@lemon/space-sdk';
import { AchievementsService } from './achievements.service';

@Controller('space')
export class AchievementsController {
  constructor(@Inject(AchievementsService) private readonly achievements: AchievementsService) {}

  @Get('achievements/grants')
  listGrants(
    @Query('actorId') actorId?: string,
    @Query('epochId') epochId?: string,
    @Query('project') project?: string,
    @Query('towerElement') towerElement?: string,
    @Query('code') code?: string,
    @Query('limit') limit?: string,
  ) {
    return {
      definitions: this.achievements.listDefinitions({ epochId, project, towerElement }),
      grants: this.achievements.listGrants({
        actorId,
        epochId,
        project,
        towerElement,
        code,
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Post('achievements/grant')
  grantAchievement(@Body() body: GrantAchievementInput) {
    return this.achievements.grantAchievement(body);
  }

  @Get('heroes/:actorId/achievements')
  getHeroAchievements(
    @Param('actorId') actorId: string,
    @Query('epochId') epochId?: string,
  ) {
    return this.achievements.getHeroAchievements(actorId, { epochId });
  }
}
