import { Body, Controller, Delete, Get, Inject, Param, Post, Query } from '@nestjs/common';
import type { IssuePathRewardInput, UpsertHeroZoneInput } from '@lemon/space-sdk';
import { HeroicPathService } from './heroic-path.service';

@Controller('space')
export class HeroicPathController {
  constructor(@Inject(HeroicPathService) private readonly heroicPath: HeroicPathService) {}

  @Get('heroes/presence')
  getSpacePresenceMap(
    @Query('zoneId') zoneId?: string,
    @Query('towerElement') towerElement?: string,
    @Query('epochId') epochId?: string,
    @Query('includeTest') includeTest?: string,
  ) {
    return this.heroicPath.getSpacePresenceMap({
      zoneId,
      towerElement,
      epochId,
      includeTest: includeTest === 'true',
    });
  }

  @Get('heroes/levels')
  listHeroLevels(@Query('includeTest') includeTest?: string) {
    return this.heroicPath.listHeroLevels({ includeTest: includeTest === 'true' });
  }

  @Get('heroes/:actorId/path')
  getHeroPath(
    @Param('actorId') actorId: string,
    @Query('epochId') epochId?: string,
    @Query('includeTest') includeTest?: string,
  ) {
    return this.heroicPath.getHeroPath(actorId, {
      epochId,
      includeTest: includeTest === 'true',
    });
  }

  @Get('heroes/:actorId/progression')
  getHeroProgression(
    @Param('actorId') actorId: string,
    @Query('limit') limit?: string,
    @Query('includeTest') includeTest?: string,
  ) {
    return this.heroicPath.getHeroProgression(actorId, {
      limit: limit ? Number(limit) : undefined,
      includeTest: includeTest === 'true',
    });
  }

  @Get('heroes/:actorId/zones')
  listHeroZones(
    @Param('actorId') actorId: string,
    @Query('includeTest') includeTest?: string,
  ) {
    return this.heroicPath.listHeroZones(actorId, {
      includeTest: includeTest === 'true',
    });
  }

  @Post('heroes/:actorId/zones')
  upsertHeroZone(@Param('actorId') actorId: string, @Body() body: UpsertHeroZoneInput) {
    return this.heroicPath.upsertHeroZone(actorId, body);
  }

  @Delete('heroes/:actorId/zones/:zoneId')
  leaveHeroZone(@Param('actorId') actorId: string, @Param('zoneId') zoneId: string) {
    return this.heroicPath.leaveHeroZone(actorId, zoneId);
  }

  @Post('heroes/:actorId/retire')
  retireHero(@Param('actorId') actorId: string, @Body() body?: { reason?: string }) {
    return this.heroicPath.retireHero(actorId, body?.reason);
  }

  @Post('heroes/:actorId/restore')
  restoreHero(@Param('actorId') actorId: string) {
    return this.heroicPath.restoreHero(actorId);
  }

  @Post('heroes/:actorId/purge')
  purgeHero(@Param('actorId') actorId: string, @Body() body?: { reason?: string }) {
    return this.heroicPath.purgeHero(actorId, body?.reason);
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
  async issuePathReward(
    @Body() body: IssuePathRewardInput & { verifyEconomyTx?: boolean },
    @Query('verifyEconomyTx') verifyQuery?: string,
  ) {
    const shouldVerify = body?.verifyEconomyTx === true || verifyQuery === 'true';
    if (shouldVerify) {
      await this.heroicPath.verifyEconomyTxRefs(body.economyTxRefs ?? []);
    }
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
