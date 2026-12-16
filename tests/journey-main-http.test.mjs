import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import {
  readyAdventure3,
  reachSecondCamp,
  confirmSecondCamp,
  readSession,
  readBackup,
  scenarioInput,
  ok,
  cycleCommand,
  command,
  drainPhase,
} from './adventure3-startup-helper.mjs';
import { attachJourneyMain } from './fixtures/journey-main.mjs';
import { randomUUID } from 'node:crypto';
import {
  firstMainTurn,
  mainMission,
  mainCheckpoint,
  mainRuntime,
  mainThreatFailure,
  restoreMain,
} from './journey-main-helper.mjs';

async function firstA3(t, main) {
  const r = await readyAdventure3(t, { edit: main ? (dep) => attachJourneyMain(dep) : () => {} });
  await reachSecondCamp(r);
  let s = await confirmSecondCamp(r);
  await ok(
    scenarioInput(r.host, r.player, {
      kind: 'camp-depart',
      offerFingerprint: s.campDeparture.fingerprint,
      agreed: true,
    }),
  );
  await drainPhase(r);
  s = await readSession(r.host);
  assert.equal(s.scenario.journeyStartup.stage, 'action');
  if (main) {
    const folder = '.scratch/adventure3-main-task-1/http';
    await mkdir(folder, { recursive: true });
    const backup = await readBackup(r.host);
    await writeFile(`${folder}/first-A3-turn-${s.id}.json`, JSON.stringify(backup), {
      mode: 0o600,
    });
    await writeFile(
      `${folder}/actors-${s.id}.private.json`,
      JSON.stringify(r.actors.map((a) => ({ body: a.body, recoveryCode: a.recoveryCode }))),
      { mode: 0o600 },
    );
  }
  return r;
}

test('historical finite first-turn A3 rejects the continuation with its entire payload unchanged', async (t) => {
  const r = await firstA3(t, false);
  const before = (await readBackup(r.host)).payload;
  const response = await cycleCommand(r, 'BEGIN_SHADOW');
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'ADVENTURE3_CONTINUATION_GATED');
  assert.deepEqual((await readBackup(r.host)).payload, before);
});

