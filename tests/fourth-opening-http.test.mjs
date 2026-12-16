import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { battleRuntime } from './battle-combat-runtime.mjs';
import assert from 'node:assert/strict';
import {
  mainIntent,
  command,
  firstMainTurn,
  defeatMainHero,
  mainRound,
  restoreMain,
} from './journey-main-helper.mjs';
import {
  confirmSecondCamp as confirmCamp,
  readBackup,
  readSession,
  scenarioInput,
  ok,
  drainPhase,
  cycleCommand,
} from './adventure3-startup-helper.mjs';
import { runtime } from './adventure3-startup-runtime.mjs';
import { attachFifthOpening } from './fixtures/fifth-opening.mjs';

function checkFifthFear(state) {
  const sc = state.scenario;
  sc.globals[sc.pack.manifest.rounds.bindings.threat] = 20;
  state.round.activeHeroId = state.round.turnId = null;
  state.round.heroes.forEach((h) => (h.turnEnded = true));
  sc.enemies.groups.forEach((g) => (g.exhausted = true));
  assert.ok(battleRuntime.beginSourceShadow(state, randomUUID(), 'c'.repeat(64)));
  battleRuntime.advanceSourceActivations(state);
  battleRuntime.finishSourceDarkness(state);
  battleRuntime.applySourceThreat(state, randomUUID());
  const run = state.physical.runs.find((r) => r.program.children[0]?.negate === 'unpreventable');
  const fear = run.program.children[0];
  assert.equal(fear.family, 'fear');
  assert.equal(fear.amount, 1);
  assert.equal(fear.heroes[0], fear.hero);
  assert.deepEqual([...fear.heroes].sort(), [0, 1, 2]);
}

