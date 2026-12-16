import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startScepters,
  collectScepter,
  tryScepter,
  scepterInventory,
} from '../dist/scenario-library.mjs';

const map = {
  context: { adventureId: 5 },
  assignments: [1, 2, 3, 4, 6].map((n) => ({ encounterId: 100800 + n, spaceId: 'point-' + n })),
};
const position = (heroId, n) => ({
  heroId,
  spaceId: 'space-' + Buffer.from('point-' + n).toString('base64url'),
});
test('a search marker can go to a companion in the same space, only its holder can spend it at the pool', () => {
  const s = startScepters(map, '1'.repeat(64));
  const heroes = [position('a', 1), position('b', 2), position('c', 1)];
  heroes[2].removed = true;
  for (const recipient of ['b', 'c', 'missing'])
    assert.throws(() => collectScepter(s, heroes, 100801, 'a', recipient));
  assert.deepEqual(scepterInventory(s), []);
  delete heroes[2].removed;
  assert.deepEqual(collectScepter(s, heroes, 100801, 'a', 'c'), {
    lore: 1,
    threat: -4,
    objective: 3,
  });
  assert.deepEqual(scepterInventory(s), ['c']);
  assert.throws(() => collectScepter(s, heroes, 100801, 'a', 'a'));
  assert.throws(() => tryScepter(s, heroes, 'c'));
  heroes[0] = position('a', 6);
  assert.throws(() => tryScepter(s, heroes, 'a'));
  assert.deepEqual(scepterInventory(s), ['c']);
  heroes[2] = position('c', 6);
  tryScepter(s, heroes, 'c');
  assert.throws(() => tryScepter(s, heroes, 'c'));
});
test('all four outcomes follow attempt order across saves, regardless of site order or holder', () => {
  const seen = new Set();
  for (let seed = 0; seed < 64; seed++) {
    const entropy = seed.toString(16).padStart(64, '0');
    let s = startScepters(map, entropy);
    assert.deepEqual(startScepters(map, entropy), s);
    seen.add(s.target);
    for (const [index, n] of [2, 4, 3, 1].entries()) {
      const reward = collectScepter(s, [position('a', n)], 100800 + n, 'a', 'a');
      assert.equal(reward.objective, [3, null, null, 4][index]);
    }
    for (let n = 0; n <= s.target; n++) {
      s = JSON.parse(JSON.stringify(s));
      assert.equal(tryScepter(s, [position('a', 6)], 'a'), n === s.target ? 'victory' : 'wrong');
      assert.equal(scepterInventory(s).length, 3 - n);
    }
    assert.throws(() => tryScepter(s, [position('a', 6)], 'a'));
  }
  assert.deepEqual(seen, new Set([0, 1, 2, 3]));
});
