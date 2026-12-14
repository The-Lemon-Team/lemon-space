import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import {
  connect,
  JetStreamClient,
  JetStreamManager,
  JSONCodec,
  NatsConnection,
  RetentionPolicy,
  StorageType,
  Subscription as NatsSubscription,
} from 'nats';
import { Subscription as RxSubscription } from 'rxjs';
import { DatabaseService } from '../database/database.service';
import { DomainEvent } from '../domain/events';
import { ChronicleCategory } from '../domain/types';
import { Space } from '../kernel/create-space';
import { eventCategory } from './space-bus';

export interface SpaceStackBusEnvelope<TPayload = Record<string, unknown>> {
  eventId: string;
  seq: number;
  topic: string;
  projectSlug: string;
  domain: string;
  event: string;
  sourceApp: string;
  timestamp: string;
  dedupKey: string;
  tags: string[];
  epochIds: string[];
  payload: TPayload;
}

export interface SpaceNatsStatus {
  driver: 'nats' | 'memory';
  connected: boolean;
  jetStreamEnabled: boolean;
  natsUrl: string | null;
  streamName: string;
  subscribedTopics: string[];
  publishedCount: number;
  receivedCount: number;
  lastError?: string;
}

export interface SpaceNatsOptions {
  natsUrl?: string;
  driver?: string;
  streamName?: string;
  subscribeTopics?: string[];
  connectTimeoutMs?: number;
}

function sanitizeToken(raw: string, fallback = 'event'): string {
  const clean = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || fallback;
}

/**
 * Maps a Lemon Space DomainEvent to canonical LemonStack NATS topic tokens
 * (`lemon.lemon-space.<domain>.<event>`), compatible with `lemon-heroes` & `@lemon/stack-bus`.
 */
export function resolveSpaceNatsRoute(ev: DomainEvent): { domain: string; event: string } {
  switch (ev.type) {
    case 'EPOCH_CREATED':
      return { domain: 'epoch', event: 'created' };
    case 'EPOCH_UPDATED':
      return { domain: 'epoch', event: 'updated' };
    case 'EPOCH_ACTIVATED':
      return { domain: 'epoch', event: 'activated' };
    case 'EPOCH_ENDED':
      return { domain: 'epoch', event: 'ended' };
    case 'EPOCH_PARTICIPANT_ADDED':
      return { domain: 'epoch', event: 'participant_added' };
    case 'ACHIEVEMENT_DEFINED':
      return { domain: 'achievement', event: 'defined' };
    case 'ACHIEVEMENT_ISSUED':
      return { domain: 'achievement', event: 'issued' };
    case 'ACHIEVEMENT_GRANTED':
      return { domain: 'achievement', event: 'granted' };
    case 'PATH_REWARD_ISSUED':
      return { domain: 'reward', event: 'issued' };
    case 'HERO_LEVELED_UP':
      return { domain: 'hero', event: 'leveled_up' };
    case 'HERO_RETIRED':
      return { domain: 'hero', event: 'retired' };
    case 'HERO_RESTORED':
      return { domain: 'hero', event: 'restored' };
    case 'HERO_PURGED':
      return { domain: 'hero', event: 'purged' };
    case 'HERO_ZONE_UPSERTED':
    case 'HERO_ZONE_LEFT':
      return { domain: 'hero', event: 'zone_updated' };
    case 'HALL_OF_FAME_RECORDED':
      return { domain: 'achievement', event: 'recorded' };
    case 'CHRONICLE_EVENT_RECORDED':
      return { domain: 'chronicle', event: 'recorded' };
    case 'SIGNAL_POSTED':
      return { domain: 'signal', event: ev.data.signal.kind.toLowerCase() };
    case 'PARTICIPANT_JOINED':
      return { domain: 'tower', event: 'joined' };
    case 'PARTICIPANT_LEFT':
      return { domain: 'tower', event: 'left' };
    case 'STATION_RESIDENT_TOGGLED':
      return { domain: 'tower', event: ev.data.action === 'JOIN' ? 'joined' : 'left' };
    case 'WAYPOINT_CREATED':
      return { domain: 'waypoint', event: 'created' };
    case 'WAYPOINT_STAGE_SET':
      return { domain: 'waypoint', event: 'stage_changed' };
    case 'WAYPOINT_APPROVAL_ADDED':
      return { domain: 'waypoint', event: 'approved' };
    case 'WAYPOINT_GRADUATED_TO_STATION':
      return { domain: 'waypoint', event: 'graduated' };
    case 'ASSIGNMENT_VERIFIED':
    case 'PROJECT_COMPLETED':
      return { domain: 'task', event: 'completed' };
    case 'CHARACTER_MOVED':
      return { domain: 'character', event: 'moved' };
    default:
      return {
        domain: sanitizeToken(eventCategory(ev.type), 'world'),
        event: sanitizeToken(ev.type.toLowerCase(), 'event'),
      };
  }
}

