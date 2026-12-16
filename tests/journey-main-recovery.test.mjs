import test from 'node:test';
import assert from 'node:assert/strict';
import {
  firstMainTurn,
  defeatMainHero,
  mainRound,
  mainCheckpoint,
  restoreMain,
  readBackup,
  readSession,
} from './journey-main-helper.mjs';

test('new A1-win A2-failure chain reaches the legal A3 failure and third camp with packless recovery', async (t) => {
  const r = await firstMainTurn(t, { a2Outcome: 'failure' });
  const origin = await mainCheckpoint(r, 'first-main-turn-A2-failure');
  assert.equal(origin.payload.state.episodes[0].scenario.conclusion.outcome, 'victory');
  assert.equal(origin.payload.state.episodes[1].scenario.conclusion.outcome, 'failure');
  const restored = await restoreMain(t, origin, r.actors);
  const expected = structuredClone(origin.payload),
    actual = (await readBackup(restored.host)).payload;
  for (const key of ['generation', 'revision', 'updatedAt'])
    expected.state[key] = actual.state[key];
  assert.deepEqual(
    actual,
    expected,
    'all three epochs and receipts survive empty-host packless restore',
  );
  await defeatMainHero(restored);
  const child = await mainCheckpoint(restored, 'defeated-main-actor');
  const old = restored.host;
  await old.stop('SIGKILL');
  t.diagnostic('Actual defeated-main host exit: ' + JSON.stringify(old.processStatus()));
  const { startHost } = await import('./host-helper.mjs');
  restored.host = await startHost({ LOTR_DATA_DIR: old.dataDir }, { startupTimeoutMs: 60000 });
  t.after(() => restored.host.stop());
  assert.deepEqual(
    (await readBackup(restored.host)).payload,
    child.payload,
    'main removal and source parent survive SIGKILL',
  );
  await mainRound(restored);
  const end = (await mainCheckpoint(restored, 'main-failure-third-camp')).payload.state;
  assert.equal(end.scenario.conclusion.outcome, 'failure');
  assert.equal(end.scenario.conclusion.stage, 'camp');
  assert.equal(end.scenario.conclusion.timing, 'shadow-start');
  assert.deepEqual(end.scenario.conclusion.completedAdventureIds, [1, 2, 3]);
  assert.equal(end.scenario.conclusion.nextAdventureId, 4);
  assert.equal(end.scenario.conclusion.transitionCount, 1);
  assert.equal(end.scenario.conclusion.campEntryCount, 1);
  assert.equal(
    end.scenario.conclusion.xp.length,
    3,
    'the defeated participant keeps current-role XP',
  );
  assert.ok(end.scenario.conclusion.xp.every((x) => x.amount === 3));
  assert.equal(end.scenario.globals[end.scenario.pack.manifest.journeyMain.bindings.won], false);
  assert.equal(
    end.scenario.play.lore - origin.payload.state.scenario.play.lore,
    1 + end.scenario.conclusion.bonusLore,
  );
  assert.deepEqual(end.episodes, origin.payload.state.episodes);
  const again = await restoreMain(t, await readBackup(restored.host), r.actors);
  assert.equal((await readSession(again.host)).scenario.conclusion.stage, 'camp');
});

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { build } from 'esbuild';
import { mainMission, recoverMainBoundary, mainRuntime } from './journey-main-helper.mjs';
import { runtime as backupRuntime } from './camp-departure-runtime.mjs';
import { hash } from './fixtures/map-freeze.mjs';
import { signBackup } from './skill-test-helper.mjs';

