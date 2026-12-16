import { runtime } from './adventure3-startup-runtime.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseGeneratorPack,
  deriveContext,
  runGenerationAttempt,
  validateProjection,
} from '../dist/map-freeze-library.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import { catalogFixture } from './fixtures/catalog.mjs';
import { adventure3Generator } from './fixtures/adventure3-startup.mjs';
test('A5 preserves history and cannot be replayed as A3', async () => {
  const content = catalogFixture(),
    raw = adventure3Generator(content);
  raw.algorithm = 'session-A5-generator-pack-v1';
  raw.identity.adventureId = 5;
  raw.identity.adventureSource = 'example.assets:995';
  raw.template.selection.algorithm = 'source-selection-A5-v1';
  const pack = parseGeneratorPack(raw),
    company = {
      content,
      preparation: {
        status: 'prepared',
        heroes: [1, 2, 3].map((n) => ({
          heroId: `hero-${n}`,
          roleId: `role-${n}`,
          itemCopies: [],
          playerId: `00000000-0000-4000-8000-00000000000${n}`,
        })),
        weaknessDeck: [],
      },
    },
    context = deriveContext(pack, company);
  context.usedEncounterIds = [100001, 100002];
  context.usedGroupIds = [90099];
  const result = runGenerationAttempt(pack, context, {
    requestedSeed: 1,
    seed: 1,
    attempt: 0,
    incoming: pack.template.selection.incoming,
    attempts: [],
  });
  assert.equal(result.status, 'frozen', JSON.stringify(result.record));
  validateProjection(result.projection);
  assert.equal(result.projection.sections.length, 7);
  assert.ok(result.projection.sections.every((s) => s.tiles.length));
  assert.equal(result.projection.assignments.length, 4);
  assert.deepEqual(result.projection.context.usedEncounterIds, [100001, 100002]);
  assert.equal(result.projection.algorithm, 'frozen-A5-v1');
  assert.equal(context.policy, 'camp-A5-v1');
  assert.equal(result.projection.context.adventureId, 5);
  assert.throws(() =>
    parseGeneratorPack({ ...raw, identity: { ...raw.identity, adventureId: 3 } }),
  );
  const prior = parseGeneratorPack(adventure3Generator(content));
  const episode = (projection) => ({ mapGeneration: { status: 'frozen', projection } });
  const a3 = runGenerationAttempt(
    prior,
    { ...deriveContext(prior, company), usedEncounterIds: [100001, 100002], usedGroupIds: [90099] },
    {
      requestedSeed: 1,
      seed: 1,
      attempt: 0,
      incoming: prior.template.selection.incoming,
      attempts: [],
    },
  ).projection;
  const state = { ...company, episodes: [{}, {}, episode(a3)] };
  const before = structuredClone(state);
  const plan = runtime.generateCampJourney(pack, state, '8'.repeat(64));
  assert.deepEqual(plan.projection.context.usedEncounterIds, a3.history.usedEncounterIds);
  assert.deepEqual(plan.projection.context.usedGroupIds, a3.history.usedGroupIds);
  assert.ok(
    plan.projection.spaces.some(
      (s) =>
        s.id === plan.startSpaceId && s.tileSource === plan.projection.sections[0].tiles[0].source,
    ),
  );
  assert.deepEqual(runtime.generateCampJourney(pack, state, '8'.repeat(64)), plan);
  assert.deepEqual(state, before);
  assert.throws(
    () => runtime.generateCampJourney(pack, { ...state, episodes: [episode(a3)] }, '8'.repeat(64)),
    /precedente/,
  );
  assert.throws(
    () =>
      runtime.generateCampJourney(
        pack,
        { ...state, episodes: [{}, {}, episode(result.projection)] },
        '8'.repeat(64),
      ),
    /precedente/,
  );
  const { fingerprint, ...data } = result.projection;
  const noClock = { ...data, policy: { ...data.policy, stepMilliseconds: 0 } };
  assert.throws(() => validateProjection({ ...noClock, fingerprint: hash(noClock) }));
  data.algorithm = 'frozen-A3-v1';
  assert.throws(() => validateProjection({ ...data, fingerprint: hash(data) }));
});
