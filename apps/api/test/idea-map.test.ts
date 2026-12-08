import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DomainExceptionFilter } from '../src/api/domain-exception.filter';
import { SPACE_TOKEN } from '../src/api/space.controller';
import { IdeaMapController } from '../src/idea-map/idea-map.controller';
import { IdeaMapService } from '../src/idea-map/idea-map.service';
import { createSpace, Space } from '../src/kernel/create-space';
import { ensureSeeded } from '../src/kernel/seed';
import { TowersUpstreamClient } from '../src/towers/towers-upstream.client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HTTP API /api/space/idea-map', () => {
  let app: INestApplication;
  let space: Space;
  let offlineMode = false;
  const upstreamCalls: Array<{ url: string; method: string; body?: any }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    upstreamCalls.push({ url, method, body });

    if (offlineMode) {
      throw new Error('ECONNREFUSED');
    }

    if (url.includes(':3060/api/boards/space-station-feed-watchers/notes') && method === 'GET') {
      return jsonResponse([
        {
          id: 'lb-note-1',
          title: 'Заметка из lemon-boards',
          content: 'Синхронизация ленты feed-watchers стабильна.',
          style: 'IDEA',
          semanticType: 'proposal',
          actorId: 'aera',
          tags: ['feed-watchers'],
          createdAt: '2026-12-08T10:00:00.000Z',
        },
      ]);
    }
    if (url.includes(':3060/api/boards') && method === 'POST' && !url.endsWith('/notes')) {
      return jsonResponse({ id: 'board-1', slug: body?.slug }, 201);
    }
    if (url.includes(':3060/api/boards/') && url.endsWith('/notes') && method === 'POST') {
      return jsonResponse({ id: 'lb-created-99', ...body }, 201);
    }

    if (url.includes(':3050/api/towers') && !url.includes('/towers/')) {
      return jsonResponse([
        { element: 'AIR', slug: 'air', name: 'Башня Воздуха', emblemUrl: '/assets/towers/air.svg' },
      ]);
    }
    if (url.includes(':3050/api/towers/AIR/assets')) {
      return jsonResponse([{ id: 'asset-air-1', title: 'Шпиль Ветров', icon: '🌬️' }]);
    }
    if (url.includes(':3050/api/towers/AIR/achievements')) {
      return jsonResponse([{ id: 'ach-air-1', title: 'Первая Хроника', points: 50 }]);
    }
    if (url.includes(':3050/api/towers/AIR')) {
      return jsonResponse({ element: 'AIR', slug: 'air', name: 'Башня Воздуха' });
    }

    if (url.includes(':3030/api/tasks') && method === 'GET') {
      return jsonResponse([
        {
          id: 'task-air-1',
          boardId: 'board-tower-air',
          title: 'Синхронизировать поток feed-watchers',
          priority: 'HIGH',
          status: 'IN_PROGRESS',
          todoItems: [{ id: 'td-1', text: 'Подключить RSS', done: true }],
        },
      ]);
    }
    if (url.includes(':3030/api/accounts')) {
      return jsonResponse([{ id: 'acc-1', actorId: 'aera', displayName: 'Аэра', emoji: '🌬️' }]);
    }
    if (url.includes(':3030/api/tasks') && method === 'POST' && !url.includes('/todos/')) {
      return jsonResponse({ id: 'task-created-55', ...body }, 201);
    }
    if (url.includes(':3030/api/tasks/task-air-1/todos/td-1/toggle')) {
      return jsonResponse({ ok: true, id: 'td-1', done: false });
    }

    return jsonResponse({}, 404);
  };

  beforeAll(async () => {
    space = createSpace({ config: { tickMs: 0 } });
    ensureSeeded(space.service);

    const mod = await Test.createTestingModule({
      controllers: [IdeaMapController],
      providers: [
        { provide: SPACE_TOKEN, useValue: space },
        { provide: TowersUpstreamClient, useValue: new TowersUpstreamClient({ fetchImpl: mockFetch }) },
        IdeaMapService,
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

  it('GET /api/space/idea-map возвращает станции (GENESIS + 4 Башни + проекты), точки пути и Зал Славы', async () => {
    const res = await request(app.getHttpServer()).get('/api/space/idea-map').expect(200);
    expect(res.body.world.stations.length).toBeGreaterThanOrEqual(7);
    expect(res.body.world.waypoints.length).toBeGreaterThanOrEqual(4);
    expect(res.body.world.hallOfFame.length).toBeGreaterThanOrEqual(2);
    expect(res.body.world.spaceCenter.theme).toBe('cosmos');
  });

  it('GET /api/space/idea-map/stations/station-feed-watchers/details подтягивает lemon-boards Notes, lemon-tasks и lemon-heroes ассеты', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/space/idea-map/stations/station-feed-watchers/details')
      .expect(200);

    expect(res.body.boardsConnected).toBe(true);
    expect(res.body.heroesConnected).toBe(true);
    expect(res.body.tasksConnected).toBe(true);
    expect(res.body.notes.some((n: any) => n.id === 'lb-note-1')).toBe(true);
    expect(res.body.tasks.some((t: any) => t.id === 'task-air-1')).toBe(true);
    expect(res.body.heroesAssets.some((a: any) => a.id === 'asset-air-1')).toBe(true);
    expect(res.body.heroesAchievements.some((a: any) => a.id === 'ach-air-1')).toBe(true);
  });

  it('POST residents переключает участника на станции с сохранением башенной принадлежности', async () => {
    const joined = await request(app.getHttpServer())
      .post('/api/space/idea-map/stations/station-feed-watchers/residents')
      .send({ actorId: 'flint', name: 'Кремень', emoji: '🪨', towerElement: 'EARTH', action: 'JOIN' })
      .expect(201);

    expect(joined.body.residents.some((r: any) => r.actorId === 'flint' && r.towerElement === 'EARTH')).toBe(true);

    const left = await request(app.getHttpServer())
      .post('/api/space/idea-map/stations/station-feed-watchers/residents')
      .send({ actorId: 'flint', name: 'Кремень', action: 'LEAVE' })
      .expect(201);

    expect(left.body.residents.some((r: any) => r.actorId === 'flint')).toBe(false);
  });

  it('POST notes пишет заметку в lemon-boards и сохраняет локально (и работает при offlineMode)', async () => {
    const online = await request(app.getHttpServer())
      .post('/api/space/idea-map/stations/station-feed-watchers/notes')
      .send({ title: 'Тест заметки', content: 'Запись через плоский список', style: 'IDEA', semanticType: 'proposal' })
      .expect(201);

    expect(online.body.syncedToBoards).toBe(true);
    expect(online.body.note.id).toBe('lb-created-99');

    offlineMode = true;
    const offline = await request(app.getHttpServer())
      .post('/api/space/idea-map/stations/station-feed-watchers/notes')
      .send({ content: 'Офлайн заметка сохраняется локально в журнале', style: 'STICKY', semanticType: 'thought' })
      .expect(201);

    expect(offline.body.syncedToBoards).toBe(false);
    expect(offline.body.note.content).toContain('Офлайн заметка');
    offlineMode = false;
  });

  it('Heroic Path: ветвление, неограниченные апрувы, переключение этапа, превращение в Станцию и Зал Славы', async () => {
    const created = await request(app.getHttpServer())
      .post('/api/space/idea-map/waypoints')
      .send({
        title: 'Нейро-роутер событий',
        parentId: 'wp-dna-bridge',
        originStationId: 'station-water',
        rationale: 'Нужна отдельная ветка для обкатки правил маршрутизации.',
        curatorName: 'Аква',
      })
      .expect(201);

    const wpId = created.body.id as string;
    expect(created.body.stage).toBe('idea');

    for (let i = 1; i <= 4; i++) {
      await request(app.getHttpServer())
        .post(`/api/space/idea-map/waypoints/${wpId}/approvals`)
        .send({ actorName: `Dev-${i}`, verdict: 'APPROVED', note: `Апрув #${i}` })
        .expect(201);
    }

    const staged = await request(app.getHttpServer())
      .patch(`/api/space/idea-map/waypoints/${wpId}/stage`)
      .send({ stage: 'done' })
      .expect(200);
    expect(staged.body.approvals).toHaveLength(4);
    expect(staged.body.stage).toBe('done');

    const promoted = await request(app.getHttpServer())
      .post(`/api/space/idea-map/waypoints/${wpId}/promote`)
      .send({ title: 'Станция Нейро-Роутер' })
      .expect(201);
    expect(promoted.body.kind).toBe('project');
    expect(promoted.body.promotedFromWaypointId).toBe(wpId);

    const hof = await request(app.getHttpServer())
      .post(`/api/space/idea-map/waypoints/${wpId}/hall-of-fame`)
      .send({ rewardText: '+300 AP · Орден Маршрутизаторов', nextEpochTitle: 'Эпоха 4: Поток' })
      .expect(201);
    expect(hof.body.approvalCount).toBe(4);
    expect(space.kernel.world.spaceCenter.epochTitle).toBe('Эпоха 4: Поток');
  });

  it('PATCH /api/space/idea-map/center переключает тему и радио в центре космоса', async () => {
    const res = await request(app.getHttpServer())
      .patch('/api/space/idea-map/center')
      .send({ theme: 'jungle', radioPlaying: true })
      .expect(200);
    expect(res.body.theme).toBe('jungle');
    expect(res.body.radioPlaying).toBe(true);
  });
});
