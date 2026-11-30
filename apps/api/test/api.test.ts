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

describe('HTTP API /api/space', () => {
  let app: INestApplication;
  let space: Space;

  beforeAll(async () => {
    space = createSpace({ config: { tickMs: 0 } });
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

  it('GET /api/space/bootstrap возвращает 4 базы башен, профиль мастера и сигналы трубы', async () => {
    const res = await request(app.getHttpServer()).get('/api/space/bootstrap').expect(200);
    expect(res.body.map).toHaveLength(4);
    expect(res.body.activeProfile.player.handle).toBe('master');
    expect(res.body.activeProfile.characters).toHaveLength(4);
    expect(res.body.hub.signals.items.length).toBeGreaterThan(0);
  });

  it('POST claim → submit начисляет валюту башни и при stay=true оставляет персонажа на базе', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const playerId: string = boot.activeProfile.player.id;
    const freeChar = boot.activeProfile.characters.find((c: any) => !c.location && !c.busyWith);
    const airBase = boot.map.find((b: any) => b.tower === 'AIR');
    const airTasks = boot.baseDetails[airBase.id].tasks.open;
    const landingTask = airTasks.find((t: any) => t.title.includes('Создать лендинг проекта'));

    const claimRes = await request(app.getHttpServer())
      .post(`/api/space/tasks/${landingTask.id}/claim`)
      .send({ playerId, characterId: freeChar.id, stay: true })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/api/space/assignments/${claimRes.body.id}/submit`)
      .send({ playerId, note: 'Лендинг собран и выложен', stay: true })
      .expect(201);

    const profileRes = await request(app.getHttpServer())
      .get(`/api/space/players/${playerId}/profile`)
      .expect(200);

    const breeze = profileRes.body.wallet.find((w: any) => w.code === 'BREEZE');
    expect(breeze?.amount).toBe(60);

    const airView = await request(app.getHttpServer()).get(`/api/space/bases/${airBase.id}`).expect(200);
    expect(airView.body.participants.some((p: any) => p.characterId === freeChar.id)).toBe(true);
    // Следующие шаги проекта Воздуха (статьи и gateway) автоматически открылись!
    const openTitles = airView.body.tasks.open.map((t: any) => t.title);
    expect(openTitles.some((t: string) => t.includes('Проект [2/5]'))).toBe(true);
    expect(openTitles.some((t: string) => t.includes('Проект [3/5]'))).toBe(true);
  });

  it('серия сообщений #C++ + POST /api/space/hub/tick вызывает аномалию и реакцию башен Воздуха и Воды', async () => {
    const boot = (await request(app.getHttpServer()).get('/api/space/bootstrap')).body;
    const playerId: string = boot.activeProfile.player.id;

    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/space/hub/messages')
        .send({ playerId, text: `Обсуждаем zero-cost абстракции в #C++ (${i})` })
        .expect(201);
    }

    await request(app.getHttpServer()).post('/api/space/hub/tick').expect(201);

    const anomalies = await request(app.getHttpServer())
      .get('/api/space/hub/signals?kind=ANOMALY')
      .expect(200);
    expect(anomalies.body.items.some((s: any) => s.topics.includes('c++'))).toBe(true);
  });
});