test('third camp starts the fourth adventure and preserves three earlier outcomes after restore', async (t) => {
  const r = await firstMainTurn(t, {
    a2Outcome: 'failure',
    edit: (dep) => attachFifthOpening(dep),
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
  const inn = ready.scenario.pack.manifest.battleStartup;
  for (const g of inn.story.guests) {
    assert.deepEqual(g.statements, ['—', '—', '—']);
    const guest = ready.scenario.pack.definitions.find((d) => d.source === g.handler);
    assert.deepEqual(
      guest.states.map((s) => s.index),
      [1, 0],
    );
  }
  assert.equal(ready.scenario.globals.battleThreat, 5);
  assert.equal(ready.scenario.battle.placements.length, 22);
  assert.equal(ready.scenario.objective.id, 0);
  assert.equal(ready.round.number, 1);
  assert.ok(ready.preparation.heroes.every((h) => h.inspiration >= 1));
  // Branch a synthetic checkpoint to exercise both outcomes, with the same draw and owners.
  const start = await readBackup(r.host);
  // Warm the archived receipt check and then invalidate it without changing the current turn.
  const { state, commands } = start.payload;
  runtime.validateEpisodeReceipts(state, commands);
  const savedRevision = state.episodes[0].revision;
  state.episodes[0].revision++;
  assert.throws(() => runtime.validateEpisodeReceipts(state, commands), /Origine episodio2/);
  state.episodes[0].revision = savedRevision;
  runtime.validateEpisodeReceipts(state, commands);
  const old = state.episodes[1].physical.cycle.seed.departure.requestId;
  assert.ok(commands.some((c) => c.requestId === old));
  assert.throws(() =>
    runtime.validateEpisodeReceipts(
      state,
      commands.filter((c) => c.requestId !== old),
    ),
  );
  runtime.validateEpisodeReceipts(state, commands);
  const leads = ready.scenario.instances.filter((i) => i.kind === 'encounter');
  assert.equal(leads.length, 8);
  assert.ok(!JSON.stringify(ready).includes('Segreto 0'));
  const visitors = leads.filter((i) => inn.story.guests.some((g) => g.handler === i.definition));
  assert.equal(visitors.length, 3);
  const guilty = 2 - Math.floor(start.payload.state.scenario.globals.secretA / 2);
  const heroId = ready.preparation.heroes.find(
    (h) => h.playerId === r.player.body.player.id,
  ).heroId;
  await ok(cycleCommand(r, 'START_TURN', { heroId }, r.player));
  for (const right of [true, false]) {
    const path = await restoreMain(t, start, r.actors);
    await ok(cycleCommand(path, 'START_TURN', { heroId }));
    const visitor = visitors[right ? guilty : (guilty + 1) % 3];
    let view = await readSession(path.host);
    const wrongOwner = await command(
      path.host,
      path.other,
      mainIntent(view, visitor, 'chat'),
      view,
    );
    assert.equal(wrongOwner.status, 403);
    await ok(command(path.host, path.player, mainIntent(view, visitor, 'chat'), view));
    view = await drainPhase(path);
    assert.equal(view.scenario.battleRound.threat, 2);
    assert.equal(view.round.heroes.find((h) => h.heroId === heroId).actionsUsed, 1);
    const current = view.scenario.instances.find((i) => i.id === visitor.id);
    assert.equal(current.variables.chat, false);
    const stale = await command(path.host, path.player, mainIntent(view, current, 'chat'), view);
    assert.equal(stale.status, 409);
    await ok(command(path.host, path.player, mainIntent(view, current, 'accuse'), view));
    view = await drainPhase(path);
    if (right) {
      const c = view.scenario.conclusion;
      assert.equal(c.outcome, 'victory');
      assert.equal(c.stage, 'camp');
      assert.equal(c.campEntryCount, 1);
      assert.equal(c.nextAdventureId, 5);
      assert.deepEqual(c.completedAdventureIds, [1, 2, 3, 4]);
      assert.deepEqual(
        c.xp.map((x) => x.amount),
        [4, 4, 4],
      );
      assert.equal(view.scenario.play.lore, ready.scenario.play.lore + 3 + c.bonusLore);
      const balances = structuredClone(c.campaign.training.balances);
      await ok(scenarioInput(path.host, path.player, { kind: 'camp-prepare' }));
      for (const actor of path.actors) {
        const preparing = await readSession(path.host);
        const hero = preparing.preparation.heroes.find((h) => h.playerId === actor.body.player.id);
        const row = preparing.scenario.conclusion.campaign.preparation.heroes.find(
          (h) => h.heroId === hero.heroId,
        );
        await ok(
          scenarioInput(path.host, actor, {
            kind: 'camp-confirm',
            heroId: hero.heroId,
            summaryHash: row.summaryHash,
          }),
        );
      }
      const confirmed = await readSession(path.host);
      const campaign = confirmed.scenario.conclusion.campaign;
      assert.deepEqual(campaign.training.balances, balances);
      assert.ok(campaign.preparation.heroes.every((h) => h.confirmedRevision !== null));
      assert.equal(confirmed.campDeparture.available, true, confirmed.campDeparture.reason);
      assert.ok(!JSON.stringify(confirmed).includes('Il quinto viaggio'));
      await ok(
        scenarioInput(path.host, path.player, {
          kind: 'camp-depart',
          offerFingerprint: confirmed.campDeparture.fingerprint,
          agreed: true,
        }),
      );
      const scouts = new Set();
      const fifth = await drainPhase(path, {
        onBoundary: async (view) => {
          assert.equal(view.scenario.pack.identity.adventureId, 5);
          assert.equal(view.mapGeneration, null);
          assert.ok(!view.scenario.pack.manifest.combat);
          const decision = view.physical?.active;
          if (decision?.mode !== 'scout') return;
          scouts.add(decision.actorPlayerId);
          assert.deepEqual(decision.options, []);
          for (const actor of path.actors) {
            const seat = await (
              await path.host.request('/api/session', undefined, actor.cookie)
            ).json();
            assert.equal(
              seat.physical.active.options.length,
              actor.body.player.id === decision.actorPlayerId ? 3 : 0,
            );
          }
        },
      });
      assert.equal(scouts.size, 3);
      assert.equal(fifth.scenario.journeyStartup.stage, 'action');
      assert.equal(fifth.scenario.threats.length, 0);
      assert.equal(fifth.scenario.play.lore, view.scenario.play.lore);
      assert.ok(fifth.scenario.patrol.groups.length);
      const leader = fifth.preparation.heroes.find(
        (h) => h.playerId === path.player.body.player.id,
      );
      await ok(cycleCommand(path, 'START_TURN', { heroId: leader.heroId }, path.player));
      const active = await readSession(path.host);
      assert.equal(active.round.activeHeroId, leader.heroId);
      const backup = await readBackup(path.host);
      const game = backup.payload.state;
      assert.equal(game.episodes.length, 4);
      assert.equal(game.scenario.scepters.tokens.length, 4);
      assert.equal(active.scenario.scepters, undefined);
      assert.deepEqual(active.scenario.patrol.holders, []);
      checkFifthFear(structuredClone(game));
      assert.equal(game.physical.cycle.seed.departure.receipt.episodeNumber, 5);
      assert.deepEqual(game.scenario.journeyStartup.campaign.completedAdventureIds, [1, 2, 3, 4]);
      assert.equal(game.scenario.threats[0].threshold, 25);
      assert.deepEqual(
        game.mapGeneration.projection.context.usedEncounterIds,
        game.episodes[2].mapGeneration.projection.history.usedEncounterIds,
      );
      runtime.validateEpisodeReceipts(game, backup.payload.commands);
      assert.equal(confirmed.scenario.conclusion.campEntryCount, 1);
      const second = await mainRound(path);
      assert.equal(second.round.number, 2);
      assert.equal(second.scenario.patrol.limit, 90);
      assert.ok(second.scenario.patrol.threat >= 6);
      assert.equal(second.round.phase, 'action');
    } else {
      assert.ok(!view.scenario.conclusion);
      assert.equal(view.scenario.battle.placements.filter((p) => p.kind === 'threat').length, 5);
      assert.ok(view.scenario.enemies.groups.length);
      assert.equal(
        view.scenario.instances.filter((i) => i.kind === 'encounter' && i.visible).length,
        5,
      );
    }
    const saved = await readBackup(path.host);
    const reloaded = await restoreMain(t, saved, path.actors);
    assert.deepEqual(
      (await readBackup(reloaded.host)).payload.state.scenario,
      saved.payload.state.scenario,
    );
    await reloaded.host.stop();
    await path.host.stop();
  }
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
