import test from 'node:test';
import assert from 'node:assert/strict';
import { resignJourneyMain } from './fixtures/journey-main.mjs';
import { runtime } from './adventure3-startup-runtime.mjs';
import { mainAuthority } from './journey-main-helper.mjs';
import { hash } from './fixtures/map-freeze.mjs';

test('main accessor preserves narrow historical preflight contexts and rejects partial main authority', async () => {
  const { mainRuntime } = await import('./journey-main-helper.mjs');
  assert.equal(mainRuntime.journeyMain({ scenario: {} }), undefined);
  assert.throws(() =>
    mainRuntime.journeyMain({
      scenario: { journeyMain: { version: 'source-journey-main-A3-v1' } },
    }),
  );
  assert.throws(() =>
    mainRuntime.journeyMain({
      scenario: { pack: { manifest: { journeyMain: { version: 'source-journey-main-A3-v1' } } } },
    }),
  );
});

test('mandatory selectable initialization supports source flags and stored localization keys', async () => {
  const c = (await mainAuthority()).continuation;
  const d = c.startup.pack.definitions[0];
  d.variables.push(
    { name: 'revealedOnce', type: 'bool', value: false },
    { name: 'revealKey', type: 'string', value: '' },
  );
  const initial = d.states.find((s) => s.index === d.initial);
  initial.actions.push(
    {
      index: 0,
      op: 'set',
      target: { scope: 'local', name: 'revealedOnce' },
      value: true,
      origin: {
        type: 'FFG.Common.Actions.SetFlag',
        load: 'hash-match-positional',
        parameterHash: '1'.repeat(64),
      },
    },
    {
      index: 1,
      op: 'set',
      target: { scope: 'local', name: 'revealKey' },
      value: 'invented.localized.key',
      origin: {
        type: 'FFG.Common.Actions.StoreKey',
        load: 'hash-match-positional',
        parameterHash: '2'.repeat(64),
      },
    },
  );
  resignJourneyMain(c);
  assert.doesNotThrow(() => runtime.validateJourneyDepartureSource(c));
});

test('a deferred optional click leaves complete mandatory initialization and reveal executable', async () => {
  const c = (await mainAuthority()).continuation;
  c.startup.pack.definitions.push({
    source: 'example.assets:55555',
    initial: 0,
    variables: [],
    handlers: { REVEALED: 1 },
    deferredHandlers: {},
    states: [
      {
        index: 0,
        actions: [],
        transitions: {},
        deferredTransitions: { 'NODE CLICKED': 'invented optional interaction' },
      },
      {
        index: 1,
        actions: [
          {
            index: 0,
            op: 'release',
            origin: {
              type: 'FFG.Common.Actions.FinishProcessingEvent',
              load: 'hash-match-positional',
              parameterHash: '3'.repeat(64),
            },
          },
        ],
        transitions: { FINISHED: 0 },
      },
    ],
  });
  resignJourneyMain(c);
  const certifyDeferred = (required = false) => {
    const cert = c.startup.certificates.at(-1);
    cert.states[0].transitions = { ...cert.states[0].transitions, 'NODE CLICKED': 2 };
    cert.states.push({ index: 2, actions: [], transitions: {} });
    cert.deferredEdges = [
      { from: 0, event: 'NODE CLICKED', to: 2, capability: 'invented optional interaction' },
    ];
    if (required) {
      cert.handlers = { ...cert.handlers, REVEALED: 1 };
      cert.deferredEdges.push({
        from: null,
        event: 'REVEALED',
        to: 1,
        capability: 'invented missing required reveal',
      });
    }
    c.startupHash = hash(c.startup);
  };
  certifyDeferred();
  assert.doesNotThrow(() => runtime.validateJourneyDepartureSource(c));
  c.startup.pack.definitions.at(-1).deferredHandlers.REVEALED = 'invented missing required reveal';
  delete c.startup.pack.definitions.at(-1).handlers.REVEALED;
  resignJourneyMain(c);
  certifyDeferred(true);
  assert.throws(() => runtime.validateJourneyDepartureSource(c));
});

