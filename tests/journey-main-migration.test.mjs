import test from 'node:test';
import assert from 'node:assert/strict';
import { mainRuntime as runtime } from './journey-main-helper.mjs';

test('schemas1–36 reject main forms at active, origin, authority and linear archive paths', () => {
  const forms = [{ physical: { cycle: { version: 5 } } }];
  const scenarios = [
    { journeyMain: {} },
    { conclusion: { version: 'source-journey-main-A3-v1' } },
    { tasks: [{ kind: 'exploration', adjacent: [6] }] },
    { tasks: [{ kind: 'exploration', adjacentIndex: 5 }] },
    { pack: { manifest: { journeyMain: {} } } },
    { pack: { manifest: { combat: { version: 'combat-closure-A3-main-v1' } } } },
    { pack: { manifest: { combat: { source: { format: 'combat-closure-A3-main-v1' } } } } },
    ...['campDeparture', 'battleStartup'].flatMap((key) => [
      { pack: { manifest: { [key]: { version: 'source-camp-departure-A3-v2' } } } },
      {
        pack: {
          manifest: {
            [key]: {
              version: 'source-camp-departure-v1',
              continuation: { version: 'source-camp-departure-A3-v2' },
            },
          },
        },
      },
      {
        pack: {
          manifest: {
            [key]: {
              version: 'source-camp-departure-v1',
              continuation: {
                version: 'source-camp-departure-A3-v1',
                startup: { pack: { manifest: { journeyMain: {} } } },
              },
            },
          },
        },
      },
    ]),
  ];
  for (const scenario of scenarios)
    forms.push(
      { scenario },
      { physical: { cycle: { seed: { scenario } } } },
      { episodes: [{ scenario }] },
      { episodes: [{ physical: { cycle: { seed: { scenario } } } }] },
    );
  for (let schemaVersion = 1; schemaVersion <= 36; schemaVersion++)
    for (const form of forms) {
      assert.equal(runtime.hasJourneyMainForms(form), true);
      assert.throws(() => runtime.parseState({ schemaVersion, ...form }), /principale.*storico/i);
    }
});

test('cycles1–4 reject disguised main authority even under schema37', () => {
  for (let version = 1; version <= 4; version++)
    for (const form of [
      { scenario: { journeyMain: {} }, physical: { cycle: { version } } },
      {
        physical: {
          cycle: { version, seed: { scenario: { pack: { manifest: { journeyMain: {} } } } } },
        },
      },
      {
        episodes: [
          {
            scenario: { pack: { manifest: { journeyMain: {} } } },
            physical: { cycle: { version } },
          },
        ],
      },
    ])
      assert.throws(
        () => runtime.parseState({ schemaVersion: 37, ...form }),
        /principale.*ledger storico/i,
      );
});

test('arbitrary dictionary names, narrative and card text never become main authority', () => {
  const inert = {
    metadata: { journeyMain: {}, version: 'source-camp-departure-A3-v2' },
    content: { texts: { journeyMain: 'source-journey-main-A3-v1' } },
    scenario: {
      globals: { journeyMain: 'source-camp-departure-A3-v2' },
      pack: { name: 'journeyMain' },
    },
  };
  assert.equal(runtime.hasJourneyMainForms(inert), false);
  assert.equal(runtime.hasHistoricalJourneyMainCycle(inert), false);
  assert.equal(runtime.journeyMain({ scenario: null }), undefined);
  assert.equal(
    runtime.journeyMain({
      scenario: { journeyStartup: { stage: 'action' }, pack: { manifest: {} } },
    }),
    undefined,
  );
});
