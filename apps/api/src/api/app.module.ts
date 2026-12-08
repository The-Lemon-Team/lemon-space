import { join } from 'node:path';
import { Inject, Module, OnModuleDestroy } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { JsonlJournal } from '../journal/journal';
import { createSpace, Space } from '../kernel/create-space';
import { ensureSeeded } from '../kernel/seed';
import { TowersAggregatorService } from '../towers/towers-aggregator.service';
import { TowersSeasonsService } from '../towers/towers-seasons.service';
import { TowersUpstreamClient } from '../towers/towers-upstream.client';
import { TowersController } from '../towers/towers.controller';
import { IdeaMapController } from '../idea-map/idea-map.controller';
import { IdeaMapService } from '../idea-map/idea-map.service';
import { DomainExceptionFilter } from './domain-exception.filter';
import { SPACE_TOKEN, SpaceController } from './space.controller';

export function buildDefaultSpace(): Space {
  const journalPath = process.env.SPACE_JOURNAL_PATH ?? join(process.cwd(), 'data', 'world.jsonl');
  const space = createSpace({
    journal: new JsonlJournal(journalPath),
  });
  ensureSeeded(space.service);
  return space;
}

@Module({
  controllers: [SpaceController, TowersController, IdeaMapController],
  providers: [
    {
      provide: SPACE_TOKEN,
      useFactory: () => buildDefaultSpace(),
    },
    {
      provide: TowersUpstreamClient,
      useFactory: () => new TowersUpstreamClient(),
    },
    {
      provide: TowersSeasonsService,
      useFactory: () => new TowersSeasonsService(),
    },
    TowersAggregatorService,
    IdeaMapService,
    {
      provide: APP_FILTER,
      useClass: DomainExceptionFilter,
    },
  ],
})
export class AppModule implements OnModuleDestroy {
  constructor(@Inject(SPACE_TOKEN) private readonly space: Space) {}

  onModuleDestroy(): void {
    this.space.kernel.stop();
  }
}
