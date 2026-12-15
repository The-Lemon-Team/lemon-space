import { describe, expect, it } from 'vitest';
import { AchievementsService } from '../src/achievements/achievements.service';
import { GodModeService } from '../src/godmode/godmode.service';
import { HeroicPathService } from '../src/heroic-path/heroic-path.service';
import { InMemoryJournal } from '../src/journal/journal';
import { createSpace } from '../src/kernel/create-space';
import { ensureSeeded } from '../src/kernel/seed';

describe('Lemon Space GodMode & Reversible Test Sessions', () => {
  function setup() {
    const space = createSpace({ journal: new InMemoryJournal() });
    ensureSeeded(space.service);
    const achievements = new AchievementsService(space);
    const heroicPath = new HeroicPathService(space, achievements);
    const godmode = new GodModeService(space, heroicPath, achievements);
    return { space, achievements, heroicPath, godmode };
  }

  it('simulates multi-station tasks (lemon-seasons -> lemon-boards), isolates via includeTest toggle, and rolls back cleanly', () => {
    const { heroicPath, achievements, godmode } = setup();
    const actorId = 'actor-berkhoven';
    const sessionId = 'gm-sess-seasons-boards';

    const baseline = heroicPath.getHeroPath(actorId, { includeTest: false });
    const baseXp = baseline.progression.totalXp;

    const r1 = godmode.simulateStationTasks({
      actorId,
      stationId: 'lemon-seasons',
      count: 5,
      xpPerTask: 100,
      apPerTask: 25,
      moveMode: 'teleport',
      isTest: true,
      testSessionId: sessionId,
    });
    expect(r1.createdWaypointIds).toHaveLength(5);
    expect(r1.totalXpAwarded).toBeGreaterThan(0);

    const r2 = godmode.simulateStationTasks({
      actorId,
      stationId: 'lemon-boards',
      count: 10,
      xpPerTask: 80,
      apPerTask: 20,
      moveMode: 'teleport',
      isTest: true,
      testSessionId: sessionId,
    });
    expect(r2.createdWaypointIds).toHaveLength(10);

    // Grant test achievement in same session
    const grant = achievements.grantAchievement({
      code: 'forge-tester',
      title: 'Испытатель Forge',
      points: 50,
      recipientActorIds: [actorId],
      isTest: true,
      testSessionId: sessionId,
    });
    expect(grant.id).toBeTruthy();

    // Direct GodMode XP bump in same session
    const xpRes = godmode.adjustHeroXp({
      actorId,
      xpDelta: 250,
      reason: 'Boost XP for level test',
      isTest: true,
      testSessionId: sessionId,
    });
    expect(xpRes.xpDelta).toBe(250);

    // With toggle OFF (includeTest=false): strictly unchanged!
    const hiddenPath = heroicPath.getHeroPath(actorId, { includeTest: false });
    expect(hiddenPath.progression.totalXp).toBe(baseXp);
    expect(hiddenPath.points.filter((p) => p.id.startsWith('wp-gm-'))).toHaveLength(0);
    expect(hiddenPath.achievements.some((a) => a.code === 'forge-tester')).toBe(false);

    // With toggle ON (includeTest=true): all 15 tasks + XP + achievement + active zone visible!
    const visiblePath = heroicPath.getHeroPath(actorId, { includeTest: true });
    expect(visiblePath.progression.totalXp).toBeGreaterThan(baseXp + 1000);
    expect(visiblePath.points.filter((p) => p.id.startsWith('wp-gm-'))).toHaveLength(15);
    expect(visiblePath.achievements.some((a) => a.code === 'forge-tester')).toBe(true);
    expect(visiblePath.activeZones.some((z) => z.zoneId === 'lemon-boards')).toBe(true);

    // Sessions list shows ACTIVE session
    const activeSessions = godmode.listTestSessions();
    const sess = activeSessions.find((s) => s.sessionId === sessionId)!;
    expect(sess.status).toBe('ACTIVE');
    expect(sess.waypointsCount).toBe(15);
    expect(sess.achievementsCount).toBe(1);
    expect(sess.xpAdjustmentsCount).toBe(1);

    // Rollback session -> even with includeTest=true, everything is cleanly reverted!
    const rb = godmode.rollbackTestSession(sessionId, 'QA complete');
    expect(rb.reverted).toBe(true);
    expect(rb.alreadyReverted).toBe(false);

    const afterRollback = heroicPath.getHeroPath(actorId, { includeTest: true });
    expect(afterRollback.progression.totalXp).toBe(baseXp);
    expect(afterRollback.points.filter((p) => p.id.startsWith('wp-gm-'))).toHaveLength(0);
    expect(afterRollback.achievements.some((a) => a.code === 'forge-tester')).toBe(false);
    expect(afterRollback.activeZones.some((z) => z.zoneId === 'lemon-boards')).toBe(false);
  });

  it('syncs rollback from Lemon Economy NATS test_session_rolled_back event and supports achievement revoke', () => {
    const { heroicPath, achievements, godmode } = setup();
    const actorId = 'actor-yuka';
    const sessionId = 'gm-nats-sync-1';

    heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      domain: 'economy',
      event: 'transaction_posted',
      payload: {
        tx: {
          id: 'tx-test-1',
          kind: 'TEST_GRANT',
          txMode: 'TEST',
          testSessionId: sessionId,
          currency: 'AP',
          amount: 100,
          towerElement: 'EARTH',
          reason: 'Test AP grant',
          entries: [
            { accountId: 'acc:system:test-faucet', delta: -100, role: 'SOURCE' },
            { accountId: `acc:char:${actorId}`, delta: 100, role: 'PERFORMER' },
          ],
        },
      },
    });

    expect(heroicPath.getHeroProgression(actorId, { includeTest: false }).overall.totalXp).toBe(0);
    expect(heroicPath.getHeroProgression(actorId, { includeTest: true }).overall.totalXp).toBeGreaterThan(0);

    // NATS rollback event from lemon-economy automatically reverts Space test session
    heroicPath.handleExternalBusEvent({
      sourceApp: 'lemon-economy',
      domain: 'economy',
      event: 'test_session_rolled_back',
      payload: { sessionId, reason: 'Rollback from economy' },
    });

    expect(heroicPath.getHeroProgression(actorId, { includeTest: true }).overall.totalXp).toBe(0);

    // Live achievement grant + direct revoke
    const liveGrant = achievements.grantAchievement({
      code: 'temp-badge',
      title: 'Временный значок',
      points: 30,
      recipientActorIds: [actorId],
    });
    expect(achievements.getHeroAchievements(actorId).totalCount).toBe(1);
    achievements.revokeAchievement({ grantId: liveGrant.id });
    expect(achievements.getHeroAchievements(actorId).totalCount).toBe(0);

    // Target level set
    const lvlRes = godmode.adjustHeroXp({ actorId, targetLevel: 3, isTest: false, reason: 'Live GM boost' });
    expect(lvlRes.after.level).toBe(3);
  });
});
