import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startHost } from './host-helper.mjs';

test('the standard PC and phone entry points open the digital game and its guide', async (t) => {
  const scripts = JSON.parse(await readFile('package.json', 'utf8')).scripts;
  assert.equal(scripts['start:table'], 'npm run build && node scripts/start-table.mjs');
  for (const name of ['Avvia tavolo.cmd', 'Avvia tavolo.command']) {
    const script = await readFile(name, 'utf8');
    assert.match(script, /node scripts[\\/]start-table\.mjs/);
    assert.doesNotMatch(script, /companion/);
  }
  const host = await startHost();
  t.after(() => host.dispose());
  for (const path of ['/', '/join']) {
    const response = await host.request(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /id="open-guide"/);
    assert.match(html, /id="company-preparation"/);
    assert.equal(html.match(/<h1\b/g)?.length, 1);
    assert.match(html, /id="qr"/);
    assert.match(html, /id="player-name"/);
    assert.doesNotMatch(html, /id="demo-|id="group-agreed"|Prova il collegamento/);
    assert.doesNotMatch(html, /aprite l.app ufficiale|preparate la scatola|registra l.esito/i);
  }
  const js = await (await host.request('/app.js')).text();
  assert.match(js, /Il PC gestisce la mappa, i mazzi e i salvataggi/);
  assert.doesNotMatch(js, /La prova sintetica P0|La mappa A1 e il suo avvio/);
});
