import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { closureFixture, groupFixture, sha } from './fixtures/combat-closure.mjs';
import { attachActivationSource } from './fixtures/shadow-activations.mjs';
import { selectGroupInstruction } from '../dist/combat-library.mjs';
import { digest } from '../dist/map-freeze-library.mjs';

const built = buildSync({
  stdin: {
    contents: `
      export { preflightSourceShadow, advanceSourceActivations, shadowWarning,sourceShadowAvailability } from './src/scenario/round-source';
      export { initialCombat, combatPending } from './src/combat/controller';
      export { compileCombatClosure } from './src/combat/closure-compiler';
      export { activationTargets } from './src/combat/movement';
    `,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node24',
});
const {
  preflightSourceShadow,
  shadowWarning,
  sourceShadowAvailability,
  advanceSourceActivations,
  initialCombat,
  compileCombatClosure,
  activationTargets,
} = await import(
  `data:text/javascript;base64,${Buffer.from(Buffer.from(built.outputFiles[0].contents).toString() + '\n//# sourceURL=shadow-activation-preflight.mjs').toString('base64')}`
);

// Invented two-group encounter: a--b--c, hero at a, threat at b.
function encounter({ forcedMove = true, reverse = false, change = () => {} } = {}) {
  const source = attachActivationSource(closureFixture(), ['fixture.assets:40']);
  const first = source.assets.find((a) => a.cls === 'EnemyModel');
  first.data.Traits = 0;
  first.data.Activations = [{ m_FileID: 0, m_PathID: 50 }];
  const second = structuredClone(first);
  second.source = 'fixture.assets:11';
  second.data.Activations = [{ m_FileID: 0, m_PathID: 51 }];
  source.models.push(second.source);
  source.assets.push(second);
  source.texts.push({
    key: 'invented-move',
    value: 'Invented movement consequence.',
    file: 'fixture.assets',
    locator: 'invented-move',
    sha256: sha('Invented movement consequence.'),
  });
  source.additions[0].effect = { op: 'gain-boon', boon: 'hidden' };
  source.additions[0].predicate = 'always';
  source.additions.push({
    key: 'invented-move',
    textHash: sha('Invented movement consequence.'),
    predicate: 'always',
    window: 'condition-known',
    effect: { op: 'move-pair-toward-threat', amount: 1 },
  });
  source.assets.find((a) => a.source === 'fixture.assets:50').data.KeyAttackAdditionalEffect =
    forcedMove ? 'invented-move' : '';
  if (!forcedMove) source.additions.pop();
  source.assets.find((a) => a.source === 'fixture.assets:51').data.MinGroupSize = 1;
  change(source, second);
  source.assets.forEach((a) => (a.dataHash = digest(a.data)));
  const artifact = compileCombatClosure(source);
  const groups = [
    { ...groupFixture(), id: 'first', bonuses: [], spaceId: 'a' },
    { ...groupFixture(), id: 'later', source: 'fixture.assets:11', bonuses: [], spaceId: 'c' },
  ];
  if (reverse) groups.reverse();
  const spaces = ['a', 'b', 'c'];
  return {
    preparation: {
      heroes: [{ heroId: 'invented-hero', playerId: '00000000-0000-4000-8000-000000000001' }],
    },
    physical: { snapshot: { active: null, resolution: { resources: { boons: [] } } } },
    round: { id: '00000000-0000-4000-8000-000000000002', number: 1, phase: 'action' },
    journey: { heroes: [{ heroId: 'invented-hero', spaceId: 'ordinary-a' }] },
    scenario: {
      id: '00000000-0000-4000-8000-000000000003',
      rounds: { active: null, frames: [] },
      pack: {
        definitions: [],
        manifest: {
          combat: artifact,
          rounds: {
            configuration: { initialEnemyGroups: [], disableDarkness: false },
            bindings: {
              round: 'round',
              threat: 'threat',
              darkness: 'darkness',
              darknessOverride: 'override',
            },
            events: { end: 'ROUND_END', start: 'ROUND_START' },
            threat: { perHero: 1, perToken: 1, perUnexploredTile: 1, limit: 64 },
            darkness: {
              spaces: spaces.map((id) => ({ id, hasDarkness: false })),
              tokenPrefabs: [],
            },
          },
          followup: {},
          prefabs: [{ source: 'fixture.assets:90', nodeType: 'threat', sourceNodeType: 2 }],
        },
      },
      globals: { round: 1, threat: 0, darkness: false, override: '' },
      enemies: { groups },
      tiles: [{ source: 'fixture.assets:40', visible: true, explored: true }],
      threats: [],
      instances: [
        {
          id: 'threat-b',
          visible: true,
          stopped: false,
          prefab: 'fixture.assets:90',
          spaceId: 'b',
          kind: 'node',
        },
      ],
      spaceBindings: spaces.map((id) => ({ id: 'ordinary-' + id, sourceId: id })),
      tasks: [],
      events: [],
    },
    mapGeneration: {
      status: 'frozen',
      projection: {
        spaces: spaces.map((id) => ({ id, tileSource: 'fixture.assets:40' })),
        movementGraph: {
          edges: [
            { a: 'a', b: 'b' },
            { a: 'b', b: 'c' },
          ],
        },
      },
    },
  };
}

test('whole Shadow gates a later attack enabled by forced movement before any phase effect', () => {
  const state = encounter(),
    before = structuredClone(state);
  const later = state.scenario.enemies.groups[1];
  assert.equal(
    activationTargets(
      state,
      later.spaceId,
      state.scenario.pack.manifest.combat.compiled.models[1].instructions[0].activation,
      null,
      0,
    )[0].branch,
    'alternative',
  );
  assert.throws(
    () => preflightSourceShadow(state, '0'.repeat(64)),
    (error) => error.code === 'ROUND_SOURCE_CAPABILITY' && /benefici/.test(error.message),
  );
  assert.deepEqual(state, before, 'no movement, draw, RNG, tick, threat or receipt is committed');

  for (const options of [{ forcedMove: false }, { reverse: true }]) {
    const allowed = encounter(options),
      original = structuredClone(allowed);
    assert.doesNotThrow(() => preflightSourceShadow(allowed, '0'.repeat(64)));
    assert.deepEqual(allowed, original, 'unreachable or already completed alternatives stay legal');
  }
});

test('a later or ineligible forced move cannot reserve a boon for a finished alternative', () => {
  for (const options of [
    { reverse: true },
    {
      change(source) {
        source.assets.find((a) => a.source === 'fixture.assets:50').data.MaxGroupSize = 1;
        const fallback = structuredClone(
          source.assets.find((a) => a.source === 'fixture.assets:50'),
        );
        fallback.source = 'fixture.assets:52';
        fallback.data._id = 2;
        fallback.data.MaxGroupSize = 3;
        fallback.data.KeyAttackAdditionalEffect = '';
        source.assets.push(fallback);
        source.assets
          .find((a) => a.cls === 'EnemyModel')
          .data.Activations.push({ m_FileID: 0, m_PathID: 52 });
        source.shadow.instructions.push({
          ...source.shadow.instructions[0],
          source: fallback.source,
        });
      },
    },
  ]) {
    const state = encounter(options);
    state.physical.boons = { runtimeReady: false };
    const before = structuredClone(state);
    assert.doesNotThrow(() => preflightSourceShadow(state));
    assert.deepEqual(state, before);
  }
  const enabled = encounter();
  enabled.physical.boons = { runtimeReady: false };
  assert.throws(() => preflightSourceShadow(enabled), /benefici/);
});

test('groups with no reachable hero finish their alternatives and let the Shadow continue once', () => {
  const state = encounter({ forcedMove: false });
  state.content = { heroes: [{ id: 'invented-hero', name: { text: 'Invented hero' } }] };
  state.physical.entropy = '1'.repeat(64);
  state.journey.heroes[0].spaceId = 'ordinary-isolated';
  state.scenario.spaceBindings.push({ id: 'ordinary-isolated', sourceId: 'isolated' });
  state.mapGeneration.projection.spaces.push({ id: 'isolated', tileSource: 'fixture.assets:40' });
  state.mapGeneration.projection.movementGraph.edges = [];
  state.scenario.pack.manifest.rounds.darkness.spaces.push({ id: 'isolated', hasDarkness: false });
  state.round.phase = 'shadow';
  state.round.shadowStep = 'enemies';
  const frame = { id: '00000000-0000-4000-8000-000000000005', stage: 'enemies', activated: [] };
  state.scenario.rounds.active = frame.id;
  state.scenario.rounds.frames.push(frame);
  state.scenario.pending = null;
  state.combat = initialCombat(state);
  assert.equal(advanceSourceActivations(state), true);
  assert.equal(state.combat.active, null);
  assert.deepEqual(frame.activated, ['first', 'later']);
  assert.ok(state.combat.attempts.every((a) => a.returned && a.packet === null));
  assert.ok(state.scenario.enemies.groups.every((g) => g.exhausted && !g.attackReduction));
  assert.equal(state.round.shadowStep, 'darkness');
  const completed = structuredClone(state);
  assert.equal(advanceSourceActivations(state), false);
  assert.deepEqual(state, completed);
});

function mixedShadow({ small = false, near = false, artifact = false } = {}) {
  const state = encounter({
    forcedMove: false,
    change(source, second) {
      const extra = structuredClone(source.assets.find((a) => a.source === 'fixture.assets:50'));
      extra.source = 'fixture.assets:52';
      extra.data._id = 2;
      source.assets.push(extra);
      second.data.Activations.unshift({ m_FileID: 0, m_PathID: 52 });
      source.shadow.instructions.push({
        ...source.shadow.instructions[0],
        source: extra.source,
        movement: 2,
      });

      if (small) source.assets.find((a) => a.source === 'fixture.assets:51').data.MaxGroupSize = 1;
    },
  });
  if (near) state.scenario.enemies.groups[1].spaceId = 'b';
  if (artifact) state.physical.boons = { runtimeReady: false };
  return state;
}
test('Shadow checks size and reach on the same instruction without removing alternatives from the draw', () => {
  for (const artifact of [false, true]) {
    for (const options of [{}, { small: true, near: true }]) {
      const state = mixedShadow({ ...options, artifact }),
        before = structuredClone(state);
      assert.doesNotThrow(() => preflightSourceShadow(state));
      assert.deepEqual(state, before);
      const selection = selectGroupInstruction(
        state.scenario.pack.manifest.combat,
        state.scenario.enemies.groups[1],
        'invented-entropy',
        { instruction: 0, reduction: 0 },
      );
      assert.equal(selection.population.length, options.small ? 1 : 2);
    }
    for (const small of [false, true]) {
      const state = mixedShadow({ small, near: true, artifact });
      if (small) state.scenario.enemies.groups[1].figures[1].health = 0;
      const before = structuredClone(state);
      assert.throws(() => preflightSourceShadow(state), /benefici/);
      assert.deepEqual(state, before);
    }
  }
});

test('main journey warns while the group can still act, then clears the warning when the threat leaves reach', () => {
  const s = encounter({
    forcedMove: false,
    change(source) {
      source.additions[0].effect = { op: 'discard-inspiration', amount: 1 };
    },
  });
  s.schemaVersion = 37;
  s.physical.cycle = { version: 5 };
  s.physical.snapshot.decks = { damage: [], fear: [] };
  s.scenario.pack.manifest.journeyMain = {};
  s.scenario.pack.manifest.rounds.darkness.amount = 2;
  s.scenario.phase = 'action';
  s.scenario.journeyStartup = { stage: 'action' };
  s.scenario.journeyMain = {};
  s.round.heroes = [{ heroId: 'invented-hero', turnEnded: false }];
  const before = structuredClone(s);
  assert.match(shadowWarning(s), /Danno o Paura/);
  assert.deepEqual(s, before);
  s.round.heroes[0].turnEnded = true;
  assert.equal(shadowWarning(s), undefined);
  const closed = structuredClone(s);
  assert.deepEqual(sourceShadowAvailability(s), { enabled: true, reason: null });
  assert.deepEqual(s, closed, 'no cards are drawn while checking an empty deck');
  s.physical.snapshot.decks.damage.push('one');
  assert.equal(sourceShadowAvailability(s).enabled, true);
  assert.deepEqual(s.physical.snapshot.decks.damage, ['one']);
  s.round.heroes[0].turnEnded = false;
  s.scenario.enemies.groups[0].exhausted = true;
  assert.equal(shadowWarning(s), undefined, 'the remaining group has no legal primary');
  s.scenario.enemies.groups[0].exhausted = false;
  s.physical.snapshot.decks = { damage: Array(12).fill(0), fear: Array(12).fill(0) };
  assert.equal(shadowWarning(s), undefined, 'adequate supply clears the forecast');
});