test('a mandatory reveal broadcast cannot reach a deferred custom receiver', async () => {
  const c = (await mainAuthority()).continuation;
  const d = {
    source: 'example.assets:55556',
    initial: 0,
    variables: [],
    handlers: { REVEALED: 1 },
    deferredHandlers: { REQUIRED_CUSTOM: 'invented missing custom receiver' },
    states: [
      { index: 0, actions: [], transitions: {} },
      {
        index: 1,
        actions: [
          {
            index: 0,
            op: 'broadcast',
            event: 'REQUIRED_CUSTOM',
            origin: {
              type: 'HutongGames.PlayMaker.Actions.SendEventByName',
              load: 'hash-match-positional',
              parameterHash: '4'.repeat(64),
            },
          },
        ],
        transitions: { FINISHED: 2 },
      },
      {
        index: 2,
        actions: [
          {
            index: 0,
            op: 'release',
            origin: {
              type: 'FFG.Common.Actions.FinishProcessingEvent',
              load: 'hash-match-positional',
              parameterHash: '5'.repeat(64),
            },
          },
        ],
        transitions: { FINISHED: 0 },
      },
    ],
  };
  c.startup.pack.definitions.push(d);
  resignJourneyMain(c);
  const cert = c.startup.certificates.at(-1);
  cert.handlers = { ...cert.handlers, REQUIRED_CUSTOM: 3 };
  cert.states.push({ index: 3, actions: [], transitions: {} });
  cert.deferredEdges.push({
    from: null,
    event: 'REQUIRED_CUSTOM',
    to: 3,
    capability: 'invented missing custom receiver',
  });
  c.startupHash = hash(c.startup);
  assert.throws(
    () => runtime.validateJourneyDepartureSource(c),
    /Broadcast con ricevitore non compilato/,
  );
});

test('complete prospective main authority admits all four owners, ordinary combat, exploration, Shadow and terminal', async () => {
  const source = await mainAuthority();
  const result = runtime.validateJourneyDepartureSource(source.continuation);
  assert.equal(result.s.version, 'source-camp-departure-A3-v2');
  assert.equal(result.startup.pack.manifest.journeyMain.owners.length, 4);
  assert.equal(
    result.startup.pack.manifest.combat.source.shadow.version,
    'source-shadow-activations-v1',
  );
  assert.equal(result.startup.pack.manifest.failure.next.id, 4);
  assert.equal(result.startup.pack.manifest.exploration.inspiration, 1);
  assert.doesNotThrow(() => runtime.validateCampDepartureSource(source));
});

for (const [label, edit] of [
  ['missing fixed owner', (c) => c.startup.pack.manifest.prefabs.pop()],
  [
    'missing main receiver',
    (c) => delete c.startup.pack.definitions[0].handlers.A2_EGLANTINE_FOUND,
  ],
  ['missing threshold', (c) => c.startup.pack.manifest.followup.thresholds.pop()],
  ['missing failure', (c) => delete c.startup.pack.manifest.failure],
  [
    'antidote selector no longer reads the actual remaining resource',
    (c) => {
      const owner = c.startup.pack.manifest.journeyMain.owners[0];
      const ranger = c.startup.pack.definitions.find((d) => d.source === owner.definition);
      ranger.states.find((s) => s.index === 29).actions[0].value = { kind: 'literal', value: 0 };
    },
  ],
  [
    'antidote selector maps remaining values to different challenges',
    (c) => {
      const owner = c.startup.pack.manifest.journeyMain.owners[0];
      const ranger = c.startup.pack.definitions.find((d) => d.source === owner.definition);
      const cases = ranger.states.find((s) => s.index === 29).actions[0].cases;
      [cases[0].event, cases[2].event] = [cases[2].event, cases[0].event];
    },
  ],
  [
    'wrong next model',
    (c) => {
      c.startup.pack.manifest.failure.next.id = 5;
      for (const s of c.startup.pack.definitions[0].states)
        for (const a of s.actions) if (a.op === 'nextAdventure') a.id = 5;
    },
  ],
  [
    'rebound fixed identity',
    (c) =>
      (c.startup.pack.manifest.prefabs[1].modelSource =
        c.startup.pack.manifest.prefabs[0].modelSource),
  ],
  [
    'changed real resource delta',
    (c) =>
      (c.startup.pack.definitions[0].states.find((s) => s.index === 20).actions[0].value.value =
        -2),
  ],
  [
    'changed initialized remaining',
    (c) => (c.startup.pack.globals.find((g) => g.name === 'mainRemaining').value = 0),
  ],
  [
    'wrong catalog',
    (c) => (c.startup.pack.manifest.startupPreparation.catalogHash = '0'.repeat(64)),
  ],
  [
    'wrong front binding',
    (c) => (c.startup.pack.manifest.startupPreparation.frontsFingerprint = '0'.repeat(64)),
  ],
  [
    'wrong prepared policy',
    (c) =>
      (c.startup.pack.preparedEffects = [
        {
          skillId: c.deckCatalog.cards.find((x) => x.kind === 'basic').id,
          cardHash: '0'.repeat(64),
          effect: 'inspiration',
          amount: 1,
        },
      ]),
  ],
  [
    'changed objective spawn budget',
    (c) =>
      (c.startup.pack.definitions[0].states.find((s) => s.index === 24).actions[0].right.value = 9),
  ],
  [
    'changed threshold spawn budget',
    (c) =>
      (c.startup.pack.definitions.find(
        (d) => d.source === 'example.assets:52001',
      ).states[1].actions[0].right.value = 6),
  ],
  [
    'changed antidote branch',
    (c) =>
      (c.startup.pack.definitions
        .find((d) => d.source === c.startup.pack.manifest.journeyMain.owners[0].definition)
        .states.find((s) => s.index === 29).transitions['2'] = 31),
  ],
  [
    'changed ranger boolean binding',
    (c) =>
      (c.startup.pack.definitions[1].states[3].actions[0].ref = {
        scope: 'global',
        name: 'mainFound',
      }),
  ],
  [
    'swapped assist and supplies threat',
    (c) => {
      const d = c.startup.pack.definitions[1];
      d.states[7].actions[2].value.value = 4;
      d.states[24].actions[1].value.value = -4;
    },
  ],
  [
    'changed ranger section reveal',
    (c) => (c.startup.pack.definitions[1].states[23].actions[0].sectionId = 2),
  ],
  [
    'changed arrow accumulation owner',
    (c) => (c.startup.pack.definitions[1].states[27].actions[0].sum.name = 'Last Result'),
  ],
  ['changed resource initialization', (c) => (c.startup.pack.definitions[2].initial = 2)],
  [
    'missing adjacent receiver',
    (c) => delete c.startup.pack.definitions[0].handlers.ADJACENT_TILE_EXPLORED,
  ],
  [
    'changed source delay',
    (c) => (c.startup.pack.definitions[1].states[20].actions[0].seconds = 20),
  ],
  [
    'changed threshold participant branch',
    (c) =>
      (c.startup.pack.definitions
        .find((d) => d.source === 'example.assets:52002')
        .states.find((s) => s.index === 4).actions[1].greaterEvent = 'SMALL'),
  ],
])
  test(`main authority rejects independently re-signed ${label} without mutation`, async () => {
    const c = (await mainAuthority()).continuation;
    assert.doesNotThrow(
      () => runtime.validateJourneyDepartureSource(c),
      'complete valid control warms the source cache',
    );
    edit(c);
    resignJourneyMain(c);
    const before = structuredClone(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c));
    assert.deepEqual(c, before);
  });

