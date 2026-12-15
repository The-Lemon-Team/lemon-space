import { join } from 'node:path';
import { Inject, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Subscription } from 'rxjs';
import { AchievementsController } from '../achievements/achievements.controller';
import { AchievementsService } from '../achievements/achievements.service';
import { SpaceNatsBridgeService } from '../bus/space-nats.service';
import { DatabaseService } from '../database/database.service';
import { EpochRepository } from '../database/epoch.repository';
import { GodModeController } from '../godmode/godmode.controller';
import { GodModeService } from '../godmode/godmode.service';
import { HeroicPathController } from '../heroic-path/heroic-path.controller';
import { HeroicPathService } from '../heroic-path/heroic-path.service';
import { IdeaMapController } from '../idea-map/idea-map.controller';
import { IdeaMapService } from '../idea-map/idea-map.service';
import { JsonlJournal } from '../journal/journal';
import { PostgresJournal } from '../journal/postgres-journal';
import { createSpace, Space } from '../kernel/create-space';
import { ensureSeeded } from '../kernel/seed';
import { TowersAggregatorService } from '../towers/towers-aggregator.service';
import { TowersSeasonsService } from '../towers/towers-seasons.service';
import { TowersUpstreamClient } from '../towers/towers-upstream.client';
import { TowersController } from '../towers/towers.controller';
import { DomainExceptionFilter } from './domain-exception.filter';
import { SPACE_TOKEN, SpaceController } from './space.controller';

export const SPACE_RUNTIME_TOKEN = Symbol('SPACE_RUNTIME_TOKEN');

export interface SpaceRuntime {
  space: Space;
  journal: PostgresJournal | JsonlJournal;
  projectionSub: Subscription | null;
}

export function buildDefaultSpace(): Space {
  const journalPath = process.env.SPACE_JOURNAL_PATH ?? join(process.cwd(), 'data', 'world.jsonl');
  const space = createSpace({
    journal: new JsonlJournal(journalPath),
  });
  ensureSeeded(space.service);
  return space;
}

export async function buildPersistentSpace(
  db: DatabaseService,
  epochRepo: EpochRepository,
  natsBridge: SpaceNatsBridgeService,
): Promise<SpaceRuntime> {
  const journalPath = process.env.SPACE_JOURNAL_PATH ?? join(process.cwd(), 'data', 'world.jsonl');
  const journal = new PostgresJournal(db, { fallbackJsonlPath: journalPath });
  await journal.hydrate();

  const space = createSpace({ journal });
  ensureSeeded(space.service);
  await journal.flush();

  if (epochRepo.isReady) {
    await epochRepo.syncWorldSnapshot(space.kernel.world);
  }

  const projectionSub = space.kernel.bus.events$().subscribe((ev) => {
    epochRepo.projectDomainEvent(ev, space.kernel.world);
  });

  await natsBridge.attachAndConnect(space);

  return { space, journal, projectionSub };
}

@Module({
  controllers: [
    SpaceController,
    TowersController,
    IdeaMapController,
    AchievementsController,
    HeroicPathController,
    GodModeController,
  ],
  providers: [
    {
      provide: DatabaseService,
      useFactory: () => new DatabaseService(),
    },
    EpochRepository,
    {
      provide: SpaceNatsBridgeService,
      inject: [DatabaseService],
      useFactory: (db: DatabaseService) => new SpaceNatsBridgeService(db),
    },
    {
      provide: SPACE_RUNTIME_TOKEN,
      inject: [DatabaseService, EpochRepository, SpaceNatsBridgeService],
      useFactory: (
        db: DatabaseService,
        epochRepo: EpochRepository,
        natsBridge: SpaceNatsBridgeService,
      ) => buildPersistentSpace(db, epochRepo, natsBridge),
    },
    {
      provide: SPACE_TOKEN,
      inject: [SPACE_RUNTIME_TOKEN],
      useFactory: (runtime: SpaceRuntime) => runtime.space,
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
    AchievementsService,
    HeroicPathService,
    GodModeService,
    {
      provide: APP_FILTER,
      useClass: DomainExceptionFilter,
    },
  ],
})
export class AppModule implements OnModuleInit, OnModuleDestroy {
  constructor(
    @Inject(SPACE_RUNTIME_TOKEN) private readonly runtime: SpaceRuntime,
    @Inject(EpochRepository) private readonly epochRepo: EpochRepository,
    @Inject(SpaceNatsBridgeService) private readonly natsBridge: SpaceNatsBridgeService,
    @Inject(HeroicPathService) private readonly heroicPath: HeroicPathService,
  ) {}

  onModuleInit(): void {
    this.natsBridge.setExternalEventHandler((envelope) => {
      this.heroicPath.handleExternalBusEvent(envelope);
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.runtime.projectionSub?.unsubscribe();
    this.runtime.space.kernel.stop();
    if (this.runtime.journal instanceof PostgresJournal) {
      await this.runtime.journal.flush();
    }
    await this.epochRepo.flush();
  }
}