export function buildSpaceEnvelope(ev: DomainEvent, activeEpochIds: string[]): SpaceStackBusEnvelope {
  const { domain, event } = resolveSpaceNatsRoute(ev);
  const topic = `lemon.lemon-space.${domain}.${event}`;
  const eventId = `space-seq-${ev.seq}`;

  const extraTags: string[] = [];
  const epochIds = new Set<string>(activeEpochIds);

  if (ev.type === 'EPOCH_CREATED') {
    epochIds.add(ev.data.epoch.id);
    extraTags.push(ev.data.epoch.hashtag, ...ev.data.epoch.themes);
  } else if (
    ev.type === 'EPOCH_UPDATED' ||
    ev.type === 'EPOCH_ACTIVATED' ||
    ev.type === 'EPOCH_ENDED' ||
    ev.type === 'EPOCH_PARTICIPANT_ADDED'
  ) {
    epochIds.add(ev.data.epochId);
  } else if (ev.type === 'CHRONICLE_EVENT_RECORDED') {
    for (const id of ev.data.event.epochIds) epochIds.add(id);
    extraTags.push(...ev.data.event.tags);
  } else if (ev.type === 'ACHIEVEMENT_ISSUED') {
    for (const id of ev.data.achievement.epochIds) epochIds.add(id);
    extraTags.push(ev.data.achievement.code);
  } else if (ev.type === 'ACHIEVEMENT_GRANTED') {
    for (const id of ev.data.grant.epochIds) epochIds.add(id);
    extraTags.push(ev.data.grant.code, ...ev.data.grant.skillIds);
  } else if (ev.type === 'PATH_REWARD_ISSUED') {
    for (const id of ev.data.reward.epochIds) epochIds.add(id);
    extraTags.push('xp', ...ev.data.reward.skillIds);
  } else if (ev.type === 'HERO_LEVELED_UP') {
    extraTags.push('level-up', `lv-${ev.data.newLevel}`);
  }

  // Expose top-level canonical fields for clean cross-project consumption while keeping `data` intact
  const flatFields: Record<string, unknown> = {};
  if (ev.type === 'ACHIEVEMENT_GRANTED') {
    flatFields.actorId = ev.data.grant.recipientActorIds[0] ?? null;
    flatFields.recipientActorIds = ev.data.grant.recipientActorIds;
    flatFields.grant = ev.data.grant;
    flatFields.achievement = ev.data.grant;
  } else if (ev.type === 'ACHIEVEMENT_ISSUED') {
    flatFields.actorId = ev.data.achievement.actorId ?? ev.data.achievement.characterId ?? null;
    flatFields.achievement = ev.data.achievement;
  } else if (ev.type === 'PATH_REWARD_ISSUED') {
    flatFields.actorId = ev.data.reward.recipientActorIds[0] ?? null;
    flatFields.recipientActorIds = ev.data.reward.recipientActorIds;
    flatFields.reward = ev.data.reward;
  } else if (ev.type === 'HERO_LEVELED_UP') {
    flatFields.actorId = ev.data.actorId;
    flatFields.heroId = ev.data.actorId;
    flatFields.prevLevel = ev.data.prevLevel;
    flatFields.newLevel = ev.data.newLevel;
    flatFields.totalXp = ev.data.totalXp;
    flatFields.triggerTitle = ev.data.triggerTitle;
  } else if (ev.type === 'HERO_ZONE_UPSERTED') {
    flatFields.actorId = ev.data.actorId;
    flatFields.heroId = ev.data.actorId;
    flatFields.zone = ev.data.zone;
  } else if (ev.type === 'HERO_RETIRED' || ev.type === 'HERO_RESTORED' || ev.type === 'HERO_PURGED') {
    flatFields.actorId = ev.data.actorId;
    flatFields.heroId = ev.data.actorId;
  }

  return {
    eventId,
    seq: ev.seq,
    topic,
    projectSlug: 'lemon-space',
    domain,
    event,
    sourceApp: 'lemon-space',
    timestamp: new Date(ev.at).toISOString(),
    dedupKey: `lemon-space:${ev.type}:${ev.seq}`,
    tags: Array.from(
      new Set(['lemon-space', domain, event, ...extraTags].map((t) => String(t).trim().toLowerCase()).filter(Boolean)),
    ),
    epochIds: Array.from(epochIds),
    payload: {
      type: ev.type,
      seq: ev.seq,
      at: ev.at,
      ...flatFields,
      data: ev.data,
      activeEpochIds: Array.from(epochIds),
    },
  };
}