test('finite combat capacity includes every reachable packet size, bonus and required extra without drawing or assuming negation', async () => {
  const { mainRuntime } = await import('./journey-main-helper.mjs');
  const instruction = {
    minimum: 1,
    maximum: 3,
    damage: [
      { size: 1, damage: 2, fear: 1 },
      { size: 2, damage: 3, fear: 2 },
      { size: 3, damage: 4, fear: 3 },
    ],
    addition: { effect: { op: 'suffer', family: 'fear', amount: 2 } },
  };
  const artifact = {
    compiled: {
      models: [
        { source: 'example.assets:1', instructions: [instruction], bonuses: ['example.assets:2'] },
      ],
      bonuses: [
        { source: 'example.assets:2', languageEligible: true, damage: 1, fear: 2, blocked: [] },
      ],
    },
  };
  const group = {
    id: 'invented',
    source: 'example.assets:1',
    figures: [{ health: 1 }, { health: 1 }, { health: 1 }],
    bonuses: ['example.assets:2'],
  };
  const before = structuredClone({ artifact, group });
  assert.deepEqual(mainRuntime.combatStockDemand(artifact, [group, group]), {
    damage: 10,
    fear: 14,
  });
  group.figures[2].health = 0;
  assert.deepEqual(mainRuntime.combatStockDemand(artifact, [group]), { damage: 4, fear: 6 });
  assert.deepEqual(
    artifact,
    before.artifact,
    'the bound never consumes a draw or mutates source material',
  );
  assert.deepEqual(
    mainRuntime.mainCombatStockProblems({ scenario: null }, { damage: 999, fear: 999 }),
    [],
    'historical semantics are unchanged',
  );
});

test('warm main combat cache revalidates complete changed content despite coherently re-signed headers', async () => {
  const { mainRuntime } = await import('./journey-main-helper.mjs');
  const pack = (await mainAuthority()).continuation.startup.pack;
  const state = {
    schemaVersion: 37,
    scenario: { pack, journeyMain: { version: 'source-journey-main-A3-v1', tokens: [] } },
    physical: { cycle: { version: 5 } },
  };
  const known = mainRuntime.combatArtifact(state);
  assert.equal(mainRuntime.combatArtifact(state), known);
  const artifact = pack.manifest.combat;
  artifact.compiled.models[0].instructions[0].damage[0].damage++;
  artifact.fingerprint = hash({ source: artifact.source, compiled: artifact.compiled });
  assert.throws(() => mainRuntime.combatArtifact(state), /non derivato/);
});

