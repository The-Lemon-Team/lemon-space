import { join } from 'node:path';
import { Module, OnModuleDestroy, Inject } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { JsonlJournal } from '../journal/journal';
import { createSpace, Space } from '../kernel/create-space';
import { ensureSeeded } from '../kernel/seed';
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
  controllers: [SpaceController],
  providers: [
    {
      provide: SPACE_TOKEN,
      useFactory: () => buildDefaultSpace(),
    },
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
