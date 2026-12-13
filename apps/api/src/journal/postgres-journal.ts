import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Logger } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { DomainEvent, EventType, eventBaseId } from '../domain/events';
import { eventCategory } from '../bus/space-bus';
import { Journal, JournalRecordInput } from './journal';

export interface PostgresJournalOptions {
  /** Optional legacy JSONL file for one-time auto-migration or offline fallback. */
  fallbackJsonlPath?: string;
  /** Keep writing to fallback JSONL only when DB is offline (default true). */
  fallbackOnOffline?: boolean;
}

export interface JournalStatus {
  driver: 'postgres' | 'jsonl' | 'memory';
  eventsCount: number;
  migratedFromJsonl: number;
  pendingWrites: number;
  lastError?: string;
}

/**
 * Append-only event journal backed by PostgreSQL (`space_events`),
 * with synchronous in-memory read cache for SpaceKernel invariants
 * and automatic one-time migration from legacy `world.jsonl`.
 */
export class PostgresJournal implements Journal {
  private readonly logger = new Logger(PostgresJournal.name);
  private items: DomainEvent[] = [];
  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;
  private migratedFromJsonl = 0;
  private activeDriver: 'postgres' | 'jsonl' | 'memory' = 'memory';
  private lastError?: string;

  constructor(
    private readonly db: DatabaseService,
    private readonly opts: PostgresJournalOptions = {},
  ) {}

  get driver(): 'postgres' | 'jsonl' | 'memory' {
    return this.activeDriver;
  }

  status(): JournalStatus {
    return {
      driver: this.activeDriver,
      eventsCount: this.items.length,
      migratedFromJsonl: this.migratedFromJsonl,
      pendingWrites: this.pendingWrites,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  /**
   * Loads persisted events from PostgreSQL (importing legacy JSONL if table is empty).
   * Falls back to JSONL when PostgreSQL is offline.
   */
  async hydrate(): Promise<DomainEvent[]> {
    const ready = await this.db.ensureSchema();
    if (!ready) {
      if (this.opts.fallbackJsonlPath && this.opts.fallbackOnOffline !== false) {
        this.items = this.readJsonl(this.opts.fallbackJsonlPath);
        this.activeDriver = 'jsonl';
        this.logger.warn(
          `PostgreSQL offline — loaded ${this.items.length} events from JSONL fallback (${this.opts.fallbackJsonlPath})`,
        );
      } else {
        this.items = [];
        this.activeDriver = 'memory';
      }
      return this.readAll();
    }

    const res = await this.db.query<{
      seq: string | number;
      at_ms: string | number;
      type: EventType;
      data: unknown;
    }>(`SELECT seq, at_ms, type, data FROM space_events ORDER BY seq ASC`);

    if (res.rows.length > 0) {
      this.items = res.rows.map(
        (r) =>
          ({
            seq: Number(r.seq),
            at: Number(r.at_ms),
            type: r.type,
            data: r.data,
          }) as DomainEvent,
      );
      this.activeDriver = 'postgres';
      this.logger.log(`Hydrated ${this.items.length} events from PostgreSQL (${this.db.databaseName})`);
      return this.readAll();
    }

    // First run on fresh PostgreSQL DB: import legacy world.jsonl if present
    if (this.opts.fallbackJsonlPath && existsSync(this.opts.fallbackJsonlPath)) {
      const legacy = this.readJsonl(this.opts.fallbackJsonlPath);
      if (legacy.length > 0) {
        await this.db.withTransaction(async (client) => {
          for (const ev of legacy) {
            await client.query(
              `INSERT INTO space_events (seq, at_ms, type, category, base_id, data)
               VALUES ($1, $2, $3, $4, $5, $6::jsonb)
               ON CONFLICT (seq) DO NOTHING`,
              [ev.seq, ev.at, ev.type, eventCategory(ev.type), eventBaseId(ev), JSON.stringify(ev.data)],
            );
          }
        });
        this.items = legacy;
        this.migratedFromJsonl = legacy.length;
        this.activeDriver = 'postgres';
        this.logger.log(
          `Migrated ${legacy.length} legacy events from ${this.opts.fallbackJsonlPath} into PostgreSQL`,
        );
        return this.readAll();
      }
    }

    this.items = [];
    this.activeDriver = 'postgres';
    this.logger.log(`PostgreSQL journal ready (0 events in ${this.db.databaseName})`);
    return this.readAll();
  }

  append(rec: JournalRecordInput): DomainEvent {
    const lastSeq = this.items.length > 0 ? this.items[this.items.length - 1].seq : 0;
    const ev = { seq: lastSeq + 1, at: rec.at, type: rec.type, data: rec.data } as DomainEvent;
    this.items.push(ev);

    if (this.activeDriver === 'postgres' && this.db.isConnected) {
      this.pendingWrites += 1;
      const category = eventCategory(ev.type);
      const baseId = eventBaseId(ev);
      const payloadJson = JSON.stringify(ev.data);

      this.writeChain = this.writeChain
        .then(async () => {
          await this.db.query(
            `INSERT INTO space_events (seq, at_ms, type, category, base_id, data)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)
             ON CONFLICT (seq) DO NOTHING`,
            [ev.seq, ev.at, ev.type, category, baseId, payloadJson],
          );
          this.lastError = undefined;
        })
        .catch((err) => {
          this.lastError = err instanceof Error ? err.message : String(err);
          this.logger.error(`Failed to persist event seq=${ev.seq} (${ev.type}): ${this.lastError}`);
        })
        .finally(() => {
          this.pendingWrites = Math.max(0, this.pendingWrites - 1);
        });
    } else if (this.activeDriver === 'jsonl' && this.opts.fallbackJsonlPath) {
      mkdirSync(dirname(this.opts.fallbackJsonlPath), { recursive: true });
      appendFileSync(this.opts.fallbackJsonlPath, JSON.stringify(ev) + '\n', 'utf8');
    }

    return ev;
  }

  readAll(): DomainEvent[] {
    return [...this.items];
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  private readJsonl(filePath: string): DomainEvent[] {
    if (!existsSync(filePath)) return [];
    return readFileSync(filePath, 'utf8')
      .split('\n')
      .filter((l) => l.trim().length > 0)
      .map((l) => JSON.parse(l) as DomainEvent);
  }
}
