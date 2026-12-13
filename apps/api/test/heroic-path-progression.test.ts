import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AchievementsController } from '../src/achievements/achievements.controller';
import { AchievementsService } from '../src/achievements/achievements.service';
import { DomainExceptionFilter } from '../src/api/domain-exception.filter';
import { SPACE_TOKEN } from '../src/api/space.controller';
import { buildSpaceEnvelope } from '../src/bus/space-nats.service';
import { HeroicPathController } from '../src/heroic-path/heroic-path.controller';
import { HeroicPathService } from '../src/heroic-path/heroic-path.service';
import { createSpace, Space } from '../src/kernel/create-space';
import { ensureSeeded } from '../src/kernel/seed';

describe('Extracted Core API: Heroic Path, Multi-Zone Presence, Achievements & XP Ledger', () => {
  let app: INestApplication;
  let space: Space;
  const leveledUpEvents: any[] = [];

  beforeAll(async () => {
    space = createSpace({ autostart: false });
    ensureSeeded(space.service);

    space.kernel.bus.events$('HERO_LEVELED_UP').subscribe((ev) => {
      leveledUpEvents.push(ev);
    });

    const moduleRef = await Test.createTestingModule({
      controllers: [AchievementsController, HeroicPathController],
      providers: [
        { provide: SPACE_TOKEN, useValue: space },
        AchievementsService,
        HeroicPathService,
        { provide: APP_FILTER, useClass: DomainExceptionFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    space.kernel.stop();
    await app.close();
  });

  it('supports multi-zone presence so a hero can work in lemon-seasons and lemon-watchers simultaneously', async () => {
    const heroId = 'actor-test-multi';

    const first = await request(app.getHttpServer())
      .post(`/api/space/heroes/${heroId}/zones`)
      .send({
        zoneId: 'lemon-seasons',
        zoneKind: 'PROJECT',
        title: 'lemon-seasons',
        emoji: '🌿',
        towerElement: 'WATER',
        role: 'Stream Architect',
        currentWorkSummary: 'Собирает DNA-стрим событий',
        activeTaskIds: ['task-ls-1'],
        skillIds: ['reactive-streams'],
        targetPoints: 300,
      })
      .expect(201);

    expect(first.body).toHaveLength(1);

    const second = await request(app.getHttpServer())
      .post(`/api/space/heroes/${heroId}/zones`)
      .send({
        zoneId: 'lemon-watchers',
        zoneKind: 'PROJECT',
        title: 'lemon-watchers',
        emoji: '📡',
        towerElement: 'AIR',
        role: 'Signal Watcher',
        currentWorkSummary: 'Настраивает алерты в реальном времени',
        activeTaskIds: ['task-lw-1'],
        skillIds: ['observability'],
        targetPoints: 250,
      })
      .expect(201);

    expect(second.body).toHaveLength(2);
    expect(second.body.map((z: any) => z.zoneId).sort()).toEqual(['lemon-seasons', 'lemon-watchers']);

    // Leaving one zone keeps the other intact
    const afterLeave = await request(app.getHttpServer())
      .delete(`/api/space/heroes/${heroId}/zones/lemon-watchers`)
      .expect(200);

    expect(afterLeave.body).toHaveLength(1);
    expect(afterLeave.body[0].zoneId).toBe('lemon-seasons');
  });

  it('issues hybrid PathReward (AP + Deliverables + Craft Bonus) with inline group AchievementGrant and idempotent sourceRef', async () => {
    const payload = {
      sourceRef: 'test:reward:dna-bridge-v1',
      title: 'Запуск ДНК-моста с портфолио-кейсом',
      pointId: 'wp-dna-bridge',
      zoneId: 'lemon-seasons',
      taskId: 'task-gen-36-a1d16e',
      towerElement: 'WATER',
      recipientActorIds: ['actor-test-multi', 'actor-test-reviewer'],
      recipientRoles: {
        'actor-test-multi': 'LEAD',
        'actor-test-reviewer': 'REVIEWER',
      },
      apReward: 1000,
      deliverables: [
        {
          kind: 'PORTFOLIO_CASE',
          refId: 'pf-dna-bridge',
          title: 'Кейс: ДНК-мост Streams',
          skillIds: ['reactive-streams', 'api-design'],
        },
        {
          kind: 'ASSET',
          refId: 'asset-dna-diagram',
          title: 'Схема потоков',
          skillIds: ['api-design'],
        },
      ],
      craftBonusPct: 20,
      craftBonusReason: 'Красивая визуальная схема и чистая архитектура',
      economyTxRefs: [
        { actorId: 'actor-test-multi', txId: 'eco-tx-9001', currency: 'AP', amount: 1000 },
      ],
      grantAchievement: {
        code: 'dna-pioneer',
        title: 'Первопроходец ДНК-потоков',
        description: 'Построил и проверил первый сквозной мост событий',
        icon: '🧬',
        rarity: 'MYTHIC', // must normalize to LEGENDARY
        points: 200,
        sourceProject: 'lemon-space',
        reason: 'В награду за запуск ДНК-моста',
      },
    };

    const res1 = await request(app.getHttpServer()).post('/api/space/rewards').send(payload).expect(201);
    const { reward, grants } = res1.body;

    // (100 AP + 35 portfolio + 15 asset) * 1.2 = 180 PP for LEAD, 45 PP for REVIEWER
    expect(reward.ppBreakdown.baseFromAp).toBe(100);
    expect(reward.ppBreakdown.cappedContentPoints).toBe(50);
    expect(reward.ppBreakdown.craftBonusPct).toBe(20);
    expect(reward.perActorPP['actor-test-multi']).toBe(180);
    expect(reward.perActorPP['actor-test-reviewer']).toBe(45);
    expect(reward.portfolioItemIds).toContain('pf-dna-bridge');
    expect(reward.skillIds.sort()).toEqual(['api-design', 'reactive-streams']);
    expect(reward.economyTxRefs[0].txId).toBe('eco-tx-9001');

    expect(grants).toHaveLength(1);
    expect(grants[0].rarity).toBe('LEGENDARY');
    expect(grants[0].recipientActorIds).toEqual(['actor-test-multi', 'actor-test-reviewer']);
    expect(grants[0].rewardId).toBe(reward.id);

    // Idempotent retry with the same sourceRef returns existing reward without doubling XP
    const res2 = await request(app.getHttpServer()).post('/api/space/rewards').send(payload).expect(201);
    expect(res2.body.reward.id).toBe(reward.id);

    // Check traceable XP progression ledger for lead hero (180 PP + 200 achievement = 380 XP -> Lv.3)
    const prog = await request(app.getHttpServer())
      .get('/api/space/heroes/actor-test-multi/progression')
      .expect(200);

    expect(prog.body.overall.totalXp).toBe(380);
    expect(prog.body.overall.level).toBe(3); // Lv1->2 (100), Lv2->3 (150) => 250, remaining 130/220
    expect(prog.body.xpBreakdown.fromPathPoints).toBe(180);
    expect(prog.body.xpBreakdown.fromAchievements).toBe(200);
    expect(prog.body.byTower.WATER.totalXp).toBe(380);
    expect(prog.body.bySkill.map((s: any) => s.skillId)).toContain('reactive-streams');
    const apiSkill = prog.body.bySkill.find((s: any) => s.skillId === 'api-design');
    expect(apiSkill.portfolioItemIds).toContain('pf-dna-bridge');
    expect(prog.body.xpLedger).toHaveLength(2);
    expect(prog.body.xpLedger[0].cumulativeXp).toBe(380);

    // Reviewer got 45 PP + 200 achievement = 245 XP -> Lv.2
    const revProg = await request(app.getHttpServer())
      .get('/api/space/heroes/actor-test-reviewer/progression')
      .expect(200);
    expect(revProg.body.overall.totalXp).toBe(245);
    expect(revProg.body.overall.level).toBe(2);

    // HERO_LEVELED_UP event was emitted and converts to clean flat NATS envelope
    expect(leveledUpEvents.length).toBeGreaterThanOrEqual(2);
    const levelUpEnv = buildSpaceEnvelope(leveledUpEvents[0], ['epoch-cyberpunk']);
    expect(levelUpEnv.topic).toBe('lemon.lemon-space.hero.leveled_up');
    expect(levelUpEnv.payload.actorId).toBeTruthy();
    expect(levelUpEnv.payload.newLevel).toBeGreaterThan(1);
  });

  it('serves unified 1-call Heroic Path and Hero Achievements views for lemon-heroes', async () => {
    const pathRes = await request(app.getHttpServer())
      .get('/api/space/heroes/actor-lemon-coder/path')
      .expect(200);

    expect(pathRes.body.actorId).toBe('actor-lemon-coder');
    expect(pathRes.body.activeZones.length).toBeGreaterThanOrEqual(2);
    expect(pathRes.body.rewards.length).toBeGreaterThanOrEqual(2);
    expect(pathRes.body.achievements.length).toBeGreaterThanOrEqual(2);
    expect(pathRes.body.progression.totalXp).toBeGreaterThan(0);
    expect(pathRes.body.summary.skillsUsedCount).toBeGreaterThanOrEqual(2);

    const achRes = await request(app.getHttpServer())
      .get('/api/space/heroes/actor-lemon-coder/achievements')
      .expect(200);

    expect(achRes.body.actorId).toBe('actor-lemon-coder');
    expect(achRes.body.totalCount).toBeGreaterThanOrEqual(2);
    expect(achRes.body.byRarity.EPIC).toBeGreaterThanOrEqual(1);
    expect(achRes.body.grants.some((g: any) => g.recipientActorIds.length > 1)).toBe(true);
  });
});
