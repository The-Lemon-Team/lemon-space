import 'reflect-metadata';
import { connect, JSONCodec } from 'nats';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPersistentSpace } from '../src/api/app.module';
import { buildSpaceEnvelope, resolveSpaceNatsRoute, SpaceNatsBridgeService } from '../src/bus/space-nats.service';
import { DatabaseService } from '../src/database/database.service';
import { EpochRepository } from '../src/database/epoch.repository';
import { DomainEvent } from '../src/domain/events';
import { PostgresJournal } from '../src/journal/postgres-journal';
import { createSpace } from '../src/kernel/create-space';

const ADMIN_PG_URL =
  process.env.TEST_PG_ADMIN_URL ?? 'postgresql://lemon:lemon_dev_password@127.0.0.1:5448/postgres';
const TEST_DB_NAME = 'lemon_space_test';
const TEST_PG_URL =
  process.env.TEST_DATABASE_URL ??
  `postgresql://lemon:lemon_dev_password@127.0.0.1:5448/${TEST_DB_NAME}`;
const TEST_NATS_URL = process.env.TEST_NATS_URL ?? 'nats://127.0.0.1:4222';

async function isPostgresAvailable(): Promise<boolean> {
  const pool = new Pool({ connectionString: ADMIN_PG_URL, connectionTimeoutMillis: 1500 });
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end().catch(() => undefined);
  }
}

async function isNatsAvailable(): Promise<boolean> {
  try {
    const nc = await connect({ servers: TEST_NATS_URL, timeout: 1500, maxReconnectAttempts: 0 });
    await nc.close();
    return true;
  } catch {
    return false;
  }
}

describe('Space NATS routing & envelope mapping (unit)', () => {
  it('maps epoch, achievement, tower, and waypoint events to canonical lemon.lemon-space topics', () => {
    const epochCreated: DomainEvent<'EPOCH_CREATED'> = {
      seq: 10,
      at: Date.UTC(2026, 11, 12, 10, 0, 0),
      type: 'EPOCH_CREATED',
      data: {
        epoch: {
          id: 'epoch-neon-db',
          slug: 'neon-db',
          hashtag: 'neon-db',
          title: 'Эпоха Баз Данных',
          description: 'PostgreSQL + NATS',
          emoji: '🐘',
          startsAt: Date.UTC(2026, 11, 12, 10, 0, 0),
          endsAt: null,
          status: 'ACTIVE',
          priority: 15,
          themes: ['cyberpunk', 'cosmos'],
          palette: { primary: '#22d3ee', secondary: '#ec4899', accent: '#a855f7', glow: 'rgba(34,211,238,0.3)' },
          tags: ['neon-db', 'postgres'],
          announcement: 'Postgres live!',
          createdBy: 'master',
          createdAt: Date.UTC(2026, 11, 12, 10, 0, 0),
          updatedAt: Date.UTC(2026, 11, 12, 10, 0, 0),
        },
      },
    };

    const env = buildSpaceEnvelope(epochCreated, ['epoch-cyberpunk']);
    expect(env.topic).toBe('lemon.lemon-space.epoch.created');
    expect(env.domain).toBe('epoch');
    expect(env.event).toBe('created');
    expect(env.projectSlug).toBe('lemon-space');
    expect(env.dedupKey).toBe('lemon-space:EPOCH_CREATED:10');
    expect(env.epochIds).toContain('epoch-neon-db');
    expect(env.epochIds).toContain('epoch-cyberpunk');
    expect(env.tags).toContain('neon-db');
    expect(env.tags).toContain('cyberpunk');

    expect(
      resolveSpaceNatsRoute({
        seq: 11,
        at: 1,
        type: 'EPOCH_ACTIVATED',
        data: { epochId: 'epoch-neon-db' },
      }),
    ).toEqual({ domain: 'epoch', event: 'activated' });

    expect(
      resolveSpaceNatsRoute({
        seq: 12,
        at: 1,
        type: 'PARTICIPANT_JOINED',
        data: { baseId: 'b1', characterId: 'c1', source: 'HIRED' },
      }),
    ).toEqual({ domain: 'tower', event: 'joined' });
  });
});