const DEFAULT_INBOUND_TOPICS = [
  'lemon.lemon-heroes.>',
  'lemon.lemon-tasks.>',
  'lemon.lemon-economy.>',
  'lemon.lemon-boards.>',
];

/**
 * Bidirectional NATS JetStream bridge for Lemon Space:
 *  - Publishes all live `SpaceBus` domain events to `lemon.lemon-space.<domain>.<event>`
 *  - Persists StackBus envelopes into PostgreSQL (`space_bus_events`)
 *  - Subscribes to external ecosystem topics and records them into Space Chronicle
 */
@Injectable()
export class SpaceNatsBridgeService implements OnModuleDestroy {
  private readonly logger = new Logger(SpaceNatsBridgeService.name);
  private readonly codec = JSONCodec<Record<string, unknown>>();
  private readonly streamName: string;
  private readonly natsUrl: string | null;
  private readonly driverMode: string;
  private readonly subscribeTopics: string[];
  private readonly connectTimeoutMs: number;

  private nc: NatsConnection | null = null;
  private js: JetStreamClient | null = null;
  private jsm: JetStreamManager | null = null;
  private jetStreamEnabled = false;
  private natsSubs: NatsSubscription[] = [];
  private busSub: RxSubscription | null = null;
  private space: Space | null = null;
  private externalEventHandler: ((envelope: SpaceStackBusEnvelope) => void | Promise<void>) | null = null;

  private readonly seenDedupKeys = new Set<string>();
  private readonly recentRing: SpaceStackBusEnvelope[] = [];
  private publishChain: Promise<void> = Promise.resolve();
  private publishedCount = 0;
  private receivedCount = 0;
  private lastError?: string;

  constructor(
    private readonly db: DatabaseService,
    @Optional() opts: SpaceNatsOptions = {},
  ) {
    this.driverMode = (opts.driver ?? process.env.LEMON_BUS_DRIVER ?? 'auto').trim().toLowerCase();
    const rawUrl = (opts.natsUrl ?? process.env.NATS_URL ?? 'nats://127.0.0.1:4222').trim();
    this.natsUrl = this.driverMode === 'memory' || !rawUrl || rawUrl === 'off' ? null : rawUrl;
    this.streamName = (opts.streamName ?? process.env.LEMON_STACK_BUS_STREAM ?? 'LEMON_STACK_BUS').trim();
    this.connectTimeoutMs = opts.connectTimeoutMs ?? Number(process.env.NATS_CONNECT_TIMEOUT_MS ?? 2500);

    const envTopics = process.env.SPACE_NATS_SUBSCRIBE_TOPICS?.trim();
    this.subscribeTopics = opts.subscribeTopics
      ? opts.subscribeTopics
      : envTopics
        ? envTopics
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : DEFAULT_INBOUND_TOPICS;
  }

