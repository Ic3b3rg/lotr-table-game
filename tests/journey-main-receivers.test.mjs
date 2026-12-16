import test from 'node:test';
import assert from 'node:assert/strict';
import { runtime } from './adventure3-startup-runtime.mjs';
import { mainAuthority } from './journey-main-helper.mjs';
import { addEncounter } from './fixtures/map-encounters.mjs';
import { resignJourneyMain } from './fixtures/journey-main.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import { buildSync } from 'esbuild';

const code = buildSync({
  stdin: {
    contents: "export {startPhaseEvent} from './src/scenario/runtime'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
}).outputFiles[0].contents;
const { startPhaseEvent } = await import(
  'data:text/javascript;base64,' + Buffer.from(code).toString('base64')
);

const origin = (type) => ({ type, load: 'hash-match-positional', parameterHash: hash(type) });
const local = (name) => ({ scope: 'local', name });
const guarded = () => ({
  source: 'example.assets:59711',
  initial: 0,
  handlers: { REVEALED: 1 },
  deferredHandlers: {},
  variables: [{ name: 'sent', type: 'bool', value: false }],
  states: [
    { index: 0, actions: [], transitions: {} },
    {
      index: 1,
      actions: [
        {
          index: 0,
          op: 'whenTrue',
          ref: local('sent'),
          event: 'FINISHED',
          origin: origin('FFG.Common.Actions.CheckBool'),
        },
        {
          index: 1,
          op: 'broadcast',
          event: 'SIGNAL',
          origin: origin('HutongGames.PlayMaker.Actions.SendEventByName'),
        },
      ],
      transitions: { FINISHED: 2 },
    },
    {
      index: 2,
      actions: [
        {
          index: 0,
          op: 'set',
          target: local('sent'),
          value: true,
          origin: origin('FFG.Common.Actions.SetFlag'),
        },
        { index: 1, op: 'release', origin: origin('FFG.Common.Actions.FinishProcessingEvent') },
      ],
      transitions: { FINISHED: 0 },
    },
  ],
});
test('a one-sided source condition falls through on false and skips a repeated broadcast on true', async () => {
  const c = (await mainAuthority()).continuation;
  const d = guarded();
  c.startup.pack.definitions.push(d);
  resignJourneyMain(c);
  const pack = runtime.validateJourneyDepartureSource(c).startup.pack;
  const actor = {
    id: 'sender',
    kind: 'encounter',
    definition: d.source,
    state: 0,
    entry: 0,
    variables: { sent: false },
    processing: 0,
    settled: true,
    started: [],
    completed: [],
  };
  const sc = {
    id: 'example',
    phase: 'action',
    pack,
    journeyMain: { tokens: [] },
    instances: [actor],
    tasks: [],
    events: [],
    effects: [],
    play: { attempts: [], active: null },
  };
  for (let n = 0; n < 2; n++) {
    assert.equal(
      startPhaseEvent({ schemaVersion: 37, scenario: sc }, actor.id, 'REVEALED', true),
      true,
    );
    assert.equal(actor.variables.sent, true);
    assert.equal(actor.processing, 0);
    assert.equal(actor.state, 0);
    assert.equal(sc.events.filter((e) => e.event === 'SIGNAL').length, 1);
  }
});
test('one-sided checks require a certified local boolean and a real completion edge', async () => {
  const base = (await mainAuthority()).continuation;
  for (const edit of [
    (d) => {
      d.states[1].actions[0].event = 'MISSING';
    },
    (d) => {
      d.variables[0].type = 'int';
      d.variables[0].value = 1;
    },
    (d) => {
      d.states[1].actions[0].origin.type = 'HutongGames.PlayMaker.Actions.BoolAllTrue';
    },
  ]) {
    const c = structuredClone(base),
      d = guarded();
    edit(d);
    c.startup.pack.definitions.push(d);
    resignJourneyMain(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c));
  }
});
function update(c) {
  c.startup.pack.manifest.journeyMain.generatorHash = hash(c.generator);
  resignJourneyMain(c);
}
test('A3 keeps non-selectable catalog records, requiring receivers for every source that can enter play', async () => {
  const c = (await mainAuthority()).continuation;
  const { selection, placement } = c.generator.template;
  const source = addEncounter({ assembly: { selection }, placement }, { type: 3 });
  update(c);
  const keep = structuredClone(c);
  const parsed = runtime.validateJourneyDepartureSource(c);
  assert.deepEqual(c, keep);
  assert.equal(parsed.generator.template.placement.models.at(-1).source, source);
  for (const type of [0, 2, 4]) {
    const changed = structuredClone(c);
    changed.generator.template.selection.encounters.at(-1).type = type;
    update(changed);
    assert.throws(() => runtime.validateJourneyDepartureSource(changed), /Closure degli incontri/);
  }
  for (const field of ['requiredSources', 'optionalSources']) {
    const changed = structuredClone(c);
    changed.generator.template.selection.groups[0][field].push(source);
    update(changed);
    assert.throws(() => runtime.validateJourneyDepartureSource(changed), /Closure degli incontri/);
  }
  const placed = structuredClone(c);
  placed.generator.template.selection.sections[1].fixedEncounterSources = [source];
  placed.generator.template.placement.sections[1].sectionEncounterSources = [source];
  update(placed);
  assert.throws(() => runtime.validateJourneyDepartureSource(placed), /Closure degli incontri/);
});
