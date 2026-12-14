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

  it('serves global Space Presence Map with all heroes, stations, waypoints and supports zone/tower filters', async () => {
    const allRes = await request(app.getHttpServer())
      .get('/api/space/heroes/presence')
      .expect(200);

    expect(allRes.body.heroes.length).toBeGreaterThanOrEqual(3);
    expect(allRes.body.stations.length).toBeGreaterThanOrEqual(1);
    expect(allRes.body.waypoints.length).toBeGreaterThanOrEqual(1);
    expect(allRes.body.summary.totalHeroes).toBe(allRes.body.heroes.length);

    const coder = allRes.body.heroes.find((h: any) => h.actorId === 'actor-lemon-coder');
    expect(coder).toBeDefined();
    expect(coder.activeZones.length).toBeGreaterThanOrEqual(2);
    expect(coder.primaryZone).toBeTruthy();
    expect(coder.achievementsCount).toBeGreaterThanOrEqual(2);

    const fireRes = await request(app.getHttpServer())
      .get('/api/space/heroes/presence?towerElement=FIRE')
      .expect(200);
    expect(fireRes.body.filters.towerElement).toBe('FIRE');
    expect(fireRes.body.heroes.some((h: any) => h.actorId === 'actor-lemon-coder')).toBe(true);

    const zoneRes = await request(app.getHttpServer())
      .get('/api/space/heroes/presence?zoneId=station-genesis')
      .expect(200);
    expect(zoneRes.body.filters.zoneId).toBe('station-genesis');
    expect(zoneRes.body.heroes.some((h: any) => h.actorId === 'actor-lemon-coder')).toBe(true);
    expect(zoneRes.body.zones.some((z: any) => z.zoneId === 'station-genesis')).toBe(true);

    const singleZones = await request(app.getHttpServer())
      .get('/api/space/heroes/actor-lemon-coder/zones')
      .expect(200);
    expect(singleZones.body.length).toBeGreaterThanOrEqual(2);
  });

  it('auto-issues idempotent PathReward and HERO_LEVELED_UP on inbound lemon-economy AP REWARD events (HPB-1)', async () => {
    const heroicPath = app.get(HeroicPathService);
    const heroId = 'actor-auto-eco-qa';

    // Non-character MINT (e.g. acc:emitter) must be ignored
    const emitterRes = heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      projectSlug: 'lemon-space',
      domain: 'economy',
      event: 'transaction_posted',
      payload: {
        tx: {
          id: 'tx-mint-emitter-1',
          kind: 'MINT',
          currency: 'AP',
          amount: 1500,
          entries: [{ accountId: 'acc:emitter', ownerId: 'genesis-emitter', delta: 1500 }],
        },
      },
    });
    expect(emitterRes).toHaveLength(0);

    // Task #1 payout: 700 AP -> 70 PP (Lv.1, 70/100)
    const r1 = heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      projectSlug: 'lemon-space',
      domain: 'economy',
      event: 'transaction_posted',
      payload: {
        tx: {
          id: 'tx-eco-auto-1',
          kind: 'REWARD',
          currency: 'AP',
          amount: 700,
          towerElement: 'FIRE',
          taskId: 'bounty-auto-1',
          reason: 'Авто-награда #1',
          entries: [
            { accountId: 'acc:emitter', ownerId: 'genesis-emitter', delta: -700, role: 'SOURCE' },
            { accountId: `acc:char:${heroId}`, ownerId: heroId, delta: 700, role: 'PERFORMER' },
          ],
        },
      },
    });
    expect(r1).toHaveLength(1);
    expect(r1[0].perActorPP[heroId]).toBe(70);

    // Duplicate delivery of the exact same transaction must be idempotent
    const r1Dup = heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      projectSlug: 'lemon-space',
      domain: 'economy',
      event: 'transaction_posted',
      payload: {
        tx: {
          id: 'tx-eco-auto-1',
          kind: 'REWARD',
          currency: 'AP',
          amount: 700,
          towerElement: 'FIRE',
          entries: [{ accountId: `acc:char:${heroId}`, ownerId: heroId, delta: 700, role: 'PERFORMER' }],
        },
      },
    });
    expect(r1Dup[0].id).toBe(r1[0].id);

    const p1 = await request(app.getHttpServer()).get(`/api/space/heroes/${heroId}/progression`).expect(200);
    expect(p1.body.overall.level).toBe(1);
    expect(p1.body.overall.totalXp).toBe(70);

    // Task #2 payout: 400 AP -> 40 PP => 110 XP total -> Lv.2!
    const r2 = heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      projectSlug: 'lemon-space',
      domain: 'economy',
      event: 'transaction_posted',
      payload: {
        tx: {
          id: 'tx-eco-auto-2',
          kind: 'REWARD',
          currency: 'AP',
          amount: 400,
          towerElement: 'EARTH',
          taskId: 'bounty-auto-2',
          reason: 'Авто-награда #2',
          entries: [
            { accountId: 'acc:emitter', ownerId: 'genesis-emitter', delta: -400, role: 'SOURCE' },
            { accountId: `acc:char:${heroId}`, ownerId: heroId, delta: 400, role: 'PERFORMER' },
          ],
        },
      },
    });
    expect(r2).toHaveLength(1);

    const p2 = await request(app.getHttpServer()).get(`/api/space/heroes/${heroId}/progression`).expect(200);
    expect(p2.body.overall.level).toBe(2);
    expect(p2.body.overall.totalXp).toBe(110);
    expect(p2.body.byTower.FIRE.totalXp).toBe(70);
    expect(p2.body.byTower.EARTH.totalXp).toBe(40);
    expect(leveledUpEvents.some((ev) => ev.data?.actorId === heroId && ev.data?.newLevel === 2)).toBe(true);

    // Batch levels endpoint (HPB-5) includes heroId at Lv.2
    const levelsRes = await request(app.getHttpServer()).get('/api/space/heroes/levels').expect(200);
    expect(levelsRes.body[heroId]?.level).toBe(2);
    expect(levelsRes.body[heroId]?.totalXp).toBe(110);
  });

  it('does not emit duplicate HERO_LEVELED_UP when PathReward includes inline grantAchievement (HPB-6)', async () => {
    const heroId = 'actor-no-dup-lvlup';
    const beforeCount = leveledUpEvents.filter((ev) => ev.data?.actorId === heroId).length;
    expect(beforeCount).toBe(0);

    // Achievement grants 120 XP (Lv.1 -> Lv.2), PathReward adds 50 PP (total 170 XP, still Lv.2 since Lv.3 needs 250)
    await request(app.getHttpServer())
      .post('/api/space/rewards')
      .send({
        sourceRef: 'test:no-dup-lvlup:1',
        title: 'Награда с inline достижением без дубля уровня',
        recipientActorIds: [heroId],
        apReward: 500, // 50 PP
        grantAchievement: {
          code: 'no-dup-ach',
          title: 'Первый рывок',
          description: 'Переводит героя на Lv.2 сам по себе',
          icon: '🏅',
          rarity: 'RARE',
          points: 120,
        },
      })
      .expect(201);

    const eventsForHero = leveledUpEvents.filter((ev) => ev.data?.actorId === heroId);
    expect(eventsForHero).toHaveLength(1);
    expect(eventsForHero[0].data.prevLevel).toBe(1);
    expect(eventsForHero[0].data.newLevel).toBe(2);
  });

  it('supports Soft-Archive (HERO_RETIRED: vacates zones, preserves XP), Restore, and Purge (voids test XP) (HPB-14)', async () => {
    const retiredHero = 'actor-retire-qa';
    const purgedHero = 'actor-purge-qa';

    // Put both heroes in a zone and award 120 XP (Lv.2)
    for (const id of [retiredHero, purgedHero]) {
      await request(app.getHttpServer())
        .post(`/api/space/heroes/${id}/zones`)
        .send({ zoneId: 'station-earth', zoneKind: 'TOWER', title: 'Earth', towerElement: 'EARTH' })
        .expect(201);
      await request(app.getHttpServer())
        .post('/api/space/rewards')
        .send({
          sourceRef: `test:lifecycle:${id}`,
          title: 'Жизненный цикл героя',
          zoneId: 'station-earth',
          towerElement: 'EARTH',
          recipientActorIds: [id],
          apReward: 1200,
        })
        .expect(201);
    }

    // Retire hero -> zones vacated, excluded from active presence, XP & level preserved!
    const retRes = await request(app.getHttpServer())
      .post(`/api/space/heroes/${retiredHero}/retire`)
      .send({ reason: 'Зал Памяти QA' })
      .expect(201);
    expect(retRes.body.status).toBe('ARCHIVED');
    expect(retRes.body.activeZonesCount).toBe(0);
    expect(retRes.body.progression.level).toBe(2);
    expect(retRes.body.progression.totalXp).toBe(120);

    const presAfterRetire = await request(app.getHttpServer()).get('/api/space/heroes/presence').expect(200);
    expect(presAfterRetire.body.heroes.some((h: any) => h.actorId === retiredHero)).toBe(false);

    const levelsAfterRetire = await request(app.getHttpServer()).get('/api/space/heroes/levels').expect(200);
    expect(levelsAfterRetire.body[retiredHero]?.level).toBe(2);

    // Restore retired hero
    const restRes = await request(app.getHttpServer())
      .post(`/api/space/heroes/${retiredHero}/restore`)
      .expect(201);
    expect(restRes.body.status).toBe('ACTIVE');
    expect(restRes.body.progression.totalXp).toBe(120);

    // Purge test hero -> zones vacated, excluded from levels & presence, XP voided to 0
    const purgeRes = await request(app.getHttpServer())
      .post(`/api/space/heroes/${purgedHero}/purge`)
      .send({ reason: 'Очистка тестового героя' })
      .expect(201);
    expect(purgeRes.body.status).toBe('PURGED');
    expect(purgeRes.body.progression.totalXp).toBe(0);
    expect(purgeRes.body.progression.level).toBe(1);

    const levelsAfterPurge = await request(app.getHttpServer()).get('/api/space/heroes/levels').expect(200);
    expect(levelsAfterPurge.body[purgedHero]).toBeUndefined();
  });
});