  get isConnected(): boolean {
    return this.nc !== null && !this.nc.isClosed();
  }

  status(): SpaceNatsStatus {
    return {
      driver: this.isConnected ? 'nats' : 'memory',
      connected: this.isConnected,
      jetStreamEnabled: this.jetStreamEnabled,
      natsUrl: this.natsUrl,
      streamName: this.streamName,
      subscribedTopics: this.subscribeTopics,
      publishedCount: this.publishedCount,
      receivedCount: this.receivedCount,
      ...(this.lastError ? { lastError: this.lastError } : {}),
    };
  }

  async attachAndConnect(space: Space): Promise<boolean> {
    this.space = space;
    this.attachBusObserver(space);
    return this.connect();
  }

  setExternalEventHandler(
    handler: ((envelope: SpaceStackBusEnvelope) => void | Promise<void>) | null,
  ): void {
    this.externalEventHandler = handler;
  }

  private attachBusObserver(space: Space): void {
    if (this.busSub) {
      this.busSub.unsubscribe();
    }
    this.busSub = space.kernel.bus.events$().subscribe((ev) => {
      // Avoid echoing back chronicle events that originated from inbound NATS messages
      if (
        ev.type === 'CHRONICLE_EVENT_RECORDED' &&
        ev.data.event.meta &&
        (ev.data.event.meta as Record<string, unknown>).natsOrigin === true
      ) {
        return;
      }
      const envelope = buildSpaceEnvelope(ev, space.kernel.world.activeEpochIds());
      this.enqueuePublish(envelope);
    });
  }

  async connect(): Promise<boolean> {
    if (!this.natsUrl) {
      return false;
    }
    if (this.isConnected) {
      return true;
    }

    try {
      this.nc = await connect({
        servers: this.natsUrl,
        token: process.env.NATS_TOKEN,
        user: process.env.NATS_USER,
        pass: process.env.NATS_PASS,
        timeout: this.connectTimeoutMs,
        maxReconnectAttempts: -1,
        reconnectTimeWait: 2000,
        name: 'lemon-space-api',
      });

      this.jetStreamEnabled = await this.initJetStream();
      this.startInboundSubscriptions();
      this.lastError = undefined;
      this.logger.log(
        `Connected Lemon Space NATS bridge (${this.natsUrl}, jetstream=${this.jetStreamEnabled ? this.streamName : 'core-only'})`,
      );
      return true;
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.logger.warn(`NATS unavailable (${this.natsUrl}): ${this.lastError}; running local RxJS + SSE only`);
      await this.closeNats();
      return false;
    }
  }

  private async initJetStream(): Promise<boolean> {
    if (!this.nc) return false;
    try {
      this.jsm = await this.nc.jetstreamManager();
      this.js = this.nc.jetstream();
      try {
        await this.jsm.streams.info(this.streamName);
      } catch {
        await this.jsm.streams.add({
          name: this.streamName,
          subjects: ['lemon.>'],
          retention: RetentionPolicy.Limits,
          storage: StorageType.File,
          max_age: 7 * 24 * 60 * 60 * 1_000_000_000,
          duplicate_window: 120 * 1_000_000_000,
        });
      }
      return true;
    } catch (err) {
      this.js = null;
      this.jsm = null;
      this.logger.debug(
        `JetStream init skipped (falling back to Core NATS): ${err instanceof Error ? err.message : String(err)}`,
      );
      return false;
    }
  }