test('new prospective A3 reaches source main victory and third camp through real combat, exploration, tests and Shadow', async (t) => {
  const r = await firstMainTurn(t);
  const originBackup = await readBackup(r.host),
    origin = originBackup.payload.state;
  const legacyPack = structuredClone(origin.episodes[0].scenario.pack);
  assert.doesNotThrow(() => mainRuntime.parseScenarioPack(legacyPack));
  legacyPack.manifest.playablePrefabs.push('example.assets:99999');
  assert.throws(
    () => mainRuntime.parseScenarioPack(legacyPack),
    /Limite storico/,
    'the lawful archived A1 retains its single playable prefab bound',
  );
  let s = await readSession(r.host);
  assert.equal(s.schemaVersion, 37);
  assert.equal(s.scenario.mainMission.remaining, 3);
  assert.equal(s.scenario.journeyMain, undefined);
  assert.equal(s.scenario.pack.manifest.journeyMain, undefined);
  assert.equal(s.mapGeneration, null);
  const actor = r.actors[0],
    hero = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id);
  await ok(cycleCommand(r, 'START_TURN', { heroId: hero.heroId }, actor));
  assert.equal((await readBackup(r.host)).payload.state.physical.cycle.version, 5);
  let checkedAdmission = false,
    checkedRepeat = false;
  r.mainBoundary = async (at) => {
    assert.doesNotThrow(
      () => mainRuntime.SessionSchema.parse(at),
      'every pending main child and source terminal remains a valid public session',
    );
  };
  s = await mainMission(r, {
    onBoundary: async (label, at, context) => {
      assert.doesNotThrow(() => mainRuntime.SessionSchema.parse(at), label + ' public protocol');
      assert.equal(at.mapGeneration, null);
      assert.equal(at.scenario.pack.manifest.journeyMain, undefined);
      assert.equal(at.scenario.pack.manifest.journeyStartup, undefined);
      assert.ok(at.scenario.instances.every((i) => i.visible));
      assert.equal(
        at.scenario.pack.definitions.reduce(
          (n, d) => n + d.states.reduce((m, v) => m + v.actions.length, 0),
          0,
        ),
        0,
        'future story programs stay private',
      );
      if (label === 'before-attack')
        assert.ok(
          at.combat.attacks.some((offer) => !offer.reason),
          'a legal attack is offered in range',
        );
      if (label === 'before-interaction' && !checkedAdmission) {
        assert.ok(
          at.encounterFingerprints[context.intent.instanceId],
          'the chosen interaction carries its command binding',
        );
        checkedAdmission = true;
        const before = (await readBackup(r.host)).payload;
        const wrong = await command(
          r.host,
          r.other,
          { ...context.intent, requestId: randomUUID() },
          at,
        );
        assert.equal(wrong.status, 403, await wrong.text());
        assert.deepEqual(
          (await readBackup(r.host)).payload,
          before,
          'cross-owner main commit is atomic',
        );
        const source = await command(
          r.host,
          context.actor,
          { ...context.intent, requestId: randomUUID(), sourceFingerprint: '0'.repeat(64) },
          at,
        );
        assert.equal(source.status, 409, await source.text());
        assert.deepEqual((await readBackup(r.host)).payload, before, 'wrong main source is atomic');
      }
      if (label === 'ranger-child' && !checkedRepeat) {
        checkedRepeat = true;
        const before = (await readBackup(r.host)).payload;
        const repeats = await Promise.all(
          [0, 1].map(() => command(r.host, context.actor, context.intent, context.at)),
        );
        for (const result of repeats) {
          assert.equal(result.status, 200, await result.clone().text());
          assert.deepEqual((await result.json()).receipt, context.receipt);
        }
        assert.deepEqual(
          (await readBackup(r.host)).payload,
          before,
          'concurrent repeats preserve the entire payload',
        );
        const stale = await command(
          r.host,
          context.actor,
          { ...context.intent, requestId: randomUUID() },
          context.at,
        );
        assert.equal(stale.status, 409, await stale.text());
        assert.deepEqual(
          (await readBackup(r.host)).payload,
          before,
          'stale new main commit is atomic',
        );
        await mainCheckpoint(r, 'pending-main-interaction');
      }
    },
  });
  assert.ok(checkedAdmission && checkedRepeat);
  assert.equal(s.scenario.conclusion.stage, 'camp');
  const end = (await mainCheckpoint(r, 'main-victory-third-camp')).payload.state;
  assert.deepEqual(
    end.episodes,
    origin.episodes,
    'the complete A1/A2 archives stay independent and immutable',
  );
  assert.deepEqual(end.scenario.conclusion.completedAdventureIds, [1, 2, 3]);
  assert.equal(end.scenario.conclusion.nextAdventureId, 4);
  assert.equal(end.scenario.conclusion.transitionCount, 1);
  assert.equal(end.scenario.conclusion.campEntryCount, 1);
  assert.equal(end.scenario.pack.manifest.failure.next.restArea, 0);
  assert.equal(end.scenario.globals[end.scenario.pack.manifest.journeyMain.bindings.won], true);
  assert.equal(
    end.scenario.play.lore - origin.scenario.play.lore,
    6 + end.scenario.conclusion.bonusLore,
  );
  for (const reward of end.scenario.conclusion.xp) {
    assert.equal(reward.amount, 4);
    const old =
      origin.scenario.journeyStartup.campaign.balances.find(
        (b) => b.heroId === reward.heroId && b.roleId === reward.roleId,
      )?.availableXP ?? 0;
    const current = end.scenario.conclusion.campaign.training.balances.find(
      (b) => b.heroId === reward.heroId && b.roleId === reward.roleId,
    );
    assert.equal(current.availableXP, old + 4, 'current-role XP remains cumulative');
  }
  assert.deepEqual(
    end.scenario.conclusion.campaign.inventory,
    origin.scenario.journeyStartup.campaign.ownership.inventory,
  );
  const before = (await readBackup(r.host)).payload;
  const departure = await scenarioInput(r.host, r.player, {
    kind: 'camp-depart',
    offerFingerprint: '0'.repeat(64),
    agreed: true,
  });
  assert.equal(departure.status, 409);
  assert.deepEqual(
    (await readBackup(r.host)).payload,
    before,
    'A4 remains a pre-cost gate after the real third camp',
  );
  t.diagnostic(
    'Main victory backup bytes: ' + Buffer.byteLength(JSON.stringify(await readBackup(r.host))),
  );
  await t.test(
    'ordinary three-owner attacks reach all four thresholds and the real threat-limit failure',
    async () => {
      const fork = await restoreMain(t, originBackup, r.actors);
      await mainThreatFailure(fork);
      const end = (await mainCheckpoint(fork, 'all-thresholds-source-failure')).payload.state;
      const sc = end.scenario;
      const handled = sc.rounds.frames.flatMap((f) => f.handled ?? []);
      assert.deepEqual(
        handled,
        [
          'example.assets:53000',
          'example.assets:53001',
          'example.assets:53002',
          'example.assets:53003',
        ],
        'source receivers 20,30,40,48 execute in order',
      );
      assert.equal(new Set(handled).size, 4, 'each newly registered threshold executes once');
      assert.ok(
        sc.rounds.frames.some((f) => f.threat?.before < 20 && f.threat.after > 20),
        'ordinary threat overshoots the first threshold',
      );
      assert.equal(sc.conclusion.outcome, 'failure');
      assert.equal(sc.conclusion.timing, 'threat-increase');
      assert.equal(sc.conclusion.stage, 'camp');
      assert.equal(sc.conclusion.nextAdventureId, 4);
      assert.ok(sc.globals[sc.pack.manifest.rounds.bindings.threat] >= 68);
      const noSpace = sc.enemies.attempts.find(
        (a) => a.effectId === 'static:example.assets:54002:3:1',
      );
      assert.deepEqual(
        {
          groups: noSpace.groups,
          remaining: noSpace.remaining,
          reason: noSpace.reason,
          draws: noSpace.draws,
        },
        { groups: [], remaining: 21, reason: 'no-space', draws: [] },
        'threshold40 discards its unavailable section budget without an invented target or random draw',
      );
      assert.deepEqual(end.episodes, origin.episodes);
    },
  );
});
