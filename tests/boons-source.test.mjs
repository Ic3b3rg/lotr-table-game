import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { readyScenario, startScenario } from './scenario-helper.mjs';
import { reachPhysical } from './physical-helper.mjs';
import { state, text } from './fixtures/scenario.mjs';
import { boonFixture, boonGrant } from './fixtures/boons.mjs';
import { compileBoons, compilePhysicalFronts } from '../dist/physical-resolution-library.mjs';
import { digest } from '../dist/map-freeze-library.mjs';
import { readBackup } from './skill-test-helper.mjs';

test('consecutive reachable source actions preserve copy custody rather than reconstructing or dropping it', async (t) => {
  const f = boonFixture(),
    a = compileBoons(f.raw, f.boonInput);
  const combat = {
    version: 'combat-windows-v1',
    roundId: '00000000-0000-4000-8000-000000000099',
    artifactFingerprint: digest('invented context'),
    clauses: [],
    heroes: [],
  };
  const pr = (children) => ({
    profile: 'source-fronts-v1',
    combat,
    children,
    initialCredits: [0, 0],
    darknessHeroes: [],
    limits: [0, 1].map(() => ({ kind: 'requires-capability', capability: 'source-derived' })),
  });
  const ready = await readyScenario(t, (pack) => {
    pack.name = 'Fonte sintetica #94 · due azioni inventate';
    pack.manifest.scope = 'synthetic-physical-p1';
    pack.manifest.boons = { version: a.version, fingerprint: a.fingerprint };
    pack.definitions[0].states.find((s) => s.index === 9).transitions.FINISHED = 12;
    for (const [n, program] of [
      pr([boonGrant(0, 'hidden'), boonGrant(1, 'emboldened')]),
      pr([
        { kind: 'end-turn', hero: 1 },
        { kind: 'test', hero: 0, stat: 'wit', target: null },
      ]),
    ].entries())
      pack.definitions[0].states.push(
        state(
          12 + n,
          [
            {
              index: 0,
              op: 'physical',
              origin: {
                type: 'Synthetic.PhysicalProgram',
                parameterHash: digest(program),
                load: 'hash-match-positional',
              },
              text: text('Effetto inventato con custodia conservata.'),
              program,
            },
          ],
          { FINISHED: n ? 10 : 13 },
        ),
      );
  });
  for (const [name, value] of Object.entries({
    'physical-content': f.raw,
    'physical-fronts': compilePhysicalFronts(f.raw, f.ir, f.catalog),
    'physical-boons': a,
  }))
    await writeFile(join(ready.host.dataDir, name + '.json'), JSON.stringify(value));
  let s;
  try {
    s = await reachPhysical(ready);
  } catch (e) {
    await new Promise((r) => setTimeout(r, 100));
    console.error(ready.host.diagnostics());
    throw e;
  }
  assert.equal(s.physical.active.options[0].id, 'reveal');
  const backup = await readBackup(ready.host),
    p = backup.payload.state.physical;
  assert.equal(p.runs.length, 2);
  assert.equal(p.snapshot.resolution.resources.boonCustody[0].kind, 'hidden');
  assert.equal(p.snapshot.resolution.resources.boonCustody.length, 1);
  assert.equal(p.snapshot.resolution.boonEvents.at(-1).reason, 'end-turn-no-nearby-enemies');
  assert.equal(p.snapshot.parents[0].returnCount, 1);
});

test('a declared boon capability with a missing artifact refuses startup with a useful diagnosis and no state change', async (t) => {
  const f = boonFixture(),
    a = compileBoons(f.raw, f.boonInput);
  const ready = await readyScenario(t, (pack) => {
    pack.name = 'Fixture sintetica con dati mancanti';
    pack.manifest.scope = 'synthetic-physical-p1';
    pack.manifest.boons = { version: a.version, fingerprint: a.fingerprint };
  });
  await writeFile(join(ready.host.dataDir, 'physical-content.json'), JSON.stringify(f.raw));
  await writeFile(
    join(ready.host.dataDir, 'physical-fronts.json'),
    JSON.stringify(compilePhysicalFronts(f.raw, f.ir, f.catalog)),
  );
  const plan = await (await ready.host.request('/api/scenario-plan')).json();
  assert.equal(plan.available, false);
  assert.match(plan.reason, /benefici/);
  const before = await readBackup(ready.host),
    response = await startScenario(ready.host, ready.player);
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'BOON_SOURCE_REQUIRED');
  assert.deepEqual((await readBackup(ready.host)).payload, before.payload);
});

test('the plan rejects stale or missing fronts and becomes available when the matching file arrives', async (t) => {
  const f = boonFixture(),
    a = compileBoons(f.raw, f.boonInput);
  const ready = await readyScenario(t, (pack) => {
    pack.manifest.scope = 'synthetic-physical-p1';
    pack.manifest.boons = { version: a.version, fingerprint: a.fingerprint };
  });
  const put = (file, data) => writeFile(join(ready.host.dataDir, file), JSON.stringify(data));
  const offer = async () => (await ready.host.request('/api/scenario-plan')).json();
  const before = await readBackup(ready.host);
  await put('physical-content.json', f.raw);
  await put('physical-boons.json', a);
  const stale = boonFixture(false);
  await put('physical-fronts.json', compilePhysicalFronts(stale.raw, stale.ir, stale.catalog));
  const invalid = await offer();
  assert.equal(invalid.available, false);
  assert.match(invalid.reason, /physical-fronts/);
  assert.equal((await startScenario(ready.host, ready.player)).status, 409);
  await unlink(join(ready.host.dataDir, 'physical-fronts.json'));
  assert.equal((await offer()).available, false);
  await put('physical-fronts.json', compilePhysicalFronts(f.raw, f.ir, f.catalog));
  assert.equal((await offer()).available, true);
  assert.deepEqual((await readBackup(ready.host)).payload, before.payload);
});
