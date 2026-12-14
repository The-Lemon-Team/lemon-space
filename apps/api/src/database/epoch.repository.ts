import { Inject, Injectable, Logger } from '@nestjs/common';
import { DomainEvent } from '../domain/events';
import { extractTopics, normalizeTopic } from '../domain/topics';
import {
  AchievementDef,
  AchievementRarity,
  ChronicleCategory,
  ChronicleEvent,
  Epoch,
  EpochPalette,
  EpochStatus,
  IssuedAchievement,
  SpaceTheme,
} from '../domain/types';
import { World } from '../domain/world';
import { DatabaseService } from './database.service';

export interface StoredEpochParticipantRow {
  id: string;
  epochId: string;
  actorKey: string;
  characterId: string | null;
  playerId: string | null;
  actorId: string | null;
  name: string;
  emoji: string;
  role: string | null;
  note: string | null;
  featured: boolean;
  addedAt: number;
}

export interface SpaceDbCounts {
  events: number;
  epochs: number;
  activeEpochs: number;
  participants: number;
  chronicle: number;
  achievementDefs: number;
  issuedAchievements: number;
  busEvents: number;
}

function mapEpochRow(row: any): Epoch {
  const palette: EpochPalette =
    row.palette && typeof row.palette === 'object'
      ? {
          primary: String(row.palette.primary ?? '#22d3ee'),
          secondary: String(row.palette.secondary ?? '#ec4899'),
          accent: String(row.palette.accent ?? '#a855f7'),
          glow: String(row.palette.glow ?? 'rgba(34, 211, 238, 0.35)'),
        }
      : {
          primary: '#22d3ee',
          secondary: '#ec4899',
          accent: '#a855f7',
          glow: 'rgba(34, 211, 238, 0.35)',
        };

  return {
    id: String(row.id),
    slug: String(row.slug),
    hashtag: String(row.hashtag),
    title: String(row.title),
    description: String(row.description ?? ''),
    emoji: String(row.emoji ?? '🌌'),
    startsAt: Number(row.starts_at_ms),
    endsAt: row.ends_at_ms !== null && row.ends_at_ms !== undefined ? Number(row.ends_at_ms) : null,
    status: row.status as EpochStatus,
    priority: Number(row.priority ?? 10),
    themes: Array.isArray(row.themes) ? (row.themes as SpaceTheme[]) : ['cosmos'],
    palette,
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    announcement: String(row.announcement ?? ''),
    createdBy: String(row.created_by ?? 'master'),
    createdAt: Number(row.created_at_ms),
    updatedAt: Number(row.updated_at_ms),
  };
}

function mapChronicleRow(row: any): ChronicleEvent {
  const hasActor = row.actor_player_id || row.actor_character_id || row.actor_id || row.actor_name;
  return {
    id: String(row.id),
    seq: Number(row.seq),
    at: Number(row.at_ms),
    sourceProject: String(row.source_project ?? 'lemon-space'),
    category: row.category as ChronicleCategory,
    type: String(row.event_type),
    title: String(row.title),
    summary: String(row.summary ?? ''),
    actor: hasActor
      ? {
          playerId: row.actor_player_id ?? null,
          characterId: row.actor_character_id ?? null,
          actorId: row.actor_id ?? null,
          name: row.actor_name ?? null,
        }
      : null,
    baseId: row.base_id ?? null,
    stationId: row.station_id ?? null,
    epochIds: Array.isArray(row.epoch_ids) ? row.epoch_ids.map(String) : [],
    tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
    meta: row.meta && typeof row.meta === 'object' ? row.meta : {},
  };
}

/**
 * PostgreSQL repository & projector for Lemon Space Epoch models:
 *  - `space_epochs`
 *  - `space_epoch_participants`
 *  - `space_epoch_chronicle_entries` + `space_epoch_chronicle_links`
 *  - `space_achievement_defs` + `space_issued_achievements`
 */
@Injectable()
export class EpochRepository {
  private readonly logger = new Logger(EpochRepository.name);
  private writeChain: Promise<void> = Promise.resolve();
  private lastError?: string;

  constructor(@Inject(DatabaseService) private readonly db: DatabaseService) {}

  get isReady(): boolean {
    return this.db.isConnected && this.db.isSchemaReady;
  }

