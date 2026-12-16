import test from 'node:test';
import assert from 'node:assert/strict';
import { runtime } from './adventure3-startup-runtime.mjs';
import { mainAuthority } from './journey-main-helper.mjs';
import { resignJourneyMain } from './fixtures/journey-main.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import { compileSourceDeployment, compileCombatClosure } from '../dist/combat-library.mjs';

async function withReserve() {
  const c = (await mainAuthority()).continuation;
  const manifest = c.startup.pack.manifest;
  const source = manifest.followup.deployment.source;
  const model = source.assets.find((a) => a.source === source.adventure);
  model.data.StartingEnemyReserveList = [{ Enemy: { m_FileID: 0, m_PathID: 4567 }, Quantity: 3 }];
  model.dataHash = hash(model.data);
  manifest.followup.deployment = compileSourceDeployment(source);
  const combat = manifest.combat.source;
  combat.deploymentFingerprint = manifest.followup.deployment.fingerprint;
  manifest.combat = compileCombatClosure(combat);
  manifest.journeyStartup.reserved = [
    { source: source.adventure.split(':')[0] + ':4567', count: 3 },
  ];
  resignJourneyMain(c);
  return c;
}
test('an explicit reserve outside the owned products never adds a model to the deployment pool', async () => {
  const c = await withReserve(),
    before = structuredClone(c);
  const { startup } = runtime.validateJourneyDepartureSource(c);
  const p = startup.pack.manifest;
  const ref = p.journeyStartup.reserved[0].source;
  assert.ok(!p.followup.deployment.compiled.models.some((m) => m.source === ref));
  assert.ok(!p.combat.source.models.includes(ref));
  assert.deepEqual(c, before);
});
test('a different reserve cannot take copies from an owned model or invent another reference', async () => {
  const c = await withReserve(),
    manifest = c.startup.pack.manifest;
  for (const source of [
    manifest.followup.deployment.compiled.models[0].source,
    'example.assets:4568',
    'fixture.assets:4567',
  ]) {
    manifest.journeyStartup.reserved[0].source = source;
    resignJourneyMain(c);
    assert.throws(() => runtime.validateJourneyDepartureSource(c), /riserv/i);
  }
});
