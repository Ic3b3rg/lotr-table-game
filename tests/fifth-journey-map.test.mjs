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
    context = deriveContext(pack, {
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
    });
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
  const { fingerprint, ...data } = result.projection;
  data.algorithm = 'frozen-A3-v1';
  assert.throws(() => validateProjection({ ...data, fingerprint: hash(data) }));
});
