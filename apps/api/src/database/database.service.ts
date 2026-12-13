import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';

export interface DatabaseStatus {
  driver: 'postgres' | 'offline';
  connected: boolean;
  databaseName: string;
  schemaReady: boolean;
  lastError?: string;
}

export const DEFAULT_SPACE_DATABASE_URL =
  'postgresql://lemon:lemon_dev_password@127.0.0.1:5448/lemon_space_db';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  public readonly pool: Pool | null;
  public readonly databaseUrl: string;
  public readonly databaseName: string;
  private schemaReady = false;
  private connected = false;
  private lastError?: string;

  constructor(@Optional() databaseUrl?: string) {
    const storageDriver = (process.env.SPACE_STORAGE_DRIVER || 'auto').trim().toLowerCase();
    const resolvedUrl = (databaseUrl ?? process.env.DATABASE_URL ?? DEFAULT_SPACE_DATABASE_URL).trim();
    this.databaseUrl = resolvedUrl;
    this.databaseName = resolvedUrl.split('/').pop()?.split('?')[0] || 'lemon_space_db';

    if (storageDriver === 'jsonl' || storageDriver === 'memory' || !resolvedUrl) {
      this.pool = null;
      return;
    }

    this.pool = new Pool({
      connectionString: resolvedUrl,
      max: Number(process.env.PG_POOL_MAX ?? 12),
      connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS ?? 3000),
      idleTimeoutMillis: 30_000,
    });

    this.pool.on('error', (err) => {
      this.lastError = err.message;
      this.logger.warn(`PostgreSQL pool error: ${err.message}`);
    });
  }

  get isConnected(): boolean {
    return this.connected && this.pool !== null;
  }

  get isSchemaReady(): boolean {
    return this.schemaReady;
  }

  status(): DatabaseStatus {
    return {
      driver: this.isConnected ? 'postgres' : 'offline',
      connected: this.isConnected,
      databaseName: this.databaseName,
      schemaReady: this.schemaReady,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  async query<T extends QueryResultRow = any>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
    if (!this.pool) {
      throw new Error('PostgreSQL pool is disabled');
    }
    return this.pool.query<T>(sql, params);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!this.pool) {
      throw new Error('PostgreSQL pool is disabled');
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end().catch(() => undefined);
      this.connected = false;
    }
  }

  async ensureSchema(): Promise<boolean> {
    if (!this.pool) return false;
    if (this.schemaReady && this.connected) return true;

    try {
      await this.pool.query('SELECT 1');
      this.connected = true;
      this.lastError = undefined;
    } catch (err) {
      this.connected = false;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.logger.warn(`PostgreSQL unavailable (${this.databaseName}): ${this.lastError}`);
      return false;
    }

    await this.pool.query(`
      DO $$ BEGIN
        CREATE TYPE "EpochStatus" AS ENUM ('SCHEDULED', 'ACTIVE', 'ENDED');
      EXCEPTION WHEN duplicate_object THEN null; END $$;

      DO $$ BEGIN
        CREATE TYPE "AchievementRarity" AS ENUM ('COMMON', 'RARE', 'EPIC', 'LEGENDARY');
      EXCEPTION WHEN duplicate_object THEN null; END $$;
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS space_events (
        seq BIGINT PRIMARY KEY,
        at_ms BIGINT NOT NULL,
        type TEXT NOT NULL,
        category TEXT NOT NULL,
        base_id TEXT,
        data JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_events_type_seq ON space_events(type, seq);
      CREATE INDEX IF NOT EXISTS idx_space_events_category_seq ON space_events(category, seq);
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS space_epochs (
        id TEXT PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        hashtag TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        emoji TEXT NOT NULL DEFAULT '🌌',
        status "EpochStatus" NOT NULL DEFAULT 'ACTIVE',
        priority INTEGER NOT NULL DEFAULT 10,
        starts_at_ms BIGINT NOT NULL,
        ends_at_ms BIGINT,
        themes TEXT[] NOT NULL DEFAULT '{}'::text[],
        palette JSONB NOT NULL DEFAULT '{}'::jsonb,
        tags TEXT[] NOT NULL DEFAULT '{}'::text[],
        announcement TEXT NOT NULL DEFAULT '',
        end_reason TEXT,
        created_by TEXT NOT NULL DEFAULT 'master',
        created_at_ms BIGINT NOT NULL,
        updated_at_ms BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_epochs_status_priority
        ON space_epochs(status, priority DESC, starts_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_space_epochs_hashtag
        ON space_epochs(hashtag);

      CREATE TABLE IF NOT EXISTS space_epoch_participants (
        id TEXT PRIMARY KEY,
        epoch_id TEXT NOT NULL REFERENCES space_epochs(id) ON DELETE CASCADE,
        actor_key TEXT NOT NULL,
        character_id TEXT,
        player_id TEXT,
        actor_id TEXT,
        name TEXT NOT NULL,
        emoji TEXT NOT NULL DEFAULT '✨',
        role TEXT,
        note TEXT,
        featured BOOLEAN NOT NULL DEFAULT TRUE,
        added_at_ms BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (epoch_id, actor_key)
      );
      CREATE INDEX IF NOT EXISTS idx_space_epoch_participants_epoch
        ON space_epoch_participants(epoch_id);
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS space_epoch_chronicle_entries (
        id TEXT PRIMARY KEY,
        seq BIGINT NOT NULL,
        at_ms BIGINT NOT NULL,
        source_project TEXT NOT NULL DEFAULT 'lemon-space',
        category TEXT NOT NULL,
        event_type TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        actor_player_id TEXT,
        actor_character_id TEXT,
        actor_id TEXT,
        actor_name TEXT,
        base_id TEXT,
        station_id TEXT,
        epoch_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
        tags TEXT[] NOT NULL DEFAULT '{}'::text[],
        meta JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_seq
        ON space_epoch_chronicle_entries(seq DESC);
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_project_seq
        ON space_epoch_chronicle_entries(source_project, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_category_seq
        ON space_epoch_chronicle_entries(category, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_epoch_ids
        ON space_epoch_chronicle_entries USING GIN (epoch_ids);
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_tags
        ON space_epoch_chronicle_entries USING GIN (tags);

      CREATE TABLE IF NOT EXISTS space_epoch_chronicle_links (
        epoch_id TEXT NOT NULL REFERENCES space_epochs(id) ON DELETE CASCADE,
        entry_id TEXT NOT NULL REFERENCES space_epoch_chronicle_entries(id) ON DELETE CASCADE,
        attached_by_hashtag BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (epoch_id, entry_id)
      );
      CREATE INDEX IF NOT EXISTS idx_space_chronicle_links_entry
        ON space_epoch_chronicle_links(entry_id);
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS space_achievement_defs (
        id TEXT PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '🏅',
        rarity "AchievementRarity" NOT NULL DEFAULT 'COMMON',
        points INTEGER NOT NULL DEFAULT 10,
        epoch_id TEXT REFERENCES space_epochs(id) ON DELETE SET NULL,
        project TEXT NOT NULL DEFAULT 'lemon-space',
        created_at_ms BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_achievement_defs_epoch
        ON space_achievement_defs(epoch_id);

      CREATE TABLE IF NOT EXISTS space_issued_achievements (
        id TEXT PRIMARY KEY,
        achievement_id TEXT,
        code TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        icon TEXT NOT NULL DEFAULT '🏅',
        rarity "AchievementRarity" NOT NULL DEFAULT 'COMMON',
        points INTEGER NOT NULL DEFAULT 10,
        character_id TEXT,
        player_id TEXT,
        recipient_name TEXT NOT NULL,
        issuer TEXT NOT NULL DEFAULT 'system',
        source_project TEXT NOT NULL DEFAULT 'lemon-space',
        reason TEXT NOT NULL DEFAULT '',
        epoch_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
        location JSONB,
        meta JSONB NOT NULL DEFAULT '{}'::jsonb,
        issued_at_ms BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_issued_achievements_char
        ON space_issued_achievements(character_id, issued_at_ms DESC);
      CREATE INDEX IF NOT EXISTS idx_space_issued_achievements_code
        ON space_issued_achievements(code);
      CREATE INDEX IF NOT EXISTS idx_space_issued_achievements_epochs
        ON space_issued_achievements USING GIN (epoch_ids);
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS space_bus_events (
        id TEXT PRIMARY KEY,
        seq BIGINT NOT NULL,
        topic TEXT NOT NULL,
        project_slug TEXT NOT NULL DEFAULT 'lemon-space',
        domain TEXT NOT NULL,
        event TEXT NOT NULL,
        source_app TEXT NOT NULL DEFAULT 'lemon-space',
        dedup_key TEXT,
        tags TEXT[] NOT NULL DEFAULT '{}'::text[],
        epoch_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        nats_published BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_space_bus_events_topic
        ON space_bus_events(topic, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_space_bus_events_domain
        ON space_bus_events(domain, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_space_bus_events_dedup
        ON space_bus_events(dedup_key) WHERE dedup_key IS NOT NULL;
    `);

    this.schemaReady = true;
    this.logger.log(`PostgreSQL schema ready on database "${this.databaseName}"`);
    return true;
  }
}
