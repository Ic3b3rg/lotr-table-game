import test from 'node:test';
import assert from 'node:assert/strict';
import { mainAuthority } from './journey-main-helper.mjs';
import { hash } from './fixtures/battle-map.mjs';
import {
  compileCombatClosure,
  verifyCombatClosure,
  scriptedGroup,
  effectiveGroup,
  applyGroupHits,
} from '../dist/combat-library.mjs';

async function captain() {
  const cap = await mainAuthority();
  const source = structuredClone(cap.continuation.startup.pack.manifest.combat.source);
  source.format = 'combat-closure-A5-v1';
  const bonus = structuredClone(source.assets.find((a) => a.cls === 'EnemyBonusModel'));
  const base = bonus.source;
  bonus.source = 'fixture.assets:32';
  Object.assign(bonus.data, { _id: 32, Health: 3, Physical: 2, Fear: 1, BlocksModifiers: 16 });
  bonus.dataHash = hash(bonus.data);
  bonus.objectHash = hash(['invented', bonus.data]);
  source.assets.push(bonus);
  const model = source.assets.find((a) => a.cls === 'EnemyModel');
  const { Health: health, Armor: armor, Sorcery: sorcery } = model.data;
  source.scriptedGroups = [
    {
      key: 'captain',
      model: model.source,
      bonuses: [base, bonus.source],
      logic: 'fixture.assets:824',
      sourceGroup: null,
      objectHash: hash('example group'),
      baseStats: [{ health, armor, sorcery }],
    },
  ];
  return source;
}
test('fifth journey captain keeps fixed bonuses outside the random model pool', async () => {
  const source = await captain();
  const closure = verifyCombatClosure(compileCombatClosure(source));
  const placement = {
    spaceId: 'starting-space',
    tileSource: 'fixture.assets:224',
    position: [1, 2, 3],
  };
  const group = scriptedGroup(closure.source, 'captain', 'g', placement);
  assert.deepEqual(group.figures, [{ id: 'g/figure/0', health: 8, armor: 1, sorcery: 2 }]);
  const { model, bonuses, elite } = effectiveGroup(closure, group);
  assert.equal(elite, true);
  assert.deepEqual(model.bonuses, ['fixture.assets:30']);
  assert.deepEqual(
    bonuses.map((b) => [b.damage, b.fear]),
    [
      [1, 0],
      [2, 1],
    ],
  );
  assert.deepEqual(applyGroupHits(closure, group, 4, ['stun']).suppressed, ['stun']);
  assert.equal(group.exhausted, false);
  assert.equal(group.figures[0].health, 7);
  assert.deepEqual(source.scriptedGroups[0].baseStats, [{ health: 4, armor: 1, sorcery: 0 }]);
  assert.throws(() => effectiveGroup(closure, { ...group, battleRecipe: undefined }));
  assert.throws(() => effectiveGroup(closure, { ...group, bonuses: group.bonuses.slice(0, 1) }));
});
test('captain requires a single base figure, two distinct legal bonuses and the fifth chapter format', async () => {
  const s = await captain();
  for (const edit of [
    (x) => (x.format = 'combat-closure-A3-main-v1'),
    (x) => x.scriptedGroups[0].baseStats[0].health++,
    (x) => x.scriptedGroups[0].bonuses.reverse().fill('fixture.assets:30'),
    (x) => x.scriptedGroups[0].baseStats.push(x.scriptedGroups[0].baseStats[0]),
    (x) => delete x.scriptedGroups,
    (x) => x.scriptedGroups[0].bonuses.pop(),
    (x) => {
      const b = x.assets.at(-1);
      b.data.UnsupportedLanguage.Italian = true;
      b.dataHash = hash(b.data);
    },
  ]) {
    const copy = structuredClone(s);
    edit(copy);
    assert.throws(() => compileCombatClosure(copy));
  }
});