async function commitCrashes(t, r, backup) {
  const worker = '.scratch/adventure3-main-task-1/http/main-commit-worker-' + randomUUID() + '.mjs';
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
    import {Store} from './src/server/store';
    import {performCommand} from './src/server/commands';
    import {CommandSchema} from './src/shared/protocol';
    import {DatabaseSync} from 'node:sqlite';
    import {writeFileSync,writeSync} from 'node:fs';
    const store=new Store(process.argv[2]), original=DatabaseSync.prototype.exec;
    DatabaseSync.prototype.exec=function(sql){
      if(sql!=='COMMIT') return original.call(this,sql);
      if(process.argv[6]==='after')original.call(this,sql);
      const state=JSON.parse(this.prepare('SELECT data FROM session WHERE id=1').get().data);
      const commands=this.prepare('SELECT player_id,request_id,fingerprint,result FROM commands ORDER BY player_id,request_id').all().map(r=>({playerId:r.player_id,requestId:r.request_id,fingerprint:r.fingerprint,receipt:JSON.parse(r.result)}));
      writeFileSync(process.argv[5],JSON.stringify({state,commands}));
      writeSync(1,'MAIN_COMMIT_SEAM\\n');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0);
    };
    performCommand(store,process.argv[3],CommandSchema.parse(JSON.parse(process.argv[4])));
  `,
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node24',
    outfile: worker,
    logLevel: 'silent',
  });
  for (const phase of ['before', 'after']) {
    const copy = await restoreMain(t, backup, r.actors),
      s = await readSession(copy.host),
      q = s.scenario.pending;
    assert.equal(q.kind, 'message');
    const actor = copy.actors.find((a) => a.body.player.id === q.actorPlayerId) ?? copy.player;
    const intent = {
      type: 'SCENARIO_INPUT',
      requestId: randomUUID(),
      generation: s.generation,
      expectedRevision: s.revision,
      scenarioId: s.scenario.id,
      packFingerprint: s.scenario.packFingerprint,
      projectionFingerprint: s.scenario.projectionFingerprint,
      pendingId: q.id,
      sourceFingerprint: q.fingerprint,
      heroId: q.heroId,
      input: { kind: 'ack' },
    };
    const before = (await readBackup(copy.host)).payload,
      dataDir = copy.host.dataDir;
    await copy.host.stop();
    const marker = worker + '.' + phase + '.private.json';
    const argv = [worker, dataDir, actor.body.player.id, JSON.stringify(intent), marker, phase];
    await writeFile(
      marker + '.request.json',
      JSON.stringify({
        argv: [process.execPath, ...argv],
        cwd: process.cwd(),
        environment: process.env,
        stdin: '',
      }),
    );
    const child = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    t.after(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    });
    let output = '',
      stdout = '',
      stderr = '';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Main COMMIT seam timeout: ' + output)), 60000);
      child.stderr.on('data', (b) => {
        output += String(b);
        stderr += String(b);
      });
      child.stdout.on('data', (b) => {
        output += String(b);
        stdout += String(b);
        if (output.includes('MAIN_COMMIT_SEAM')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.once('exit', (code, signal) => {
        clearTimeout(timer);
        reject(Error('Main COMMIT worker exited ' + code + '/' + signal + ': ' + output));
      });
    });
    const observed = JSON.parse(await readFile(marker, 'utf8')),
      exited = once(child, 'exit');
    child.kill('SIGKILL');
    const actualExit = await exited;
    await writeFile(marker + '.stdout', stdout);
    await writeFile(marker + '.stderr', stderr);
    await writeFile(
      marker + '.result.json',
      JSON.stringify({ exitCode: actualExit[0], signalCode: actualExit[1] }),
    );
    assert.deepEqual(actualExit, [null, 'SIGKILL']);
    t.diagnostic('Main COMMIT ' + phase + ' actual exit: ' + JSON.stringify(actualExit));
    const { startHost } = await import('./host-helper.mjs');
    const host = await startHost({ LOTR_DATA_DIR: dataDir }, { startupTimeoutMs: 60000 });
    t.after(() => host.stop());
    assert.deepEqual(
      (await readBackup(host)).payload,
      phase === 'before' ? before : observed,
      'complete COMMIT ' + phase,
    );
    const replies = await Promise.all(
      [intent, intent, { ...intent, requestId: randomUUID() }].map((body) =>
        host.request('/api/commands', body, actor.cookie),
      ),
    );
    assert.deepEqual(replies.map((x) => x.status).sort(), [200, 200, 409]);
    const receipts = await Promise.all(
      replies.filter((x) => x.status === 200).map((x) => x.json()),
    );
    assert.deepEqual(receipts[0], receipts[1]);
    const after = (await readBackup(host)).payload;
    assert.equal(after.commands.length, before.commands.length + 1);
    assert.deepEqual(
      after.commands.filter((c) => c.requestId !== intent.requestId),
      before.commands,
    );
    assert.deepEqual(after.state.episodes, before.state.episodes);
    if (phase === 'after') assert.deepEqual(after, observed);
    await host.stop();
  }
}

async function scoutPrivacy(r, s) {
  const q = s.physical.active,
    actor = r.actors.find((a) => a.body.player.id === q.actorPlayerId),
    other = r.actors.find((a) => a !== actor);
  const response = await r.host.request('/api/session', undefined, actor.cookie);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('vary'), 'Cookie');
  const own = await response.json();
  const wrong = await (await r.host.request('/api/session', undefined, other.cookie)).json();
  assert.deepEqual((await readSession(r.host)).physical.active.options, []);
  const again = await (await r.host.request('/api/session', undefined, actor.cookie)).json();
  assert.deepEqual(again.physical.active.options, own.physical.active.options);
  assert.ok(own.physical.active.options.length);
  for (const view of [s, wrong]) {
    assert.deepEqual(view.physical.active.options, [], 'only the Scout owner sees card choices');
    const privateChannels = JSON.stringify({
      active: view.physical.active,
      pending: view.scenario.pending,
      scoutHistory: view.physical.parents
        .flatMap((p) => p.results)
        .filter(
          (r) =>
            ['scout', 'startup-scout', 'rally-scout'].includes(r.kind) && r.heroId === q.heroId,
        ),
      completed: view.scenario.completedSetup.filter(
        (c) => c.kind === 'scout' && c.heroId === q.heroId,
      ),
    });
    for (const o of own.physical.active.options)
      assert.ok(
        !privateChannels.includes(o.id),
        'private Scout choices and placement history are absent from the other view',
      );
    assert.ok(
      view.scenario.completedSetup.every((c) => c.kind !== 'scout' || c.heroId !== q.heroId),
    );
  }
  assert.doesNotThrow(() => mainRuntime.SessionSchema.parse(own));
  assert.doesNotThrow(() => mainRuntime.SessionSchema.parse(wrong));
}

test('main children, Shadow, reveal, terminal and camp recover complete payloads and reject re-signed warm-cache tampering', async (t) => {
  const opening = new Set();
  const r = await firstMainTurn(t, {
    async onStartup(r, s) {
      if (s.physical?.active?.mode !== 'scout' || s.journey) return;
      assert.equal(s.mapGeneration, null);
      assert.equal(s.scenario.pack.manifest.journeyMain, undefined);
      assert.deepEqual(s.scenario.tiles, []);
      assert.deepEqual(s.explorationFingerprints, {});
      assert.deepEqual(s.encounterFingerprints, {});
      assert.deepEqual(s.scenario.spaceBindings, []);
      await scoutPrivacy(r, s);
      opening.add(s.physical.active.actorPlayerId);
    },
  });
  assert.equal(opening.size, 3, 'each opening Scout is private even before placement');
  const seen = new Set();
  let commit = false;
  r.mainBoundary = async (s) => {
    assert.doesNotThrow(
      () => mainRuntime.SessionSchema.parse(s),
      'pending main, EndGame and camp projections satisfy the public protocol',
    );
    const q = s.scenario.pending,
      p = s.physical?.active;
    const labels = [];
    if (p?.mode === 'scout' && !seen.has('scout-owner')) {
      await scoutPrivacy(r, s);
      labels.push('scout-owner');
    }
    if (p?.mode === 'allocate' && p.remaining.damage + p.remaining.fear > 0)
      labels.push('main-consequence');
    if (p && q?.kind === 'physical' && ['agility', 'wisdom'].includes(s.physical?.sourceTest?.stat))
      labels.push('main-test');
    if (s.scenario.mainMission.exploring && q) labels.push('reveal-spawn');
    if (s.round.phase === 'shadow' && s.scenario.mainMission.stage === 'enemies' && p)
      labels.push('actual-shadow');
    if (s.scenario.mainMission.stage === 'thresholds' && q) labels.push('main-threshold');
    if (s.scenario.conclusion && s.scenario.conclusion.stage !== 'camp')
      labels.push('main-terminal');
    if (
      q?.kind === 'message' &&
      s.round.phase === 'action' &&
      !s.scenario.mainMission.exploring &&
      !s.scenario.conclusion
    ) {
      const backup = await readBackup(r.host),
        raw = backup.payload.state.scenario;
      const attempt = raw.play.attempts.find((a) => a.id === raw.play.active);
      const instance = raw.instances.find((i) => i.id === attempt?.instanceId);
      if (
        instance &&
        raw.pack.manifest.journeyMain.owners.some((o) => o.definition === instance.definition)
      ) {
        if (!commit) {
          commit = true;
          await commitCrashes(t, r, backup);
        }
        labels.push('main-interaction');
      }
    }
    for (const label of labels)
      if (!seen.has(label)) {
        seen.add(label);
        await recoverMainBoundary(t, r, label);
      }
  };
  await mainMission(r);
  await recoverMainBoundary(t, r, 'main-camp');
  for (const label of [
    'main-interaction',
    'main-consequence',
    'main-test',
    'reveal-spawn',
    'actual-shadow',
    'main-threshold',
    'main-terminal',
    'scout-owner',
  ])
    assert.ok(seen.has(label), label + ' was exercised');
  assert.ok(commit);
  const stable = await readBackup(r.host);
  assert.ok(Buffer.byteLength(JSON.stringify(stable)) < 16 * 1024 * 1024);
  assert.doesNotThrow(() => backupRuntime.BackupSchema.parse(stable), 'warm complete valid proof');
  for (const [label, edit] of [
    ['main output', (b) => b.payload.state.scenario.journeyMain.tokens[0].count++],
    [
      'principal program',
      (b) => b.payload.state.scenario.pack.definitions[0].states[1].actions[0].threshold++,
    ],
    [
      'initial source',
      (b) => (b.payload.state.episodes[0].physical.cycle.seed.scenario.globals.inventedWon = true),
    ],
    [
      'main authority',
      (b) =>
        (b.payload.state.scenario.pack.manifest.journeyMain.bindings.remaining = 'anotherBinding'),
    ],
    ['archive output', (b) => b.payload.state.episodes[1].preparation.heroes[0].inspiration++],
    [
      'coherent archive summaries',
      (b) => {
        const st = b.payload.state;
        st.episodes[1].preparation.heroes[0].inspiration++;
        const h = hash(st.episodes[1]);
        for (const row of [
          st.physical.cycle.seed.departure,
          st.physical.cycle.seed.departure.receipt,
        ]) {
          row.archiveFingerprint = h;
          row.chainFingerprint = hash(st.episodes);
        }
      },
    ],
    [
      'generation',
      (b) => (b.payload.state.physical.cycle.records.at(-1).generation = randomUUID()),
    ],
    [
      'receipt removed',
      (b) => {
        const id = b.payload.state.physical.cycle.records.at(-1).requestId;
        b.payload.commands = b.payload.commands.filter((c) => c.requestId !== id);
      },
    ],
    [
      'receipt result',
      (b) => {
        const id = b.payload.state.physical.cycle.records.at(-1).requestId;
        b.payload.commands.find((c) => c.requestId === id).receipt.appliedRevision++;
      },
    ],
  ]) {
    const bad = structuredClone(stable);
    edit(bad);
    signBackup(bad);
    const before = (await readBackup(r.host)).payload,
      s = await readSession(r.host);
    const body = {
      backup: bad,
      generation: s.generation,
      expectedRevision: s.revision,
      confirmed: true,
    };
    await writeFile(
      '.scratch/adventure3-main-task-1/http/tamper-' + randomUUID() + '.private.json',
      JSON.stringify({ label, cookie: r.player.cookie, body }),
      { flag: 'wx' },
    );
    assert.equal(backupRuntime.BackupSchema.safeParse(bad).success, false, label);
    const response = await r.host.request('/api/restores', body, r.player.cookie);
    assert.equal(response.status, 422, label + ' restore');
    assert.deepEqual((await readBackup(r.host)).payload, before, label + ' unchanged');
  }
});
