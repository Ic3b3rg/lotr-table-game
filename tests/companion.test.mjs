import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { companionHost } from './companion-host.mjs';

test('il PC e tre posti giocano, riprendono e registrano un esito mantenendo lo storico', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'table-companion-test-'));
  let host;
  t.after(async () => {
    await host?.stop();
    await rm(directory, { recursive: true, force: true });
  });
  host = await companionHost(directory);
  const session = async (cookie) => (await host.request('/api/table', undefined, cookie)).json();
  const post = (path, body, cookie) => host.request('/api/' + path, body, cookie);
  const initial = await session();
  assert.equal(initial.isHost, true);
  assert.equal(initial.table.status, 'setup');
  assert.deepEqual(initial.table.players, []);
  const tableId = initial.table.id;
  const command = async (value, cookie) =>
    post('update', { tableId, revision: (await session(cookie)).table.revision, ...value }, cookie);
  assert.equal((await command({ type: 'start', playerCount: 3 })).status, 409);

  const players = [];
  for (const name of ['Anna', 'Bea', 'Carlo']) {
    const code = randomBytes(12).toString('hex').toUpperCase();
    const res = await post('join', { tableId, name, code });
    assert.equal(res.status, 201);
    const { player } = await res.json();
    players.push({ id: player.id, cookie: res.headers.get('set-cookie').split(';')[0], code });
  }
  const retried = await post('join', { tableId, name: 'Anna', code: players[0].code });
  assert.equal((await retried.json()).player.id, players[0].id);
  const extraCode = randomBytes(12).toString('hex');
  const extra = await post('join', { tableId, name: 'Posto di prova', code: extraCode });
  const { player: extraPlayer } = await extra.json();
  assert.equal((await command({ type: 'start', playerCount: 3 })).status, 409);
  assert.equal((await command({ type: 'remove-seat', playerId: extraPlayer.id })).status, 200);
  assert.equal((await post('recover', { tableId, code: extraCode })).status, 401);
  const previousRevision = (await session()).table.revision;
  assert.equal((await command({ type: 'start', playerCount: 3 })).status, 200);
  assert.equal((await command({ type: 'next-round', revision: previousRevision })).status, 409);
  assert.equal((await session()).table.round, 1);
  assert.equal((await post('join', { tableId, name: 'Dora', code: players[0].code })).status, 409);
  assert.equal((await command({ type: 'counter', counter: 'inspiration', delta: 1 })).status, 401);

  const [anna, bea, carlo] = players;
  assert.equal(
    (await command({ type: 'counter', counter: 'inspiration', delta: 1 }, anna.cookie)).status,
    200,
  );
  for (const player of players) {
    assert.equal((await command({ type: 'turn', playerId: player.id })).status, 200);
    assert.equal((await session(player.cookie)).table.activePlayerId, player.id);
  }
  assert.equal((await command({ type: 'next-round' })).status, 200);
  assert.equal(
    (await command({ type: 'status', threat: 2, note: 'Seguite il sentiero.' })).status,
    200,
  );
  const before = (await session()).table;
  assert.equal(before.players[0].inspiration, 1);
  assert.equal(before.players[1].inspiration, 0);
  assert.equal(before.round, 2);
  assert.equal(before.activePlayerId, null);
  assert.doesNotMatch(JSON.stringify(before), /codeHash|recoveryCode/);

  await host.stop();
  host = await companionHost(directory);
  assert.deepEqual((await session(anna.cookie)).table, before);
  assert.equal((await session(anna.cookie)).viewerId, anna.id);
  const recovered = await post('recover', { tableId, code: bea.code });
  assert.equal((await recovered.json()).player.id, bea.id);
  assert.equal((await session(recovered.headers.get('set-cookie').split(';')[0])).viewerId, bea.id);
  assert.equal((await command({ type: 'new-table' })).status, 409);
  assert.equal((await command({ type: 'finish', outcome: 'won' })).status, 200);
  for (const { cookie } of [anna, bea, carlo]) {
    const state = await session(cookie);
    assert.equal(state.table.status, 'finished');
    assert.equal(state.table.outcome, 'won');
  }
  assert.equal(
    (await command({ type: 'counter', counter: 'inspiration', delta: 1 }, anna.cookie)).status,
    409,
  );
  assert.equal((await command({ type: 'new-table' })).status, 200);
  const next = await session(anna.cookie);
  assert.notEqual(next.table.id, tableId);
  assert.equal(next.viewerId, null);
  assert.equal(next.history[0].outcome, 'won');
  assert.equal((await command({ type: 'start', playerCount: 3 })).status, 409);
});

test('un telefono sulla LAN può aggiornare la propria scheda senza ricevere i comandi PC', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'table-companion-lan-'));
  let host;
  t.after(async () => {
    await host?.stop();
    await rm(directory, { recursive: true, force: true });
  });
  host = await companionHost(directory, '0.0.0.0');
  const shared = await (await host.request('/api/table')).json();
  const invite = shared.invites[0];
  if (!invite) {
    // Loopback-only test machines cannot exercise LAN sockets.
    assert.equal((await host.request('/api/qr?address=127.0.0.1')).status, 404);
    return;
  }
  const qrPath = '/api/qr?address=' + encodeURIComponent(invite.address);
  assert.equal((await host.request(qrPath + '&session=' + randomUUID())).status, 404);
  const qr = await host.request(qrPath + '&session=' + shared.table.id);
  assert.equal(qr.headers.get('content-type'), 'image/svg+xml');
  assert.match(await qr.text(), /<svg/);
  const lan = new URL(invite.joinUrl).origin;
  const remote = (path, body, cookie) =>
    fetch(lan + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        connection: 'close',
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(cookie ? { cookie } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const reader = await (await remote('/api/table')).json();
  assert.equal(reader.isHost, false);
  assert.deepEqual(reader.invites, []);
  const tableId = shared.table.id;
  const entry = await remote('/api/join', {
    tableId,
    name: 'Giada',
    code: randomBytes(12).toString('hex'),
  });
  assert.equal(entry.status, 201);
  const cookie = entry.headers.get('set-cookie').split(';')[0];
  const before = (await (await remote('/api/table', undefined, cookie)).json()).table;
  const start = { type: 'start', tableId, revision: before.revision, playerCount: 1 };
  assert.equal((await remote('/api/update', start, cookie)).status, 403);
  assert.equal((await host.request('/api/update', start)).status, 200);
  const refreshed = (await (await remote('/api/table', undefined, cookie)).json()).table;
  const change = {
    tableId,
    revision: refreshed.revision,
    type: 'counter',
    counter: 'fear',
    delta: 1,
  };
  assert.equal((await remote('/api/update', change, cookie)).status, 200);
  assert.equal((await remote('/api/update', change, cookie)).status, 409);
  const changed = await (await host.request('/api/table')).json();
  assert.equal(changed.table.players[0].fear, 1);
});
