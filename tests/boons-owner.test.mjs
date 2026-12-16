import test from 'node:test';
import assert from 'node:assert/strict';
import * as api from '../dist/physical-resolution-library.mjs';
import { digest } from '../dist/map-freeze-library.mjs';
import { requirePhysicalCatalog } from '../dist/physical-content-library.mjs';
import { boonFixture } from './fixtures/boons.mjs';

function example() {
  const { raw, boonInput } = boonFixture(false);
  boonInput.definitions.reverse();
  const receipt = {
    version: 'owner-boon-counts-v1',
    baseline: api.compileBoons(raw, boonInput).fingerprint,
    counts: { determined: 3, emboldened: 5, hidden: 7 },
  };
  return { raw, boonInput, receipt };
}

test('explicit counts bind to kinds and the exact program, preserving the unresolved source', () => {
  const f = example(),
    before = structuredClone(f);
  const { raw, boons } = api.applyOwnerBoonCounts(f.raw, f.boonInput, f.receipt);
  assert.deepEqual(f, before);
  assert.equal(api.compileBoons(f.raw, f.boonInput).runtimeReady, false);
  assert.deepEqual(boons.stock.quantities, f.receipt.counts);
  assert.equal(boons.runtimeReady, true);
  assert.equal(new Set(boons.stock.copies.map((c) => c.id)).size, 15);
  api.validateBoonArtifact(raw, boons);
  const catalog = requirePhysicalCatalog(raw);
  assert.deepEqual(
    catalog.cards.filter((c) => c.family !== 'boon'),
    f.raw.cards.filter((c) => c.family !== 'boon'),
  );
  const source = catalog.sources.at(-1);
  assert.equal(source.kind, 'derived-evidence');
  assert.equal(source.sha256, digest(f.receipt));
  for (const d of boons.definitions) {
    const card = catalog.cards.find((c) => c.id === d.cardId);
    assert.deepEqual(card.quantity.evidence.at(-1), {
      sourceId: source.id,
      locator: '#/counts/' + d.kind,
    });
    assert.equal(card.copies.length, f.receipt.counts[d.kind]);
  }
  assert.throws(() =>
    api.applyOwnerBoonCounts(raw, boons.input, { ...f.receipt, baseline: boons.fingerprint }),
  );
});

test('missing, fractional, wrongly totalled, stale or ambiguous counts never yield a pack', () => {
  const { raw, boonInput, receipt } = example();
  for (const counts of [
    undefined,
    { determined: 8, hidden: 7 },
    { ...receipt.counts, hidden: 6 },
    { determined: 0, emboldened: 8, hidden: 7 },
    { determined: 2.5, emboldened: 5.5, hidden: 7 },
    { ...receipt.counts, other: 1 },
  ]) {
    assert.throws(() => api.applyOwnerBoonCounts(raw, boonInput, { ...receipt, counts }));
  }
  assert.throws(() =>
    api.applyOwnerBoonCounts(raw, boonInput, { ...receipt, baseline: 'a'.repeat(64) }),
  );
  const other = structuredClone(boonInput);
  other.definitions.reverse();
  assert.throws(() => api.applyOwnerBoonCounts(raw, other, receipt));
  const tampered = structuredClone(raw);
  tampered.cards.find((c) => c.family === 'boon').text.value += '!';
  assert.throws(() => api.applyOwnerBoonCounts(tampered, boonInput, receipt));
});

test('departure verifies the saved counts by kind and the exact physical program', async () => {
  const { runtime } = await import('./camp-departure-runtime.mjs');
  const f = example(),
    source = api.applyOwnerBoonCounts(f.raw, f.boonInput, f.receipt);
  const pack = { manifest: { boons: { fingerprint: source.boons.fingerprint } } };
  const counts = { status: 'verified', values: [3, 5, 7] };
  const verify = (material, stock = counts) => runtime.verifyDepartureStock(pack, material, stock);
  verify(source);
  assert.throws(() => verify(source, { ...counts, values: [7, 5, 3] }), /conteggi/);
  assert.throws(() => verify(null), /non verificate/);
  assert.throws(
    () => verify(source, { status: 'unverified', values: [null, null, null] }),
    /non verificate/,
  );
  const forged = structuredClone(source);
  forged.boons.stock.quantities.determined++;
  assert.throws(() => verify(forged));
  pack.manifest.boons.fingerprint = '0'.repeat(64);
  assert.throws(() => verify(source), /conteggi/);
});

test('the second camp uses verified campaign stock even though the battle has no boon declaration', async () => {
  const { runtime } = await import('./camp-departure-runtime.mjs');
  const f = example();
  const physical = api.applyOwnerBoonCounts(f.raw, f.boonInput, f.receipt);
  const origin = { manifest: { boons: { fingerprint: physical.boons.fingerprint } } };
  const state = {
    physical,
    episodes: [{ scenario: { pack: origin } }],
    scenario: { pack: { manifest: {} } },
  };
  const counts = { status: 'verified', values: [3, 5, 7] };
  runtime.verifyCampStock(state, counts);
  assert.throws(() => runtime.verifyCampStock(state, { ...counts, values: [5, 5, 5] }), /conteggi/);
  const other = { fingerprint: '0'.repeat(64) };
  state.scenario.pack.manifest.boons = other;
  assert.throws(() => runtime.verifyCampStock(state, counts), /riserva corrente/);
  delete state.scenario.pack.manifest.boons;
  origin.manifest.boons = other;
  assert.throws(() => runtime.verifyCampStock(state, counts), /conteggi/);
  state.episodes = [];
  assert.throws(() => runtime.verifyCampStock(state, counts), /Origine/);
});