  get error(): string | undefined {
    return this.lastError;
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  private enqueue(label: string, fn: () => Promise<void>): void {
    if (!this.isReady) return;
    this.writeChain = this.writeChain
      .then(async () => {
        await fn();
        this.lastError = undefined;
      })
      .catch((err) => {
        this.lastError = err instanceof Error ? err.message : String(err);
        this.logger.error(`EpochRepository(${label}) failed: ${this.lastError}`);
      });
  }

  // ------------------------------------------------------------------ Writes

  async upsertEpoch(ep: Epoch, endReason?: string | null): Promise<void> {
    if (!this.isReady) return;
    await this.db.query(
      `INSERT INTO space_epochs (
         id, slug, hashtag, title, description, emoji, status, priority,
         starts_at_ms, ends_at_ms, themes, palette, tags, announcement,
         end_reason, created_by, created_at_ms, updated_at_ms, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7::"EpochStatus", $8,
         $9, $10, $11::text[], $12::jsonb, $13::text[], $14,
         $15, $16, $17, $18, NOW()
       )
       ON CONFLICT (id) DO UPDATE SET
         slug = EXCLUDED.slug,
         hashtag = EXCLUDED.hashtag,
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         emoji = EXCLUDED.emoji,
         status = EXCLUDED.status,
         priority = EXCLUDED.priority,
         starts_at_ms = EXCLUDED.starts_at_ms,
         ends_at_ms = EXCLUDED.ends_at_ms,
         themes = EXCLUDED.themes,
         palette = EXCLUDED.palette,
         tags = EXCLUDED.tags,
         announcement = EXCLUDED.announcement,
         end_reason = COALESCE(EXCLUDED.end_reason, space_epochs.end_reason),
         updated_at_ms = EXCLUDED.updated_at_ms,
         updated_at = NOW()`,
      [
        ep.id,
        ep.slug,
        ep.hashtag,
        ep.title,
        ep.description,
        ep.emoji,
        ep.status,
        ep.priority,
        ep.startsAt,
        ep.endsAt,
        ep.themes,
        JSON.stringify(ep.palette),
        ep.tags,
        ep.announcement,
        endReason ?? null,
        ep.createdBy,
        ep.createdAt,
        ep.updatedAt,
      ],
    );
  }

  async upsertEpochParticipant(
    epochId: string,
    participant: {
      actorKey: string;
      characterId?: string | null;
      playerId?: string | null;
      actorId?: string | null;
      name: string;
      emoji: string;
      role?: string | null;
      note?: string | null;
      featured?: boolean;
      at: number;
    },
  ): Promise<void> {
    if (!this.isReady) return;
    const id = `${epochId}:${participant.actorKey}`;
    await this.db.query(
      `INSERT INTO space_epoch_participants (
         id, epoch_id, actor_key, character_id, player_id, actor_id,
         name, emoji, role, note, featured, added_at_ms, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
       ON CONFLICT (epoch_id, actor_key) DO UPDATE SET
         character_id = COALESCE(EXCLUDED.character_id, space_epoch_participants.character_id),
         player_id = COALESCE(EXCLUDED.player_id, space_epoch_participants.player_id),
         actor_id = COALESCE(EXCLUDED.actor_id, space_epoch_participants.actor_id),
         name = EXCLUDED.name,
         emoji = EXCLUDED.emoji,
         role = COALESCE(EXCLUDED.role, space_epoch_participants.role),
         note = COALESCE(EXCLUDED.note, space_epoch_participants.note),
         featured = EXCLUDED.featured OR space_epoch_participants.featured,
         added_at_ms = EXCLUDED.added_at_ms,
         updated_at = NOW()`,
      [
        id,
        epochId,
        participant.actorKey,
        participant.characterId ?? null,
        participant.playerId ?? null,
        participant.actorId ?? null,
        participant.name,
        participant.emoji,
        participant.role ?? null,
        participant.note ?? null,
        participant.featured ?? true,
        participant.at,
      ],
    );
  }

  async upsertChronicleEntry(entry: ChronicleEvent, epochsById?: Map<string, Epoch>): Promise<void> {
    if (!this.isReady) return;
    await this.db.query(
      `INSERT INTO space_epoch_chronicle_entries (
         id, seq, at_ms, source_project, category, event_type, title, summary,
         actor_player_id, actor_character_id, actor_id, actor_name,
         base_id, station_id, epoch_ids, tags, meta
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8,
         $9, $10, $11, $12,
         $13, $14, $15::text[], $16::text[], $17::jsonb
       )
       ON CONFLICT (id) DO UPDATE SET
         epoch_ids = EXCLUDED.epoch_ids,
         tags = EXCLUDED.tags,
         meta = EXCLUDED.meta`,
      [
        entry.id,
        entry.seq,
        entry.at,
        entry.sourceProject,
        entry.category,
        entry.type,
        entry.title,
        entry.summary,
        entry.actor?.playerId ?? null,
        entry.actor?.characterId ?? null,
        entry.actor?.actorId ?? null,
        entry.actor?.name ?? null,
        entry.baseId ?? null,
        entry.stationId ?? null,
        entry.epochIds,
        entry.tags,
        JSON.stringify(entry.meta ?? {}),
      ],
    );

    if (entry.epochIds.length > 0) {
      const normalizedTags = new Set<string>(entry.tags.map(normalizeTopic).filter(Boolean));
      for (const t of extractTopics(`${entry.title} ${entry.summary}`)) normalizedTags.add(t);

      for (const epochId of entry.epochIds) {
        const ep = epochsById?.get(epochId);
        const byHashtag = ep
          ? normalizedTags.has(normalizeTopic(ep.hashtag || ep.slug)) ||
            normalizedTags.has(normalizeTopic(ep.slug))
          : false;

        await this.db.query(
          `INSERT INTO space_epoch_chronicle_links (epoch_id, entry_id, attached_by_hashtag)
           SELECT e.id, $2, $3
           FROM space_epochs e
           WHERE e.id = $1
           ON CONFLICT (epoch_id, entry_id) DO UPDATE SET
             attached_by_hashtag = EXCLUDED.attached_by_hashtag OR space_epoch_chronicle_links.attached_by_hashtag`,
          [epochId, entry.id, byHashtag],
        );
      }
    }
  }

  async upsertAchievementDef(def: AchievementDef): Promise<void> {
    if (!this.isReady) return;
    await this.db.query(
      `INSERT INTO space_achievement_defs (
         id, code, title, description, icon, rarity, points, epoch_id, project, created_at_ms
       )
       VALUES (
         $1, $2, $3, $4, $5, $6::"AchievementRarity", $7,
         (SELECT id FROM space_epochs WHERE id = $8),
         $9, $10
       )
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         icon = EXCLUDED.icon,
         rarity = EXCLUDED.rarity,
         points = EXCLUDED.points,
         epoch_id = EXCLUDED.epoch_id`,
      [
        def.id,
        def.code,
        def.title,
        def.description,
        def.icon,
        def.rarity as AchievementRarity,
        def.points,
        def.epochId,
        def.project,
        def.createdAt,
      ],
    );
  }

  async upsertIssuedAchievement(ach: IssuedAchievement): Promise<void> {
    if (!this.isReady) return;
    await this.db.query(
      `INSERT INTO space_issued_achievements (
         id, achievement_id, code, title, description, icon, rarity, points,
         character_id, player_id, recipient_name, issuer, source_project,
         reason, epoch_ids, location, meta, issued_at_ms
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7::"AchievementRarity", $8,
         $9, $10, $11, $12, $13,
         $14, $15::text[], $16::jsonb, $17::jsonb, $18
       )
       ON CONFLICT (id) DO NOTHING`,
      [
        ach.id,
        ach.achievementId,
        ach.code,
        ach.title,
        ach.description,
        ach.icon,
        ach.rarity as AchievementRarity,
        ach.points,
        ach.characterId,
        ach.playerId,
        ach.recipientName,
        ach.issuer,
        ach.sourceProject,
        ach.reason,
        ach.epochIds,
        ach.location ? JSON.stringify(ach.location) : null,
        JSON.stringify(ach.meta ?? {}),
        ach.issuedAt,
      ],
    );
  }

  /**
   * Reconciles the full in-memory World epoch/chronicle/achievement state into PostgreSQL.
   * Safe and idempotent to run on startup after replay + seeding.
   */
  async syncWorldSnapshot(world: World): Promise<void> {
    if (!this.isReady) return;
    for (const ep of world.epochs.values()) {
      await this.upsertEpoch(ep);
    }
    for (const [epochId, list] of world.epochFeaturedParticipants.entries()) {
      for (const p of list) {
        await this.upsertEpochParticipant(epochId, {
          actorKey: p.actorKey,
          characterId: p.characterId,
          playerId: p.playerId,
          actorId: p.actorId,
          name: p.name,
          emoji: p.emoji,
          role: p.role,
          note: p.note,
          featured: true,
          at: p.at,
        });
      }
    }
    for (const def of world.achievementDefs.values()) {
      await this.upsertAchievementDef(def);
    }
    for (const ach of world.issuedAchievements) {
      await this.upsertIssuedAchievement(ach);
    }
    for (const entry of world.chronicle) {
      await this.upsertChronicleEntry(entry, world.epochs);
    }
    this.logger.log(
      `Synced PostgreSQL projections: ${world.epochs.size} epochs, ${world.chronicle.length} chronicle entries, ${world.issuedAchievements.length} achievements`,
    );
  }

  /**
   * Projects live DomainEvents from SpaceBus into PostgreSQL relational epoch tables.
   */
  projectDomainEvent(ev: DomainEvent, world: World): void {
    if (!this.isReady) return;

    switch (ev.type) {
      case 'EPOCH_CREATED': {
        const ep = world.epochs.get(ev.data.epoch.id) ?? ev.data.epoch;
        const snapshot = structuredClone(ep);
        this.enqueue(`EPOCH_CREATED:${snapshot.id}`, () => this.upsertEpoch(snapshot));
        break;
      }
      case 'EPOCH_UPDATED':
      case 'EPOCH_ACTIVATED': {
        const ep = world.epochs.get(ev.data.epochId);
        if (ep) {
          const snapshot = structuredClone(ep);
          this.enqueue(`${ev.type}:${snapshot.id}`, () => this.upsertEpoch(snapshot));
        }
        break;
      }
      case 'EPOCH_ENDED': {
        const ep = world.epochs.get(ev.data.epochId);
        if (ep) {
          const snapshot = structuredClone(ep);
          const reason = ev.data.reason ?? null;
          this.enqueue(`EPOCH_ENDED:${snapshot.id}`, () => this.upsertEpoch(snapshot, reason));
        }
        break;
      }
      case 'EPOCH_PARTICIPANT_ADDED': {
        const list = world.epochFeaturedParticipants.get(ev.data.epochId) ?? [];
        const actorKey = ev.data.characterId
          ? `char:${ev.data.characterId}`
          : ev.data.actorId
            ? `actor:${ev.data.actorId.toLowerCase()}`
            : `name:${ev.data.name.trim().toLowerCase()}`;
        const item = list.find((p) => p.actorKey === actorKey);
        if (item) {
          const snapshot = { ...item };
          const epochId = ev.data.epochId;
          this.enqueue(`EPOCH_PARTICIPANT_ADDED:${epochId}`, () =>
            this.upsertEpochParticipant(epochId, { ...snapshot, featured: true }),
          );
        }
        break;
      }
      case 'ACHIEVEMENT_DEFINED': {
        const snapshot = structuredClone(ev.data.definition);
        this.enqueue(`ACHIEVEMENT_DEFINED:${snapshot.id}`, () => this.upsertAchievementDef(snapshot));
        break;
      }
      case 'ACHIEVEMENT_ISSUED': {
        const snapshot = structuredClone(ev.data.achievement);
        this.enqueue(`ACHIEVEMENT_ISSUED:${snapshot.id}`, () => this.upsertIssuedAchievement(snapshot));
        break;
      }
      default:
        break;
    }

    // Any event that appended a chronicle entry with `seq === ev.seq` gets projected too
    const latestChronicle = world.chronicle[world.chronicle.length - 1];
    if (latestChronicle && latestChronicle.seq === ev.seq) {
      const entrySnapshot = structuredClone(latestChronicle);
      const epochsSnapshot = new Map(world.epochs);
      this.enqueue(`CHRONICLE:${entrySnapshot.id}`, () =>
        this.upsertChronicleEntry(entrySnapshot, epochsSnapshot),
      );
    }
  }

  // ------------------------------------------------------------------ Reads

  async findAllEpochs(status?: EpochStatus): Promise<Epoch[]> {
    if (!this.isReady) return [];
    const res = status
      ? await this.db.query(
          `SELECT * FROM space_epochs WHERE status = $1::"EpochStatus" ORDER BY priority DESC, starts_at_ms DESC`,
          [status],
        )
      : await this.db.query(`SELECT * FROM space_epochs ORDER BY priority DESC, starts_at_ms DESC`);
    return res.rows.map(mapEpochRow);
  }

  async findEpochByIdOrSlug(idOrSlug: string): Promise<Epoch | null> {
    if (!this.isReady) return null;
    const key = idOrSlug.trim().toLowerCase();
    const res = await this.db.query(
      `SELECT * FROM space_epochs WHERE id = $1 OR LOWER(slug) = $2 OR LOWER(hashtag) = $2 LIMIT 1`,
      [idOrSlug.trim(), key],
    );
    return res.rows[0] ? mapEpochRow(res.rows[0]) : null;
  }

  async findEpochParticipants(epochId: string): Promise<StoredEpochParticipantRow[]> {
    if (!this.isReady) return [];
    const res = await this.db.query(
      `SELECT * FROM space_epoch_participants WHERE epoch_id = $1 ORDER BY featured DESC, added_at_ms DESC`,
      [epochId],
    );
    return res.rows.map((r) => ({
      id: String(r.id),
      epochId: String(r.epoch_id),
      actorKey: String(r.actor_key),
      characterId: r.character_id ?? null,
      playerId: r.player_id ?? null,
      actorId: r.actor_id ?? null,
      name: String(r.name),
      emoji: String(r.emoji),
      role: r.role ?? null,
      note: r.note ?? null,
      featured: Boolean(r.featured),
      addedAt: Number(r.added_at_ms),
    }));
  }

  async findEpochChronicle(epochId: string, limit = 100): Promise<ChronicleEvent[]> {
    if (!this.isReady) return [];
    const res = await this.db.query(
      `SELECT c.*
       FROM space_epoch_chronicle_entries c
       INNER JOIN space_epoch_chronicle_links l ON l.entry_id = c.id
       WHERE l.epoch_id = $1
       ORDER BY c.seq DESC
       LIMIT $2`,
      [epochId, Math.min(Math.max(limit, 1), 500)],
    );
    return res.rows.map(mapChronicleRow);
  }

  async getCounts(): Promise<SpaceDbCounts> {
    if (!this.isReady) {
      return {
        events: 0,
        epochs: 0,
        activeEpochs: 0,
        participants: 0,
        chronicle: 0,
        achievementDefs: 0,
        issuedAchievements: 0,
        busEvents: 0,
      };
    }

    const res = await this.db.query<{
      events: string;
      epochs: string;
      active_epochs: string;
      participants: string;
      chronicle: string;
      achievement_defs: string;
      issued_achievements: string;
      bus_events: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM space_events) AS events,
        (SELECT COUNT(*) FROM space_epochs) AS epochs,
        (SELECT COUNT(*) FROM space_epochs WHERE status = 'ACTIVE') AS active_epochs,
        (SELECT COUNT(*) FROM space_epoch_participants) AS participants,
        (SELECT COUNT(*) FROM space_epoch_chronicle_entries) AS chronicle,
        (SELECT COUNT(*) FROM space_achievement_defs) AS achievement_defs,
        (SELECT COUNT(*) FROM space_issued_achievements) AS issued_achievements,
        (SELECT COUNT(*) FROM space_bus_events) AS bus_events
    `);

    const row = res.rows[0];
    return {
      events: Number(row?.events ?? 0),
      epochs: Number(row?.epochs ?? 0),
      activeEpochs: Number(row?.active_epochs ?? 0),
      participants: Number(row?.participants ?? 0),
      chronicle: Number(row?.chronicle ?? 0),
      achievementDefs: Number(row?.achievement_defs ?? 0),
      issuedAchievements: Number(row?.issued_achievements ?? 0),
      busEvents: Number(row?.bus_events ?? 0),
    };
  }
}