  private startInboundSubscriptions(): void {
    if (!this.nc) return;
    for (const topic of this.subscribeTopics) {
      const sub = this.nc.subscribe(topic);
      this.natsSubs.push(sub);
      void (async () => {
        for await (const msg of sub) {
          try {
            const decoded = this.codec.decode(msg.data);
            await this.handleInboundNatsMessage(msg.subject, decoded);
          } catch (err) {
            this.logger.debug(
              `Skipped inbound NATS message on ${msg.subject}: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      })();
    }
  }

  private async handleInboundNatsMessage(subject: string, raw: Record<string, any>): Promise<void> {
    const sourceApp = String(raw.sourceApp ?? raw.projectSlug ?? 'external');
    if (sourceApp === 'lemon-space') {
      return;
    }

    const parts = subject.split('.').filter(Boolean);
    const projectSlug = sanitizeToken(String(raw.projectSlug ?? parts[1] ?? sourceApp), 'external');
    const domain = sanitizeToken(String(raw.domain ?? parts[2] ?? 'world'), 'world');
    const event = sanitizeToken(String(raw.event ?? parts.slice(3).join('.') ?? 'event'), 'event');
    const eventId = String(raw.eventId ?? `nats-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
    const dedupKey = String(raw.dedupKey ?? `${projectSlug}:${subject}:${eventId}`);

    if (this.isDuplicate(dedupKey)) {
      return;
    }

    this.receivedCount += 1;
    const activeEpochIds = this.space ? this.space.kernel.world.activeEpochIds() : [];
    const tags = Array.isArray(raw.tags)
      ? raw.tags.map((t: unknown) => String(t).trim().toLowerCase()).filter(Boolean)
      : [projectSlug, domain, event];

    const envelope: SpaceStackBusEnvelope = {
      eventId,
      seq: Number(raw.seq ?? this.receivedCount),
      topic: subject,
      projectSlug,
      domain,
      event,
      sourceApp,
      timestamp: typeof raw.timestamp === 'string' ? raw.timestamp : new Date().toISOString(),
      dedupKey,
      tags,
      epochIds: activeEpochIds,
      payload: raw.payload && typeof raw.payload === 'object' ? (raw.payload as Record<string, unknown>) : raw,
    };

    this.pushRing(envelope);
    await this.persistBusEvent(envelope, true);

    if (this.space) {
      const payloadObj = envelope.payload as Record<string, any>;
      const title =
        typeof payloadObj.title === 'string' && payloadObj.title.trim()
          ? payloadObj.title.trim()
          : `[${projectSlug}] ${domain}.${event}`;
      const summary =
        typeof payloadObj.summary === 'string' && payloadObj.summary.trim()
          ? payloadObj.summary.trim()
          : typeof payloadObj.text === 'string' && payloadObj.text.trim()
            ? payloadObj.text.trim()
            : `NATS event ${subject}`;

      const category: ChronicleCategory =
        domain === 'epoch'
          ? 'EPOCH'
          : domain === 'achievement'
            ? 'ACHIEVEMENT'
            : domain === 'task'
              ? 'TASK'
              : 'CUSTOM';

      try {
        this.space.service.publishChronicleEvent({
          sourceProject: projectSlug,
          category,
          type: `${domain}.${event}`.toUpperCase(),
          title,
          summary,
          tags,
          meta: {
            natsOrigin: true,
            natsTopic: subject,
            eventId,
            dedupKey,
          },
        });
      } catch (err) {
        this.logger.debug(`Inbound chronicle record skipped: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (this.externalEventHandler) {
      try {
        await this.externalEventHandler(envelope);
      } catch (err) {
        this.logger.warn(
          `External event handler failed (${envelope.topic}): ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private enqueuePublish(envelope: SpaceStackBusEnvelope): void {
    if (this.isDuplicate(envelope.dedupKey)) return;
    this.pushRing(envelope);

    this.publishChain = this.publishChain
      .then(async () => {
        let published = false;
        if (this.isConnected && this.nc) {
          try {
            const encoded = this.codec.encode(envelope as unknown as Record<string, unknown>);
            if (this.jetStreamEnabled && this.js) {
              await this.js.publish(envelope.topic, encoded, { msgID: envelope.dedupKey });
            } else {
              this.nc.publish(envelope.topic, encoded);
            }
            published = true;
            this.publishedCount += 1;
            this.lastError = undefined;
          } catch (err) {
            this.lastError = err instanceof Error ? err.message : String(err);
            this.logger.warn(`NATS publish failed (${envelope.topic}): ${this.lastError}`);
          }
        }
        await this.persistBusEvent(envelope, published);
      })
      .catch((err) => {
        this.lastError = err instanceof Error ? err.message : String(err);
      });
  }

  private async persistBusEvent(envelope: SpaceStackBusEnvelope, natsPublished: boolean): Promise<void> {
    if (!this.db.isConnected || !this.db.isSchemaReady) return;
    try {
      await this.db.query(
        `INSERT INTO space_bus_events (
           id, seq, topic, project_slug, domain, event, source_app,
           dedup_key, tags, epoch_ids, payload, nats_published
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::text[], $11::jsonb, $12)
         ON CONFLICT (id) DO UPDATE SET
           nats_published = EXCLUDED.nats_published OR space_bus_events.nats_published`,
        [
          envelope.eventId,
          envelope.seq,
          envelope.topic,
          envelope.projectSlug,
          envelope.domain,
          envelope.event,
          envelope.sourceApp,
          envelope.dedupKey,
          envelope.tags,
          envelope.epochIds,
          JSON.stringify(envelope.payload),
          natsPublished,
        ],
      );
    } catch (err) {
      this.logger.debug(`Persist space_bus_events skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  async listRecentBusEvents(opts?: { domain?: string; limit?: number }): Promise<SpaceStackBusEnvelope[]> {
    const limit = Math.min(Math.max(opts?.limit ?? 50, 1), 200);
    if (this.db.isConnected && this.db.isSchemaReady) {
      const res = opts?.domain
        ? await this.db.query(
            `SELECT * FROM space_bus_events WHERE domain = $1 ORDER BY created_at DESC, seq DESC LIMIT $2`,
            [opts.domain, limit],
          )
        : await this.db.query(`SELECT * FROM space_bus_events ORDER BY created_at DESC, seq DESC LIMIT $1`, [limit]);

      return res.rows.map((r) => ({
        eventId: String(r.id),
        seq: Number(r.seq),
        topic: String(r.topic),
        projectSlug: String(r.project_slug),
        domain: String(r.domain),
        event: String(r.event),
        sourceApp: String(r.source_app),
        timestamp: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        dedupKey: String(r.dedup_key ?? r.id),
        tags: Array.isArray(r.tags) ? r.tags.map(String) : [],
        epochIds: Array.isArray(r.epoch_ids) ? r.epoch_ids.map(String) : [],
        payload: r.payload && typeof r.payload === 'object' ? r.payload : {},
      }));
    }

    const filtered = opts?.domain
      ? this.recentRing.filter((e) => e.domain === opts.domain)
      : this.recentRing;
    return filtered.slice(0, limit);
  }

  async flush(): Promise<void> {
    await this.publishChain;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.busSub) {
      this.busSub.unsubscribe();
      this.busSub = null;
    }
    await this.flush();
    await this.closeNats();
  }

  private async closeNats(): Promise<void> {
    for (const sub of this.natsSubs) {
      try {
        sub.unsubscribe();
      } catch {
        // ignore
      }
    }
    this.natsSubs = [];

    if (this.nc) {
      try {
        await this.nc.drain();
      } catch {
        try {
          await this.nc.close();
        } catch {
          // ignore
        }
      }
      this.nc = null;
      this.js = null;
      this.jsm = null;
      this.jetStreamEnabled = false;
    }
  }

  private isDuplicate(dedupKey: string): boolean {
    if (!dedupKey) return false;
    if (this.seenDedupKeys.has(dedupKey)) return true;
    this.seenDedupKeys.add(dedupKey);
    if (this.seenDedupKeys.size > 4000) {
      const oldest = this.seenDedupKeys.values().next().value;
      if (oldest) this.seenDedupKeys.delete(oldest);
    }
    return false;
  }

  private pushRing(env: SpaceStackBusEnvelope): void {
    this.recentRing.unshift(env);
    if (this.recentRing.length > 200) {
      this.recentRing.length = 200;
    }
  }
}