describe('PostgreSQL + NATS live integration (lemon_space_test)', () => {
  let pgReady = false;
  let natsReady = false;

  beforeAll(async () => {
    pgReady = await isPostgresAvailable();
    natsReady = await isNatsAvailable();

    if (pgReady) {
      const admin = new Pool({ connectionString: ADMIN_PG_URL });
      try {
        const exists = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [TEST_DB_NAME]);
        if (exists.rowCount === 0) {
          await admin.query(`CREATE DATABASE ${TEST_DB_NAME}`);
        }
      } finally {
        await admin.end();
      }

      const testPool = new Pool({ connectionString: TEST_PG_URL });
      try {
        await testPool.query(`
          DROP TABLE IF EXISTS
            space_epoch_chronicle_links,
            space_epoch_chronicle_entries,
            space_epoch_participants,
            space_achievement_defs,
            space_issued_achievements,
            space_bus_events,
            space_epochs,
            space_events
          CASCADE;
        `);
      } finally {
        await testPool.end();
      }
    }
  });

  afterAll(async () => {
    if (pgReady) {
      const testPool = new Pool({ connectionString: TEST_PG_URL });
      try {
        await testPool.query(`
          DROP TABLE IF EXISTS
            space_epoch_chronicle_links,
            space_epoch_chronicle_entries,
            space_epoch_participants,
            space_achievement_defs,
            space_issued_achievements,
            space_bus_events,
            space_epochs,
            space_events
          CASCADE;
        `);
      } finally {
        await testPool.end();
      }
    }
  });

  it('persists epochs, participants, chronicle links, and survives full restart on PostgreSQL', async () => {
    if (!pgReady) {
      return;
    }

    const db = new DatabaseService(TEST_PG_URL);
    const repo = new EpochRepository(db);
    const natsBridge = new SpaceNatsBridgeService(db, {
      natsUrl: natsReady ? TEST_NATS_URL : undefined,
      driver: natsReady ? 'nats' : 'memory',
      subscribeTopics: ['lemon.lemon-heroes.>'],
    });

    const prevJournalPath = process.env.SPACE_JOURNAL_PATH;
    process.env.SPACE_JOURNAL_PATH = '/tmp/nonexistent-lemon-space-test.jsonl';

    try {
      const runtime = await buildPersistentSpace(db, repo, natsBridge);
      expect(db.isConnected).toBe(true);
      expect(runtime.journal instanceof PostgresJournal && runtime.journal.driver === 'postgres').toBe(true);

      // Seeded epochs should already exist in PostgreSQL `space_epochs`
      const seededEpochs = await repo.findAllEpochs();
      expect(seededEpochs.some((e) => e.id === 'epoch-cyberpunk')).toBe(true);
      expect(seededEpochs.some((e) => e.id === 'epoch-new-year-2026')).toBe(true);

      // Listen on live NATS for epoch events if NATS is running
      const receivedNats: Array<{ subject: string; data: any }> = [];
      let extNats: Awaited<ReturnType<typeof connect>> | null = null;
      const codec = JSONCodec<Record<string, unknown>>();
      if (natsReady) {
        extNats = await connect({ servers: TEST_NATS_URL, timeout: 2500 });
        const sub = extNats.subscribe('lemon.lemon-space.epoch.>');
        void (async () => {
          for await (const msg of sub) {
            receivedNats.push({ subject: msg.subject, data: codec.decode(msg.data) });
          }
        })();
      }

      // Create custom epoch + feed entry + featured participant + end epoch
      const created = runtime.space.service.createEpoch({
        id: 'epoch-pg-nats-2026',
        slug: 'pg-nats-2026',
        hashtag: 'pg-nats-2026',
        title: 'Эпоха Postgres & NATS',
        description: 'Персистентная шина Lemon Space',
        emoji: '🐘',
        themes: ['cyberpunk', 'cosmos'],
        priority: 50,
      });

      runtime.space.service.addEpochFeedEntry(created.id, {
        title: 'Поднята отдельная БД lemon_space_db',
        summary: 'Все эпохи теперь хранятся в PostgreSQL',
        authorName: 'Командор Лимон',
        scope: 'EPOCH',
      });

      runtime.space.service.addEpochParticipant(created.id, {
        name: 'Архитектор Шины',
        emoji: '⚡',
        role: 'Backend',
        note: 'Подключил Postgres + NATS',
      });

      runtime.space.service.endEpoch(created.id, 'MIGRATION_VERIFIED');

      if (runtime.journal instanceof PostgresJournal) {
        await runtime.journal.flush();
      }
      await repo.flush();
      await natsBridge.flush();

      // Verify relational PostgreSQL epoch tables directly
      const storedEpoch = await repo.findEpochByIdOrSlug('pg-nats-2026');
      expect(storedEpoch).not.toBeNull();
      expect(storedEpoch?.id).toBe('epoch-pg-nats-2026');
      expect(storedEpoch?.status).toBe('ENDED');
      expect(storedEpoch?.themes).toEqual(['cyberpunk', 'cosmos']);

      const storedParticipants = await repo.findEpochParticipants(created.id);
      expect(storedParticipants.some((p) => p.name === 'Архитектор Шины' && p.featured)).toBe(true);

      const storedChronicle = await repo.findEpochChronicle(created.id);
      expect(storedChronicle.some((c) => c.title.includes('lemon_space_db'))).toBe(true);

      const counts = await repo.getCounts();
      expect(counts.events).toBeGreaterThan(20);
      expect(counts.epochs).toBeGreaterThanOrEqual(3);
      expect(counts.participants).toBeGreaterThanOrEqual(1);
      expect(counts.busEvents).toBeGreaterThanOrEqual(4);

      // Verify NATS outbound + inbound if NATS is running
      if (natsReady && extNats) {
        // Give NATS a brief moment to deliver queued packets
        await new Promise((r) => setTimeout(r, 150));
        expect(receivedNats.some((m) => m.subject === 'lemon.lemon-space.epoch.created')).toBe(true);
        expect(receivedNats.some((m) => m.subject === 'lemon.lemon-space.epoch.ended')).toBe(true);

        // Publish inbound event from lemon-heroes → should land in Space Chronicle
        extNats.publish(
          'lemon.lemon-heroes.card.minted',
          codec.encode({
            eventId: 'hev-test-1',
            projectSlug: 'lemon-heroes',
            domain: 'card',
            event: 'minted',
            sourceApp: 'lemon-heroes',
            tags: ['cyberpunk', 'pg-nats-2026'],
            payload: {
              title: 'Карточка героя из NATS',
              summary: 'Пришла по шине NATS из lemon-heroes #pg-nats-2026',
            },
          }),
        );
        await extNats.flush();
        await new Promise((r) => setTimeout(r, 200));
        if (runtime.journal instanceof PostgresJournal) {
          await runtime.journal.flush();
        }
        await repo.flush();

        expect(natsBridge.status().receivedCount).toBeGreaterThanOrEqual(1);
        expect(
          runtime.space.kernel.world.chronicle.some((c) => c.sourceProject === 'lemon-heroes'),
        ).toBe(true);

        await extNats.close();
      }

      // Clean shutdown of runtime #1
      runtime.projectionSub?.unsubscribe();
      runtime.space.kernel.stop();
      await natsBridge.onModuleDestroy();

      // Restart simulation: brand-new PostgresJournal + SpaceKernel reading from the same DB
      const journal2 = new PostgresJournal(db);
      await journal2.hydrate();
      const space2 = createSpace({ journal: journal2, config: { tickMs: 0 } });

      const restoredEpoch = space2.kernel.world.epochs.get('epoch-pg-nats-2026');
      expect(restoredEpoch).toBeTruthy();
      expect(restoredEpoch?.title).toBe('Эпоха Postgres & NATS');
      expect(restoredEpoch?.status).toBe('ENDED');
      const restoredView = space2.service.epochView('epoch-pg-nats-2026');
      expect(restoredView.participants.some((p) => p.name === 'Архитектор Шины')).toBe(true);
      expect(restoredView.feed.some((f) => f.title.includes('lemon_space_db'))).toBe(true);

      space2.kernel.stop();
      await db.onModuleDestroy();
    } finally {
      if (prevJournalPath === undefined) delete process.env.SPACE_JOURNAL_PATH;
      else process.env.SPACE_JOURNAL_PATH = prevJournalPath;
    }
  });
});
