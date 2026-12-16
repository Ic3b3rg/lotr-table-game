import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { mainAuthority } from './journey-main-helper.mjs';
import { runtime } from './adventure3-startup-runtime.mjs';
const compiled = buildSync({
  stdin: {
    contents: "export { boundPhysicalInput } from './src/physical-content/validation'",
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { boundPhysicalInput } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64')
);

test('a combined battle and journey recipe reaches source validation past the individual catalog limit', async () => {
  const full = await mainAuthority();
  // Inflate the geometry but leave its digest stale. The size guard must
  // admit this shape and let the existing content check reject it.
  const generator = full.continuation.generator;
  const tile = generator.template.geometry.tiles[0];
  const tiles = generator.template.geometry.tiles;
  const nodes = (v) =>
    v && typeof v === 'object' ? Object.values(v).reduce((n, c) => n + nodes(c), 1) : 1;
  const count = nodes(full);
  const copies = Math.ceil((135000 - count) / nodes(tile));
  for (let n = 0; n < copies; n++) tiles.push(structuredClone(tile));
  assert.throws(() => boundPhysicalInput(full), /Limite nodi/);
  assert.throws(() => runtime.validateCampDepartureSource(full), /Ricetta viaggio diversa/);
  const old = structuredClone(full);
  delete old.continuation;
  old.unexpected = generator;
  assert.throws(() => runtime.validateCampDepartureSource(old), /Limite nodi/);
  generator.extra = Array.from({ length: 150 }, () => Array(2000).fill(0));
  assert.throws(() => runtime.validateCampDepartureSource(full), /Limite nodi/);
});

test('the extended recipe limit cannot execute a version or continuation accessor', () => {
  let calls = 0;
  for (const key of ['version', 'continuation']) {
    const raw = { version: 'source-camp-departure-v1', continuation: {} };
    Object.defineProperty(raw, key, {
      enumerable: true,
      get() {
        calls++;
        return {};
      },
    });
    assert.throws(() => runtime.validateCampDepartureSource(raw), /Accessor non JSON/);
  }
  assert.equal(calls, 0);
});
