import test from 'node:test';
import assert from 'node:assert/strict';
import { firstMainTurn, defeatMainHero, mainRound, restoreMain } from './journey-main-helper.mjs';
import {
  confirmSecondCamp as confirmCamp,
  readBackup,
  readSession,
  scenarioInput,
  ok,
  drainPhase,
  cycleCommand,
} from './adventure3-startup-helper.mjs';
import { attachFourthOpening } from './fixtures/fourth-opening.mjs';

test('third camp starts the fourth adventure and preserves three earlier outcomes after restore', async (t) => {
  const r = await firstMainTurn(t, {
    a2Outcome: 'failure',
    edit: (dep) => attachFourthOpening(dep),
  });
  await defeatMainHero(r);
  await mainRound(r);
  const camp = await readSession(r.host);
  assert.equal(camp.scenario.conclusion.outcome, 'failure');
  assert.equal(camp.scenario.campContinuation, true);
  const s = await confirmCamp(r);
  const before = (await readBackup(r.host)).payload.state;
  await ok(
    scenarioInput(r.host, r.player, {
      kind: 'camp-depart',
      offerFingerprint: s.campDeparture.fingerprint,
      agreed: true,
    }),
  );
  const owners = new Set();
  await drainPhase(r, {
    onBoundary: async (view) => {
      const sc = view.scenario;
      assert.equal(sc.pack.identity.adventureId, 4);
      assert.ok(!('secretA' in sc.globals) && !('secretB' in sc.globals));
      assert.ok(!JSON.stringify(sc).includes('Esclusivo del successo'));
      const p = view.physical?.active;
      if (p?.mode === 'scout') {
        assert.deepEqual(p.options, []);
        owners.add(p.actorPlayerId);
        for (const actor of r.actors) {
          const own = await (await r.host.request('/api/session', undefined, actor.cookie)).json();
          assert.equal(
            own.physical.active.options.length,
            actor.body.player.id === p.actorPlayerId ? 3 : 0,
          );
        }
      }
    },
  });
  assert.equal(owners.size, 3);
  const ready = await readSession(r.host);
  assert.equal(ready.scenario.globals.battleThreat, 5);
  assert.equal(ready.scenario.battle.placements.length, 22);
  assert.equal(ready.scenario.objective.id, 0);
  assert.equal(ready.round.number, 1);
  assert.ok(ready.preparation.heroes.every((h) => h.inspiration >= 1));
  const heroId = ready.preparation.heroes.find(
    (h) => h.playerId === r.player.body.player.id,
  ).heroId;
  await ok(cycleCommand(r, 'START_TURN', { heroId }, r.player));
  for (const [round, threat, next] of [
    [2, 11, 26],
    [3, 17, 26],
    [4, 23, 26],
    [5, 29, 34],
  ]) {
    const view = await mainRound(r);
    assert.equal(view.round.number, round);
    assert.equal(view.round.phase, 'action');
    assert.equal(view.scenario.battleRound.threat, threat);
    assert.equal(view.scenario.threats[0].threshold, next);
  }
  const backup = await readBackup(r.host);
  const end = backup.payload.state;
  assert.equal(end.round.activeHeroId, null);
  const children = end.physical.runs.flatMap((r) => r.program?.children ?? []);
  assert.equal(children.filter((c) => c.kind === 'rally-scout').length, 12);
  assert.equal(children.filter((c) => c.kind === 'discard-one-boon').length, 3);
  assert.deepEqual(
    children.filter((c) => c.kind === 'group-suffer'),
    [
      {
        kind: 'group-suffer',
        heroes: [0, 1, 2],
        hero: 0,
        family: 'fear',
        amount: 3,
        face: 'faceup',
        negate: 'spirit',
      },
    ],
  );
  assert.deepEqual(end.episodes.slice(0, 2), before.episodes);
  assert.deepEqual(end.episodes[2].scenario, before.scenario);
  assert.deepEqual(end.scenario.battle.campaign.completedAdventureIds, [1, 2, 3]);
  assert.equal(end.physical.cycle.seed.departure.receipt.episodeNumber, 4);
  const restored = await restoreMain(t, backup, r.actors);
  const actual = (await readBackup(restored.host)).payload;
  for (const key of ['generation', 'revision', 'updatedAt']) end[key] = actual.state[key];
  assert.deepEqual(actual, backup.payload);
});
