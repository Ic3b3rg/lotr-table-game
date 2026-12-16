import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { phaseState } from './battle-rounds-runtime-helper.mjs';
import { battleRuntime as runtime } from './battle-combat-runtime.mjs';

function crossFirstThreshold(state) {
  runtime.beginSourceShadow(state, randomUUID(), '3'.repeat(64));
  runtime.advanceSourceActivations(state);
  runtime.finishSourceDarkness(state);
  const frame = state.scenario.rounds.frames.at(-1);
  Object.assign(frame.threat, { before: 7, after: 14 });
  runtime.applySourceThreat(state, randomUUID());
  runtime.advanceSourceShadow(state);
  const q = state.scenario.pending;
  assert.equal(q.kind, 'physical');
  const run = state.physical.runs.find((r) => r.id === q.physical.parentId);
  const hero = state.physical.heroes.findIndex((h) => h.heroId === q.heroId);
  assert.ok(hero >= 0);
  assert.equal(run.program.combat.roundId, state.round.id);
  assert.equal(state.physical.snapshot.resolution.sourceTest.stat, 'agility');
  assert.deepEqual(run.program.children, [
    {
      kind: 'group-suffer',
      hero,
      heroes: [hero],
      family: 'damage',
      amount: 2,
      negate: 'agility',
      face: 'faceup',
    },
  ]);
  assert.equal(q.actorPlayerId, state.physical.heroes[hero].playerId);
  assert.equal(
    q.text[0].text,
    'Bersaglio inventato ' + state.content.heroes.find((h) => h.id === q.heroId).name.text + '.',
  );
  return q.heroId;
}

test('first battle threshold targets one hero and repeats the same selection from a saved state', async () => {
  const { state } = await phaseState({ arrow: true });
  const copy = structuredClone(state);
  assert.equal(crossFirstThreshold(state), crossFirstThreshold(copy));
});

test('unrelated windows and optional unavailable boons do not prevent battle, missing mandatory reactions do', async () => {
  const { state } = await phaseState({
    sourceEdit: (_d, source) => {
      const d = source.definitions.find((d) => d.id === 'role-1-skill-1');
      const windows = ['start-own-turn', 'during-own-turn', 'after-test', 'would-suffer'];
      d.clauses = windows.length;
      source.clauses = windows.map((window, clause) => ({
        cardId: d.id,
        definitionHash: d.definitionHash,
        originalHash: d.originalHash,
        locator: d.locator,
        clause,
        window,
        effect: {
          op: 'requires-capability',
          capability: window === 'after-test' ? 'boon-quantity' : window,
        },
      }));
    },
  });
  const problems = runtime.battleCombatProblems(state, state.preparation.heroes[0].heroId, {
    attack: true,
    negation: true,
  });
  assert.deepEqual(
    problems.filter((p) => p.startsWith('battle-card-window:')),
    ['battle-card-window:role-1-skill-1:would-suffer'],
  );
});

test('shadow preflight crosses the first threshold without consuming the target or cards', async () => {
  const { state } = await phaseState({ arrow: true });
  state.scenario.globals.battlePressure = 7;
  const before = structuredClone(state);
  runtime.preflightSourceShadow(state);
  assert.deepEqual(state, before);
});

test('first threshold rejects an ambiguous target or a second consequence before departure', async () => {
  const { cap } = await phaseState({ arrow: true });
  const arrow = cap.battleRounds.definitions[1].states[1].actions[0];
  arrow.boon = 'hidden';
  assert.throws(() => runtime.validateBattleRoundsSource(cap), /Bersaglio casuale/);
  delete arrow.boon;
  arrow.text[0].text = 'Nessun bersaglio';
  assert.throws(() => runtime.validateBattleRoundsSource(cap), /Bersaglio casuale/);
});
