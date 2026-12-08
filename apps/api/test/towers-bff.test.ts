import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DomainExceptionFilter } from '../src/api/domain-exception.filter';
import { SPACE_TOKEN } from '../src/api/space.controller';
import { createSpace, Space } from '../src/kernel/create-space';
import { ensureSeeded } from '../src/kernel/seed';
import { TowersAggregatorService } from '../src/towers/towers-aggregator.service';
import { TowersSeasonsService } from '../src/towers/towers-seasons.service';
import { TowersUpstreamClient } from '../src/towers/towers-upstream.client';
import { TowersController } from '../src/towers/towers.controller';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HTTP API /api/space/towers (Phase 2 BFF)', () => {
  let app: INestApplication;
  let space: Space;
  const recordedCalls: Array<{ url: string; method: string; body?: any }> = [];
  let offlineMode = false;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    recordedCalls.push({ url, method, body });

    if (offlineMode) {
      throw new Error('ECONNREFUSED');
    }

    // Lemon Economy
    if (url.includes(':3020/api/space/towers/FIRE')) {
      return jsonResponse({
        towerElement: 'FIRE',
        towerAccount: { id: 'acc:tower:FIRE', balances: { EMBER: 120, AP: 300 } },
        memberAccounts: [
          {
            id: 'acc:char:actor-ansy',
            ownerId: 'actor-ansy',
            displayName: 'Анси (Ansy)',
            towerElement: 'FIRE',
            avatarIcon: 'ansy',
            roleLabel: 'Frontend Showcase',
            balances: { AP: 450, EMBER: 40 },
          },
        ],
        tasks: [
          {
            id: 'bounty-40-fire-cards',
            title: 'Оформить карточки витрины Огня',
            description: 'Открытое баунти для любого участника',
            status: 'OPEN',
            rewardAmount: 150,
            currency: 'AP',
            steps: [{ stepId: 's1', title: 'Макет', status: 'DONE' }],
          },
        ],
      });
    }
    if (url.includes(':3020/api/economy/transactions')) {
      return jsonResponse([
        {
          id: 'tx-fire-1',
          kind: 'REWARD',
          amount: 150,
          currency: 'AP',
          reason: 'Выплата баунти',
          issuer: 'genesis-emitter',
          createdAt: '2026-12-02T10:00:00.000Z',
        },
      ]);
    }

    // Lemon Economy Market endpoints
    if (url.includes(':3020/api/economy/overview')) {
      return jsonResponse({
        towers: [
          {
            towerElement: 'GENESIS',
            ownBalances: { AP: 10000, GAP: 2500 },
            totalBalances: { AP: 15000, GAP: 3000 },
            memberAccounts: [],
            isOpen: true,
          },
          {
            towerElement: 'FIRE',
            ownBalances: { EMBER: 120, AP: 300 },
            totalBalances: { EMBER: 160, AP: 750 },
            memberAccounts: [{ ownerId: 'actor-ansy', displayName: 'Анси', balances: { AP: 450 } }],
            isOpen: true,
          },
        ],
      });
    }
    if (url.includes(':3020/api/space/tasks')) {
      return jsonResponse([
        {
          id: 'bounty-40-fire-cards',
          title: 'Оформить карточки витрины Огня',
          towerElement: 'FIRE',
          status: 'OPEN',
          rewardAmount: 150,
          currency: 'AP',
          rewards: [{ currency: 'AP', amount: 150 }],
        },
      ]);
    }
    if (url.includes(':3020/api/space/lots/lot-1/purchase') && method === 'POST') {
      return jsonResponse({ lot: { id: 'lot-1' }, tx: { id: 'tx-lot-1', kind: 'LOT_PURCHASE' } });
    }
    if (url.includes(':3020/api/space/lots') && method === 'POST') {
      return jsonResponse({ id: 'lot-created-1', ...body, status: 'OPEN' });
    }
    if (url.includes(':3020/api/space/lots')) {
      return jsonResponse([
        {
          id: 'lot-1',
          towerElement: 'AIR',
          ownerActorId: 'actor-easy',
          title: 'Архитектурный ревью-слот',
          description: 'Проверка контрактов по SOLID',
          kind: 'SERVICE',
          priceAmount: 200,
          currency: 'AP',
          status: 'OPEN',
        },
      ]);
    }

    // Lemon Tasks
    if (url.includes(':3030/api/tasks') && method === 'GET') {
      return jsonResponse([
        {
          id: 'task-fire-1',
          boardId: 'board-tower-fire',
          towerElement: 'FIRE',
          key: 'FIRE-1',
          title: 'Подключить живой таймлайн на страницу башни',
          status: 'TODO',
          priority: 'HIGH',
          tags: ['open-for-all'],
          performers: [],
          todoItems: [],
        },
      ]);
    }
    if (url.includes(':3030/api/accounts')) {
      return jsonResponse([
        { id: 'acc-task-ansy', actorId: 'actor-ansy', displayName: 'Анси', towerElement: 'FIRE' },
      ]);
    }
    if (url.includes(':3030/api/boards/by-tower/FIRE')) {
      return jsonResponse({
        board: { id: 'board-tower-fire', slug: 'tower-fire', title: 'Башня Огня (Fire)' },
        tasks: [
          {
            id: 'task-fire-1',
            key: 'FIRE-1',
            title: 'Подключить живой таймлайн на страницу башни',
            description: 'Задача открыта для всех желающих',
            status: 'TODO',
            priority: 'HIGH',
            tags: ['open-for-all', 'fire'],
            performers: [],
            todoItems: [{ id: 'td-1', title: 'Связать BFF', completed: true }],
            createdAt: '2026-12-02T09:00:00.000Z',
          },
          {
            id: 'task-fire-2',
            key: 'FIRE-2',
            title: 'Внутренний рефакторинг уже в работе',
            status: 'IN_PROGRESS',
            priority: 'MEDIUM',
            tags: ['fire'],
            performers: [{ actorId: 'actor-akin', accountId: 'acc-task-akin' }],
            todoItems: [],
          },
        ],
        accounts: [
          {
            id: 'acc-task-ansy',
            actorId: 'actor-ansy',
            displayName: 'Анси (Ansy)',
            towerElement: 'FIRE',
            avatarIcon: 'ansy',
            roleLabel: 'Фронтенд-витрины',
          },
          {
            id: 'acc-task-akin',
            actorId: 'actor-akin',
            displayName: 'Акин',
            towerElement: 'FIRE',
            avatarIcon: 'akin',
            roleLabel: 'Реактивная полировка',
          },
        ],
      });
    }
    if (url.includes(':3030/api/tasks/task-fire-1/performers') && method === 'POST') {
      return jsonResponse({ ok: true, performer: body });
    }
    if (url.includes(':3030/api/tasks/task-fire-1') && method === 'PATCH') {
      return jsonResponse({ id: 'task-fire-1', status: body?.status ?? 'IN_PROGRESS' });
    }

    // Lemon Universe TimeLines
    if (url.includes(':3010/api/timelines/boards/board-tower-fire/notes')) {
      return jsonResponse([
        {
          id: 'note-fire-1',
          boardId: 'board-tower-fire',
          title: 'Запуск витрины Огня',
          text: 'Подключили карточки и свежие баунти.',
          actorId: 'actor-ansy',
          actorName: 'Анси',
          dateKey: '2026-12-02',
          time: '12:00',
          tags: ['fire'],
        },
      ]);
    }
    if (url.includes(':3010/api/timelines/boards/board-tower-fire')) {
      return jsonResponse({ id: 'board-tower-fire', slug: 'tower-fire', title: '🜂 Башня Огня' });
    }
    if (url.includes(':3010/api/timelines/notes') && method === 'POST') {
      return jsonResponse({ id: 'note-created-1', ...body });
    }

    // Lemon Heroes
    if (url.includes(':3050/api/heroes')) {
      return jsonResponse([
        {
          id: 'actor-ansy',
          avatarIcon: 'ansy',
          avatarImageUrl: '/api/media/ansy-hero-img/file/full',
        },
      ]);
    }

    // Lemon Seasons (@lemon/seasons-neurons)
    if (url.includes(':3001/api/v1/feeds/space-tower-')) {
      if (url.includes('/notes')) {
        return jsonResponse({
          total: 1,
          limit: 25,
          offset: 0,
          items: [
            {
              id: 'season-note-1',
              externalId: 'space-task-task-fire-1',
              title: '[FIRE-1] Подключить живой таймлайн',
              rawContent: 'Синхронизировано через @lemon/seasons-neurons',
              type: 'EVENT',
              author: 'Огонь',
              tags: ['lemon-space', 'fire'],
              startDate: '2026-12-02T09:00:00.000Z',
            },
          ],
        });
      }
      return jsonResponse({ id: 'feed-fire-1', slug: 'space-tower-fire' });
    }
    if (url.includes(':3001/api/v1/streams/lemon-space')) {
      return jsonResponse({ id: 'stream-lemon-space', slug: 'lemon-space' });
    }
    if (url.includes(':3001/api/v1/notes/ingest') && method === 'POST') {
      return jsonResponse({
        success: true,
        action: 'CREATED',
        isNew: true,
        noteId: `sn-${recordedCalls.length}`,
        note: body,
      });
    }

    return jsonResponse({ message: `Unhandled mock URL: ${method} ${url}` }, 404);
  };

  beforeAll(async () => {
    space = createSpace({ config: { tickMs: 0 } });
    ensureSeeded(space.service);

    const mod = await Test.createTestingModule({
      controllers: [TowersController],
      providers: [
        { provide: SPACE_TOKEN, useValue: space },
        {
          provide: TowersUpstreamClient,
          useFactory: () => new TowersUpstreamClient({ fetchImpl: mockFetch, timeoutMs: 2000 }),
        },
        {
          provide: TowersSeasonsService,
          useFactory: () => new TowersSeasonsService({ fetchImpl: mockFetch }),
        },
        TowersAggregatorService,
        { provide: APP_FILTER, useClass: DomainExceptionFilter },
      ],
    }).compile();

    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/space/towers returns all 5 canonical towers', async () => {
    const res = await request(app.getHttpServer()).get('/api/space/towers').expect(200);
    expect(res.body).toHaveLength(5);
    expect(res.body.map((t: any) => t.element)).toEqual(['GENESIS', 'EARTH', 'WATER', 'FIRE', 'AIR']);
  });

  it('GET /api/space/towers/fire/workspace aggregates Economy, Tasks, TimeLines, Participants, Open Tasks, and Seasons Feed', async () => {
    offlineMode = false;
    const res = await request(app.getHttpServer()).get('/api/space/towers/fire/workspace').expect(200);

    expect(res.body.tower.element).toBe('FIRE');
    expect(res.body.upstreams.economy.connected).toBe(true);
    expect(res.body.upstreams.tasks.connected).toBe(true);
    expect(res.body.upstreams.timelines.connected).toBe(true);
    expect(res.body.upstreams.seasons.connected).toBe(true);

    // Merged participants deduplicate actor-ansy across ECONOMY + TASKS and include actor-akin
    const ansy = res.body.participants.find((p: any) => p.actorId === 'actor-ansy');
    expect(ansy).toBeTruthy();
    expect(ansy.sources).toEqual(['ECONOMY', 'TASKS']);
    expect(ansy.balances.AP).toBe(450);
    expect(ansy.avatarImageUrl).toBe('/api/media/ansy-hero-img/file/full');
    expect(res.body.participants.some((p: any) => p.actorId === 'actor-akin')).toBe(true);

    // Open tasks unify TASKS TODO + ECONOMY OPEN + local SPACE_KERNEL OPEN
    const sources = new Set(res.body.openTasks.map((t: any) => t.source));
    expect(sources.has('TASKS')).toBe(true);
    expect(sources.has('ECONOMY')).toBe(true);
    expect(sources.has('SPACE_KERNEL')).toBe(true);
    expect(res.body.openTasks.some((t: any) => t.id === 'task-fire-1')).toBe(true);
    expect(res.body.openTasks.some((t: any) => t.id === 'task-fire-2')).toBe(false);

    // TimeLines + Seasons feed history
    expect(res.body.timeline.notes).toHaveLength(1);
    expect(res.body.feedHistory.items).toHaveLength(1);
    expect(res.body.feedHistory.feedSlug).toBe('space-tower-fire');
  });

  it('POST /api/space/towers/fire/open-tasks/:taskId/join assigns performer, logs TimeLine note, and ingests Seasons event', async () => {
    offlineMode = false;
    recordedCalls.length = 0;

    const res = await request(app.getHttpServer())
      .post('/api/space/towers/fire/open-tasks/task-fire-1/join')
      .send({ actorId: 'actor-ansy', displayName: 'Анси', source: 'TASKS' })
      .expect(201);

    expect(res.body.joined).toBe(true);
    expect(recordedCalls.some((c) => c.url.includes('/tasks/task-fire-1/performers') && c.method === 'POST')).toBe(true);
    expect(recordedCalls.some((c) => c.url.includes('/tasks/task-fire-1') && c.method === 'PATCH' && c.body?.status === 'IN_PROGRESS')).toBe(true);
    expect(recordedCalls.some((c) => c.url.includes('/timelines/notes') && c.method === 'POST')).toBe(true);
    expect(recordedCalls.some((c) => c.url.includes('/api/v1/notes/ingest') && c.method === 'POST')).toBe(true);
  });

  it('POST /api/space/towers/fire/feed/sync syncs TimeLine notes, tasks, and transactions via @lemon/seasons-neurons', async () => {
    offlineMode = false;
    const res = await request(app.getHttpServer()).post('/api/space/towers/fire/feed/sync').expect(201);
    expect(res.body.syncedCount).toBe(4);
    expect(res.body.failedCount).toBe(0);
    expect(res.body.feedHistory.connected).toBe(true);
  });

  it('GET /api/space/towers/fire/workspace degrades gracefully when upstreams are offline', async () => {
    offlineMode = true;
    const res = await request(app.getHttpServer()).get('/api/space/towers/fire/workspace').expect(200);
    expect(res.body.upstreams.economy.connected).toBe(false);
    expect(res.body.upstreams.tasks.connected).toBe(false);
    expect(res.body.upstreams.timelines.connected).toBe(false);
    expect(res.body.upstreams.seasons.connected).toBe(false);
    expect(res.body.openTasks.some((t: any) => t.source === 'SPACE_KERNEL')).toBe(true);
    offlineMode = false;
  });

  it('GET /api/space/towers/market aggregates 5 tower summaries, cross-tower openTasks, and lots', async () => {
    offlineMode = false;
    const res = await request(app.getHttpServer()).get('/api/space/towers/market').expect(200);
    expect(res.body.towers).toHaveLength(5);
    expect(res.body.lots).toHaveLength(1);
    expect(res.body.lots[0].id).toBe('lot-1');
    expect(res.body.openTasks.some((t: any) => t.id === 'bounty-40-fire-cards')).toBe(true);
    expect(res.body.openTasks.some((t: any) => t.id === 'task-fire-1')).toBe(true);
  });

  it('POST /api/space/towers/market/lots creates a lot and purchase delegates to Economy', async () => {
    offlineMode = false;
    const created = await request(app.getHttpServer())
      .post('/api/space/towers/market/lots')
      .send({ towerElement: 'AIR', title: 'Новый лот', priceAmount: 100, currency: 'AP' })
      .expect(201);
    expect(created.body.id).toBe('lot-created-1');

    const purchased = await request(app.getHttpServer())
      .post('/api/space/towers/market/lots/lot-1/purchase')
      .send({ actorId: 'actor-arni' })
      .expect(201);
    expect(purchased.body.tx.kind).toBe('LOT_PURCHASE');
  });
});
