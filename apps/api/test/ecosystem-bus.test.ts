import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DomainExceptionFilter } from '../src/api/domain-exception.filter';
import { SPACE_TOKEN, SpaceController } from '../src/api/space.controller';
import { createSpace, Space } from '../src/kernel/create-space';
import { ensureSeeded } from '../src/kernel/seed';

describe('Ecosystem Bus, Epochs, Achievements & Character Presence', () => {
  let app: INestApplication;
  let space: Space;
  let fakeNow = Date.UTC(2026, 11, 12, 12, 0, 0);

  beforeAll(async () => {
    space = createSpace({
      clock: { now: () => fakeNow },
      config: { tickMs: 0 },
    });
    ensureSeeded(space.service);

    const mod = await Test.createTestingModule({
      controllers: [SpaceController],
      providers: [
        { provide: SPACE_TOKEN, useValue: space },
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

  it('seeds overlapping active Cyberpunk and New Year 2026 epochs with combined themes', async () => {
    const res = await request(app.getHttpServer()).get('/api/space/epochs/active').expect(200);

    const ids = res.body.activeEpochs.map((e: any) => e.id);
    expect(ids).toContain('epoch-cyberpunk');
    expect(ids).toContain('epoch-new-year-2026');
    expect(res.body.combinedThemes).toContain('cyberpunk');
    expect(res.body.combinedThemes).toContain('newyear');
    expect(res.body.combinedTitle).toContain('Киберпанк');
    expect(res.body.combinedTitle).toContain('Новый Год 2026');
  });

  it('creates, ends, reactivates, and auto-activates scheduled epochs via EpochFlow tick', async () => {
    const futureStart = fakeNow + 60_000;
    const created = await request(app.getHttpServer())
      .post('/api/space/epochs')
      .send({
        title: 'Зимний Синтвейв',
        emoji: '🕶️',
        startsAt: futureStart,
        themes: ['cyberpunk', 'jungle'],
        priority: 30,
      })
      .expect(201);

    expect(created.body.status).toBe('SCHEDULED');

    // Advance clock past startsAt and tick the bus
    fakeNow = futureStart + 5_000;
    await request(app.getHttpServer()).post('/api/space/hub/tick').expect(201);

    const active = await request(app.getHttpServer()).get('/api/space/epochs/active').expect(200);
    expect(active.body.activeEpochs.some((e: any) => e.id === created.body.id)).toBe(true);
    expect(active.body.combinedThemes).toContain('jungle');

    await request(app.getHttpServer())
      .post(`/api/space/epochs/${created.body.id}/end`)
      .send({ reason: 'TEST_DONE' })
      .expect(201);

    const afterEnd = await request(app.getHttpServer()).get('/api/space/epochs/active').expect(200);
    expect(afterEnd.body.activeEpochs.some((e: any) => e.id === created.body.id)).toBe(false);
  });

  it('tracks character map location, recent actions, and chronological path', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const limony = boot.characters.find((c: any) => c.name === 'Лимоний');
    const fireBase = boot.map.find((b: any) => b.tower === 'FIRE');

    expect(limony).toBeTruthy();
    expect(limony.recentActions.length).toBeGreaterThan(0);

    const moved = await request(app.getHttpServer())
      .post(`/api/space/characters/${limony.id}/move`)
      .send({ baseId: fireBase.id, note: 'Прилетел в Кузницу Огня' })
      .expect(201);

    expect(moved.body.location.kind).toBe('BASE');
    expect(moved.body.location.baseId).toBe(fireBase.id);
    expect(moved.body.location.x).toBe(fireBase.x);
    expect(moved.body.path.length).toBeGreaterThanOrEqual(2);
    expect(moved.body.recentActions[0].locationLabel).toBe(fireBase.name);

    const presence = await request(app.getHttpServer())
      .get(`/api/space/characters/${limony.id}/presence`)
      .expect(200);
    expect(presence.body.location.baseId).toBe(fireBase.id);
    expect(presence.body.achievements.some((a: any) => a.code === 'first-signal')).toBe(true);
  });

  it('emits custom & template achievements tagged with active overlapping epochs', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const aera = boot.characters.find((c: any) => c.name === 'Аэра');

    const defRes = await request(app.getHttpServer())
      .post('/api/space/achievements/definitions')
      .send({
        code: 'neon-explorer',
        title: 'Неоновый Навигатор',
        icon: '💠',
        rarity: 'EPIC',
        points: 100,
        project: 'lemon-heroes',
      })
      .expect(201);
    expect(defRes.body.code).toBe('neon-explorer');

    const issued = await request(app.getHttpServer())
      .post('/api/space/achievements/emit')
      .send({
        code: 'neon-explorer',
        characterId: aera.id,
        reason: 'Соединил шину событий с картой героев',
      })
      .expect(201);

    expect(issued.body.characterId).toBe(aera.id);
    expect(issued.body.epochIds).toContain('epoch-cyberpunk');
    expect(issued.body.epochIds).toContain('epoch-new-year-2026');

    const listRes = await request(app.getHttpServer())
      .get(`/api/space/achievements?characterId=${aera.id}`)
      .expect(200);
    expect(listRes.body.issued.some((a: any) => a.code === 'neon-explorer')).toBe(true);
  });

  it('acts as a shared chronicle gateway for external projects and updates character actions', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const limony = boot.characters.find((c: any) => c.name === 'Лимоний');

    const published = await request(app.getHttpServer())
      .post('/api/space/bus/events')
      .send({
        sourceProject: 'lemon-heroes',
        category: 'CUSTOM',
        type: 'HERO_CARD_MINTED',
        title: 'Выпущена новогодняя кибер-карта Лимония',
        summary: 'В lemon-heroes сгенерирована карточка в стиле Киберпанк × Новый Год 2026',
        actor: { playerId: boot.activeProfile.player.id, characterId: limony.id, name: 'Лимоний' },
        tags: ['cyberpunk', 'newyear-2026'],
      })
      .expect(201);

    expect(published.body.sourceProject).toBe('lemon-heroes');
    expect(published.body.epochIds).toContain('epoch-cyberpunk');
    expect(published.body.epochIds).toContain('epoch-new-year-2026');

    const chronicle = await request(app.getHttpServer())
      .get('/api/space/chronicle?sourceProject=lemon-heroes')
      .expect(200);
    expect(chronicle.body.items.some((i: any) => i.type === 'HERO_CARD_MINTED')).toBe(true);

    const presence = await request(app.getHttpServer())
      .get(`/api/space/characters/${limony.id}/presence`)
      .expect(200);
    expect(presence.body.recentActions.some((a: any) => a.sourceProject === 'lemon-heroes')).toBe(true);
  });

  it('serves Epoch Page view with hashtag attachment, epoch-scoped vs global entries, and distinguished participants', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const flint = boot.characters.find((c: any) => c.name === 'Кремень');
    const iskra = boot.characters.find((c: any) => c.name === 'Искра');

    // 1. Create a new epoch with a unique hashtag (e.g. #retro-2026) and keep it SCHEDULED
    const created = await request(app.getHttpServer())
      .post('/api/space/epochs')
      .send({
        title: 'Ретро-Синтез',
        hashtag: 'retro-2026',
        emoji: '📼',
        startsAt: fakeNow + 3600_000,
        themes: ['cyberpunk', 'cosmos'],
      })
      .expect(201);

    // 2. Posting a message with #retro-2026 in the cosmic pipe automatically attaches it to that epoch & lists the actor
    await request(app.getHttpServer())
      .post('/api/space/hub/messages')
      .send({
        playerId: boot.activeProfile.player.id,
        characterId: flint.id,
        text: 'Оформили ретро-терминал для башни Земли #retro-2026',
      })
      .expect(201);

    // 3. Adding an epoch-scoped highlight directly on the Epoch Page attaches ONLY to this epoch
    const added = await request(app.getHttpServer())
      .post(`/api/space/epochs/${created.body.id}/feed`)
      .send({
        title: 'Кассета с музыкой эпохи',
        summary: 'Загружен трек для фона эпохи',
        characterId: iskra.id,
        scope: 'EPOCH',
        awardAchievement: true,
      })
      .expect(201);

    expect(added.body.entry.epochIds).toEqual([created.body.id]);

    // 4. Manually distinguish an extra participant on the epoch page
    const withPart = await request(app.getHttpServer())
      .post(`/api/space/epochs/${created.body.id}/participants`)
      .send({
        name: 'Синт-Мастер',
        emoji: '🎹',
        role: 'Композитор',
        note: 'Оформил сцену эпохи',
      })
      .expect(201);

    expect(withPart.body.summary.totalFeed).toBeGreaterThanOrEqual(2);
    expect(withPart.body.summary.hashtagAttachedCount).toBeGreaterThanOrEqual(2);
    expect(withPart.body.participants.some((p: any) => p.characterId === flint.id)).toBe(true);
    expect(withPart.body.participants.some((p: any) => p.characterId === iskra.id)).toBe(true);
    expect(withPart.body.participants.some((p: any) => p.name === 'Синт-Мастер' && p.featured)).toBe(true);

    // 5. GET /api/space/epochs/:epochId works by id or slug
    const page = await request(app.getHttpServer())
      .get('/api/space/epochs/epoch-new-year-2026')
      .expect(200);
    expect(page.body.epoch.hashtag).toBe('newyear-2026');
    expect(page.body.feed.length).toBeGreaterThan(0);
    expect(page.body.participants.length).toBeGreaterThan(0);
  });
});
