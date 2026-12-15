import { diagnosticRaw, inventedFrontInput } from './fixtures/physical-fronts.mjs';
import { inventedLastStand } from './fixtures/last-stand.mjs';
import { compilePhysicalFronts, compileLastStand } from '../dist/physical-resolution-library.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readyScenario, startScenario } from './scenario-helper.mjs';
import { attachEncounter } from './original-encounter-helper.mjs';
import { attachRounds } from './fixtures/source-rounds.mjs';
import { command, setup } from './preparation-helper.mjs';
import { joinPlayer } from './host-helper.mjs';
import { readBackup, readSession } from './skill-test-helper.mjs';
import { generate, offer, waitGeneration } from './map-generation-helper.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import * as api from '../dist/scenario-library.mjs';

async function example(t) {
  const base = await readyScenario(
    t,
    (p, f) => {
      attachEncounter(p);
      attachRounds(p, f.mapGeneration.projection);
    },
    undefined,
    undefined,
    3,
  );
  const reference = base.frozen.mapGeneration.projection;
  const input = { version: 'fixed-journey-v1', reference, scenario: base.pack, weaknesses: [] };
  const path = join(base.host.dataDir, 'fixed.json');
  await writeFile(path, JSON.stringify(input));
  const host = await setup(t, base.catalog, {
    LOTR_ADVENTURE_PACK: path,
    LOTR_GENERATOR_PACK: base.packPath,
  });
  const raw = diagnosticRaw();
  for (const [name, value] of Object.entries({
    'physical-content': raw,
    'physical-fronts': compilePhysicalFronts(raw, inventedFrontInput(raw), base.catalog),
    'physical-last-stand': compileLastStand(raw, inventedLastStand(raw)),
  }))
    await writeFile(join(host.dataDir, name + '.json'), JSON.stringify(value));
  return { host, input, base };
}
test('a fixed adventure uses fresh identities, shuffles and worker output, rejects a different seed and preserves binding', async (t) => {
  const { host, input } = await example(t);
  const plan = await offer(host);
  assert.deepEqual(
    plan.company?.map((h) => h.heroId),
    ['hero-1', 'hero-2', 'hero-3'],
  );
  const seats = [];
  for (let n = 0; n < 3; n++) seats.push(await joinPlayer(host, 'Seat ' + n));
  const first = seats[0];
  assert.equal(
    (await command(host, first, { type: 'SET_GROUP_SIZE', playerCount: 2, agreed: true })).status,
    409,
  );
  assert.equal(
    (await command(host, first, { type: 'SET_GROUP_SIZE', playerCount: 3, agreed: true })).status,
    200,
  );
  assert.equal(
    (await command(host, first, { type: 'SELECT_HEROES', heroIds: ['hero-6'] })).status,
    409,
  );
  for (const i of [2, 0, 1])
    assert.equal(
      (await command(host, seats[i], { type: 'SELECT_HEROES', heroIds: ['hero-' + (i + 1)] }))
        .status,
      200,
    );
  assert.equal((await command(host, first, { type: 'PREPARE_COMPANY', agreed: true })).status, 200);
  const before = await readSession(host);
  assert.equal((await generate(host, first, { requestedSeed: 22 })).status, 409);
  assert.deepEqual(await readSession(host), before);
  assert.equal((await generate(host, first, { requestedSeed: undefined })).status, 200);
  const fresh = (await waitGeneration(host)).mapGeneration.projection;
  assert.notEqual(fresh.fingerprint, input.reference.fingerprint);
  assert.deepEqual(fresh.rng, input.reference.rng);
  assert.deepEqual(fresh.assignments, input.reference.assignments);
  assert.deepEqual(
    fresh.context.heroes.map((h) => h.playerId),
    before.preparation.heroes.map((h) => h.playerId),
  );
  const scenario = await (await host.request('/api/scenario-plan')).json();
  assert.equal(scenario.available, true, scenario.reason);
  assert.equal((await startScenario(host, first)).status, 200);
  const { state } = (await readBackup(host)).payload;
  assert.equal(state.scenario.pack.manifest.rounds.projectionFingerprint, fresh.fingerprint);
  assert.equal(state.scenario.packFingerprint, hash(state.scenario.pack));
});
test('only one phone can claim a contested hero and a stale retry cannot steal the seat', async (t) => {
  const { host } = await example(t);
  const a = await joinPlayer(host, 'Alpha');
  const b = await joinPlayer(host, 'Beta');
  await joinPlayer(host, 'Gamma');
  assert.equal((await joinPlayer(host, 'Extra')).status, 409);
  assert.equal(
    (await command(host, a, { type: 'SET_GROUP_SIZE', playerCount: 3, agreed: true })).status,
    200,
  );
  const before = await readSession(host);
  const attempts = [a, b].map(() => ({
    type: 'SELECT_HEROES',
    heroIds: ['hero-1'],
    requestId: randomUUID(),
  }));
  const replies = await Promise.all(
    [a, b].map((seat, i) => command(host, seat, attempts[i], before)),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 409]);
  const winner = replies.findIndex((r) => r.status === 200);
  const after = await readSession(host);
  assert.equal(after.revision, before.revision + 1);
  assert.equal(after.preparation.heroes.length, 1);
  assert.equal((await command(host, [a, b][winner], attempts[winner], before)).status, 200);
  assert.equal(
    (await command(host, [a, b][1 - winner], { ...attempts[1 - winner], requestId: randomUUID() }))
      .status,
    409,
  );
  assert.deepEqual(await readSession(host), after);
});
test('a reusable journey cannot silently substitute another company, projection or pack', async (t) => {
  const { input, base } = await example(t);
  const state = (await readBackup(base.host)).payload.state;
  const next = structuredClone(input.reference);
  next.context.heroes[0].playerId = randomUUID();
  const sign = (p) => {
    p.contextFingerprint = hash(p.context);
    const { fingerprint, ...rest } = p;
    p.fingerprint = hash(rest);
  };
  sign(next);
  const original = structuredClone(input);
  assert.throws(() => api.bindFixedJourney(input, next, state.content, state.preparation), /posti/);
  state.preparation.heroes[0].playerId = next.context.heroes[0].playerId;
  const pack = api.bindFixedJourney(input, next, state.content, state.preparation);
  assert.equal(pack.pack.manifest.rounds.projectionFingerprint, next.fingerprint);
  assert.deepEqual(input, original);
  for (const change of [
    (p) => (p.context.heroes[0].roleId = 'role-6'),
    (p) => (p.context.heroes[0].playerId = p.context.heroes[1].playerId),
    (p) => (p.packFingerprint = '0'.repeat(64)),
    (p) => p.rng.final.samples++,
  ]) {
    const bad = structuredClone(next);
    change(bad);
    sign(bad);
    assert.throws(() => api.bindFixedJourney(input, bad, state.content, state.preparation));
  }
  const bad = structuredClone(input);
  bad.scenario.manifest.rounds.projectionFingerprint = next.fingerprint;
  assert.throws(() => api.bindFixedJourney(bad, next, state.content, state.preparation));
});