for (const [label, edit] of [
  [
    'changed adjacent participant comparison',
    (c) => {
      const p = c.startup.pack.definitions[0];
      p.states.flatMap((s) => s.actions).find((a) => a.op === 'compareInt').right.value = 4;
    },
  ],
  [
    'repeated revealed section',
    (c) => {
      const p = c.startup.pack.definitions[0];
      p.states.find((s) =>
        s.actions.some((a) => a.op === 'section' && a.sectionId === 2),
      ).actions[1].value = 2;
    },
  ],
  [
    'zero remaining incorrectly repeating first-fruit progression',
    (c) => {
      const p = c.startup.pack.definitions[0],
        s = p.states.find((s) => s.index === 21);
      s.transitions['0'] = s.transitions['2'];
    },
  ],
  [
    'unearned main resource event in mandatory initialization',
    (c) => {
      const d = c.startup.pack.definitions.find((d) => d.source === 'example.assets:51000');
      d.states[0].actions.push({
        index: 0,
        op: 'broadcast',
        event: 'A2_EGLANTINE_FOUND',
        origin: {
          type: 'HutongGames.PlayMaker.Actions.SendEventByName',
          load: 'hash-match-positional',
          parameterHash: '6'.repeat(64),
        },
      });
    },
  ],
])
  test('main required source rejects re-signed ' + label, async () => {
    const c = (await mainAuthority()).continuation;
    assert.doesNotThrow(() => runtime.validateJourneyDepartureSource(c));
    edit(c);
    resignJourneyMain(c);
    const before = structuredClone(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c));
    assert.deepEqual(c, before);
  });

for (const [label, edit] of [
  [
    'nonzero initial cumulative antidote result',
    (c) => {
      const pack = c.startup.pack,
        cap = pack.manifest.journeyMain;
      pack.definitions
        .find((d) => d.source === cap.owners[0].definition)
        .variables.find((v) => v.name === 'Last Result').value = 3;
    },
  ],
  [
    'main remaining counter written during unrelated initialization',
    (c) => {
      const p = c.startup.pack.definitions[0],
        cap = c.startup.pack.manifest.journeyMain;
      p.states[0].actions.push({
        index: 0,
        op: 'set',
        target: { scope: 'global', name: cap.bindings.remaining },
        value: 2,
        origin: {
          type: 'HutongGames.PlayMaker.Actions.SetIntValue',
          load: 'hash-match-positional',
          parameterHash: '7'.repeat(64),
        },
      });
    },
  ],
])
  test('main live initialization rejects re-signed ' + label, async () => {
    const c = (await mainAuthority()).continuation;
    assert.doesNotThrow(() => runtime.validateJourneyDepartureSource(c));
    edit(c);
    resignJourneyMain(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c));
  });

test('pure ranger no-resource inspection shows the current nonlogging popup without entering a source state', async () => {
  const { mainRuntime } = await import('./journey-main-helper.mjs');
  const pack = (await mainAuthority()).continuation.startup.pack,
    cap = pack.manifest.journeyMain;
  const state = {
    schemaVersion: 37,
    scenario: {
      pack,
      globals: { [cap.bindings.found]: false },
      journeyMain: { version: cap.version, tokens: [] },
    },
    physical: { cycle: { version: 5 } },
  };
  const instance = {
    id: 'ranger',
    definition: cap.owners[0].definition,
    state: 2,
    visible: true,
    settled: true,
    stopped: false,
    variables: { ARROW: false, SUPPLIES: false },
  };
  const before = structuredClone({ state, instance });
  const information = mainRuntime.mainInformation(state, instance);
  assert.equal(
    information.map((t) => t.text ?? '').join(''),
    'Raccogliete almeno un frutto inventato.',
  );
  assert.deepEqual(
    { state, instance },
    before,
    'inspection never consumes an action, cursor, flag or log',
  );
  instance.variables.ARROW = true;
  assert.equal(mainRuntime.mainInformation(state, instance), undefined);
  instance.variables.ARROW = false;
  state.scenario.globals[cap.bindings.found] = true;
  assert.equal(
    mainRuntime.mainInformation(state, instance),
    undefined,
    'a later branch is not exposed as current inspection',
  );
});

for (const [label, edit] of [
  [
    'swapped fixed resources',
    (m) => {
      const [, a, b] = m.journeyMain.owners;
      [a.model, b.model] = [b.model, a.model];
    },
  ],
  ['missing tile presentation', (m) => m.exploration.tiles.pop()],
  ['missing bonus skills', (m) => (m.failure.partyBonus.skills = [])],
  [
    'duplicate bonus skill',
    (m) => m.failure.partyBonus.skills.push(m.failure.partyBonus.skills[0]),
  ],
])
  test('rejects re-signed departure with ' + label, async () => {
    const c = (await mainAuthority()).continuation;
    edit(c.startup.pack.manifest);
    resignJourneyMain(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c));
  });
