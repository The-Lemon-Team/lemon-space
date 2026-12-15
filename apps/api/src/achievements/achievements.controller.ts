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
    @Query('includeTest') includeTest?: string,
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
        includeTest: includeTest === 'true',
        limit: limit ? Number(limit) : undefined,
      }),
    };
  }

  @Post('achievements/grant')
  grantAchievement(@Body() body: GrantAchievementInput) {
    return this.achievements.grantAchievement(body);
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

  @Get('heroes/:actorId/achievements')
  getHeroAchievements(
    @Param('actorId') actorId: string,
    @Query('epochId') epochId?: string,
    @Query('includeTest') includeTest?: string,
  ) {
    return this.achievements.getHeroAchievements(actorId, {
      epochId,
      includeTest: includeTest === 'true',
    });
  }
}
