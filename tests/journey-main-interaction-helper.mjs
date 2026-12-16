import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { runtime as departureRuntime } from './adventure3-startup-runtime.mjs';
import { resignJourneyMain } from './fixtures/journey-main.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import {
  mainRuntime,
  mainMove,
  mainIntent,
  readSession,
  readBackup,
  scenarioInput,
  ok,
  cycleCommand,
  command,
  drainPhase,
} from './journey-main-helper.mjs';

export function assertMainInteractionAdmission(initial) {
  assert.doesNotThrow(() => mainRuntime.parseState(initial));
  const stripped = structuredClone(initial);
  delete stripped.physical.cycle.interactionLookRules;
  assert.throws(() => mainRuntime.parseState(stripped), /Episodio2 non riconciliato: physical/);
  const camp = mainRuntime.archivedState({ ...initial, episodes: [initial.episodes[0]] });
  const valid = departureRuntime.campDepartureOffer(camp);
  assert.equal(valid.available, true, valid.reason);
  for (const kind of ['missing-owner', 'wrong-definition', 'missing-activation']) {
    const bad = structuredClone(camp);
    const cap = bad.scenario.pack.manifest.campDeparture;
    const future = cap.continuation;
    const heroId = future.heroIds[2];
    if (kind === 'missing-owner')
      future.fronts.interactionLook.heroes = future.fronts.interactionLook.heroes.filter(
        (h) => h.heroId !== heroId,
      );
    else if (kind === 'wrong-definition')
      future.fronts.interactionLook.heroes.find((h) => h.heroId === heroId).definitionHash =
        '0'.repeat(64);
    else delete future.fronts.interactionLook;
    const { fingerprint: _, ...frontBody } = future.fronts;
    future.fronts.fingerprint = hash(frontBody);
    future.frontsFingerprint = future.fronts.fingerprint;
    future.startup.pack.manifest.startupPreparation.frontsFingerprint = future.fronts.fingerprint;
    future.startup.startupPreparationCertificate = {
      instructionHash: hash(future.startup.pack.manifest.startupPreparation),
    };
    resignJourneyMain(future);
    const before = structuredClone(bad);
    const offered = departureRuntime.campDepartureOffer(bad);
    assert.equal(offered.available, false, kind);
    assert.match(
      offered.reason,
      /Copertura prima|Capacità prima|Policy interazione senza attivazione/,
    );
    let entropy = 0;
    assert.throws(
      () =>
        departureRuntime.beginCampDeparture(
          bad,
          {
            playerId: bad.players[0].id,
            requestId: randomUUID(),
            pendingId: bad.scenario.pending.id,
            sourceFingerprint: bad.scenario.pending.fingerprint,
          },
          { kind: 'camp-depart', agreed: true, offerFingerprint: valid.fingerprint },
          cap,
          () => {
            entropy++;
            return 'd'.repeat(64);
          },
        ),
      /Copertura prima|Capacità prima|Policy interazione senza attivazione/,
    );
    assert.equal(entropy, 0, kind + ' must reject before the A2 origin consumes entropy');
    assert.deepEqual(bad, before, kind + ' leaves the entire pre-departure state unchanged');
  }
}

export async function exerciseMainInteraction(r) {
  let s = await readSession(r.host);
  const initial = (await readBackup(r.host)).payload.state;
  assert.equal(initial.physical.cycle.version, 5);
  assert.equal(
    initial.physical.fronts.artifact.interactionLook.version,
    'source-interaction-look-v1',
  );
  assert.equal(initial.physical.cycle.interactionLookRules, 'source-interaction-look-v1');
  assertMainInteractionAdmission(initial);
  const heroId = s.preparation.heroes.find((h) => h.playerId === r.player.body.player.id).heroId;
  await ok(cycleCommand(r, 'START_TURN', { heroId }, r.player));
  for (let step = 0; step < 3; step++) {
    s = await readSession(r.host);
    const ranger = s.scenario.instances.find((i) =>
      s.scenario.pack.manifest.prefabs.some(
        (p) => p.source === i.prefab && p.nodeType === 'person',
      ),
    );
    const destination = s.scenario.spaceBindings.find((b) => b.sourceId === ranger.spaceId).id;
    if (s.journey.heroes.find((h) => h.heroId === heroId).spaceId !== destination) {
      await mainMove(r, r.player, destination);
      continue;
    }
    const intent = { ...mainIntent(s, ranger), requestId: randomUUID() };
    const before = (await readBackup(r.host)).payload.state;
    const response = await ok(command(r.host, r.player, intent, s));
    const receipt = (await response.json()).receipt;
    // On some layouts an enemy is ready in the ranger's space. Resolve its
    // provocation before the look, without acknowledging the private card.
    const committed = await readSession(r.host);
    const provoked = !!committed.combat?.pending || !!committed.combat?.current;
    const pending = provoked
      ? await drainPhase(r, { pause: (view) => !!view.scenario?.pending })
      : committed;
    assert.equal(pending.physical.active?.purpose, 'interaction-look');
    const lookPath = `/api/private/looks/${pending.scenario.pending.id}?generation=${pending.generation}`;
    assert.equal((await r.host.request(lookPath)).status, 401);
    assert.equal((await r.host.request(lookPath, undefined, r.other.cookie)).status, 403);
    const ownedLook = await r.host.request(lookPath, undefined, r.player.cookie);
    assert.equal(ownedLook.status, 200);
    assert.equal(ownedLook.headers.get('cache-control'), 'no-store');
    assert.equal((await ownedLook.json()).heroId, heroId);

    const held = (await readBackup(r.host)).payload;
    const looks = held.state.physical.snapshot.resolution.privateLooks;
    assert.equal(looks.length, 1);
    const currentDeck = held.state.physical.snapshot.resolution.resources.preparation.heroes.find(
      (hero) => hero.heroId === heroId,
    ).deck;
    assert.equal(looks[0].copy, currentDeck.at(-1));
    // A prior enemy test can spend cards. Looking itself never removes one.
    if (!provoked)
      assert.deepEqual(held.state.preparation.heroes[0].deck, before.preparation.heroes[0].deck);
    else assert.equal(held.state.scenario.play.attempts.at(-1).instanceId, ranger.id);
    assert.equal(
      (await scenarioInput(r.host, r.other, { kind: 'physical-choice', option: 'continue' }))
        .status,
      403,
    );
    assert.deepEqual((await readBackup(r.host)).payload, held);
    const retry = await ok(command(r.host, r.player, intent, s));
    assert.deepEqual((await retry.json()).receipt, receipt);
    assert.deepEqual((await readBackup(r.host)).payload, held);
    await ok(scenarioInput(r.host, r.player, { kind: 'physical-choice', option: 'continue' }));
    assert.equal((await r.host.request(lookPath, undefined, r.player.cookie)).status, 409);
    await drainPhase(r);
    const after = (await readBackup(r.host)).payload.state;
    assert.equal(after.physical.snapshot.resolution.privateLooks.length, 1);
    assert.equal(after.scenario.play.attempts.at(-1).returned, true);
    return;
  }
  assert.fail('The source ranger must be reachable in the first turn of the invented fixture');
}
