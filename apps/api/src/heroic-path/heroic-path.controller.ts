import { Body, Controller, Delete, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { IssuePathRewardInput, UpsertHeroZoneInput } from '@lemon/space-sdk';
import { HeroicPathService } from './heroic-path.service';

@Controller('space')
export class HeroicPathController {
  constructor(@Inject(HeroicPathService) private readonly heroicPath: HeroicPathService) {}

  @Get('heroes/:actorId/path')
  getHeroPath(
    @Param('actorId') actorId: string,
    @Query('epochId') epochId?: string,
  ) {
    return this.heroicPath.getHeroPath(actorId, { epochId });
  }

  @Get('heroes/:actorId/progression')
  getHeroProgression(
    @Param('actorId') actorId: string,
    @Query('limit') limit?: string,
  ) {
    return this.heroicPath.getHeroProgression(actorId, {
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Get('heroes/:actorId/zones')
  listHeroZones(@Param('actorId') actorId: string) {
    return this.heroicPath.listHeroZones(actorId);
  }

  @Post('heroes/:actorId/zones')
  upsertHeroZone(@Param('actorId') actorId: string, @Body() body: UpsertHeroZoneInput) {
    return this.heroicPath.upsertHeroZone(actorId, body);
  }

  @Delete('heroes/:actorId/zones/:zoneId')
  leaveHeroZone(@Param('actorId') actorId: string, @Param('zoneId') zoneId: string) {
    return this.heroicPath.leaveHeroZone(actorId, zoneId);
  }

  @Get('rewards')
  listRewards(
    @Query('actorId') actorId?: string,
    @Query('zoneId') zoneId?: string,
    @Query('pointId') pointId?: string,
    @Query('epochId') epochId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.heroicPath.listRewards({
      actorId,
      zoneId,
      pointId,
      epochId,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post('rewards')
  issuePathReward(@Body() body: IssuePathRewardInput) {
    return this.heroicPath.issuePathReward(body);
  }

  @Post('heroic-path/waypoints/:waypointId/participants')
  setWaypointParticipant(
    @Param('waypointId') waypointId: string,
    @Body() body: { actorId: string; action?: 'JOIN' | 'LEAVE' },
  ) {
    return this.heroicPath.setWaypointParticipant(waypointId, body.actorId, body.action ?? 'JOIN');
  }
}
