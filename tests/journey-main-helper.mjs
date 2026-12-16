import { departureFixture } from './fixtures/camp-departure.mjs';
import { attachBattleCombat } from './fixtures/battle-combat.mjs';
import { attachBattleRounds } from './fixtures/battle-rounds.mjs';
import { attachAdventure3 } from './fixtures/adventure3-startup.mjs';
import { attachJourneyMain } from './fixtures/journey-main.mjs';
import { certificates } from './fixtures/exploration.mjs';
import { buildSync } from 'esbuild';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startHost } from './host-helper.mjs';
import { recoverSeat } from './last-stand-helper.mjs';
import {
  readyAdventure3,
  reachSecondCamp,
  confirmSecondCamp,
  readSession,
  readBackup,
  scenarioInput,
  ok,
  cycleCommand,
  command,
  drainPhase,
  route,
} from './adventure3-startup-helper.mjs';
import { completeRally } from './battle-rounds-helper.mjs';
import { attackIntent, drainBattle } from './battle-combat-helper.mjs';
import { randomUUID } from 'node:crypto';

const code = buildSync({
  stdin: {
    contents: `export * from './src/server/journey-main-migration';
export {journeyMain,mainInformation} from './src/scenario/journey-main'; export {StateSchema,parseState} from './src/server/state';
export {journeyMainView} from './src/scenario/journey-main-view';
export {SessionSchema} from './src/shared/protocol';
export {archivedState} from './src/server/episode-state';
export {combatStockDemand,mainCombatStockProblems} from './src/combat/preflight';
export {preflightSourceShadow} from './src/scenario/round-source';
export {combatArtifact} from './src/combat/controller';
export {parseScenarioPack} from './src/scenario/pack';`,
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  target: 'node24',
}).outputFiles[0].contents;
export const mainRuntime = await import(
  `data:text/javascript;base64,${Buffer.from(Buffer.from(code).toString() + '\n//# sourceURL=journey-main-runtime-test.mjs').toString('base64')}`
);

export async function mainAuthority() {
  const f = await departureFixture();
  attachBattleCombat(
    f.input.pack,
    { preparation: { heroes: f.catalog.heroes.slice(0, 3).map((h) => ({ heroId: h.id })) } },
    f.catalog,
    (dep, src, pack, frozen, catalog) => {
      Object.assign(dep.combat.terminal.failure.next, { id: 3, source: 'example.assets:990' });
      for (const s of dep.combat.terminal.definition.states)
        for (const a of s.actions)
          if (a.op === 'nextAdventure') Object.assign(a, { id: 3, source: 'example.assets:990' });
      dep.combat.terminal.certificate = certificates({
        definitions: [dep.combat.terminal.definition],
      })[0];
      attachAdventure3(dep, src, pack, frozen, catalog);
      attachJourneyMain(dep);
      attachBattleRounds(dep, src, pack, frozen, catalog);
    },
  );
  return f.cap;
}

/** Full lawful A1/A2 prefix; the new authority is present before either departure. */
export async function firstMainTurn(t, options = {}) {
  const a2Outcome = options.a2Outcome ?? 'victory';
  const r = await readyAdventure3(t, {
    ...options,
    catalogEdit: (catalog) => {
      if (a2Outcome === 'failure') {
        catalog.heroes[2].stats.damage = 1;
        catalog.heroes[2].stats.might = 0;
      }
      options.catalogEdit?.(catalog);
    },
    edit: (dep, ...args) => {
      attachJourneyMain(dep);
      options.edit?.(dep, ...args);
    },
  });
  r.a2Outcome = a2Outcome;
  r.exerciseDefeat = a2Outcome === 'failure';
  await reachSecondCamp(r);
  const s = await confirmSecondCamp(r);
  await ok(
    scenarioInput(r.host, r.player, {
      kind: 'camp-depart',
      offerFingerprint: s.campDeparture.fingerprint,
      agreed: true,
    }),
  );
  await drainPhase(r, { onBoundary: (s) => options.onStartup?.(r, s) });
  assert.equal((await readSession(r.host)).scenario.journeyStartup.stage, 'action');
  await mainCheckpoint(r, 'first-main-turn');
  return r;
}

export async function mainCheckpoint(r, name) {
  const backup = await readBackup(r.host);
  const folder = '.scratch/adventure3-main-task-1/http';
  await mkdir(folder, { recursive: true });
  const stem = `${folder}/${name}-${backup.payload.state.id}-${backup.payload.state.revision}-${randomUUID()}`;
  await writeFile(stem + '.json', JSON.stringify(backup), { flag: 'wx' });
  await writeFile(
    stem + '.actors.private.json',
    JSON.stringify(r.actors.map(({ body, recoveryCode }) => ({ body, recoveryCode }))),
    { flag: 'wx' },
  );
  return backup;
}

export async function restoreMain(t, backup, seats) {
  const directory = await mkdtemp(join(tmpdir(), 'lotr-main-restore-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const host = await startHost({ LOTR_DATA_DIR: directory }, { startupTimeoutMs: 60000 });
  t.after(() => t.diagnostic?.(host.diagnostics()));
  t.after(() => host.stop());
  const s = await readSession(host);
  await ok(
    host.request('/api/restores', {
      backup,
      generation: s.generation,
      expectedRevision: s.revision,
      confirmed: true,
    }),
  );
  const actors = structuredClone(seats);
  for (const actor of actors) await recoverSeat(host, actor);
  return { host, directory, actors, player: actors[0], other: actors[1] };
}

/** Complete payload, including receipt table, through both real crash and packless restore. */
export async function recoverMainBoundary(t, r, label) {
  const before = await mainCheckpoint(r, label),
    old = r.host;
  await old.stop('SIGKILL');
  t.diagnostic('Main boundary SIGKILL ' + label + ': ' + JSON.stringify(old.processStatus()));
  const restarted = await startHost({ LOTR_DATA_DIR: old.dataDir }, { startupTimeoutMs: 60000 });
  t.after(() => restarted.stop());
  assert.deepEqual((await readBackup(restarted)).payload, before.payload, label + ' restart');
  const restored = await restoreMain(t, before, r.actors);
  const actual = (await readBackup(restored.host)).payload,
    expected = structuredClone(before.payload);
  for (const key of ['generation', 'revision', 'updatedAt'])
    expected.state[key] = actual.state[key];
  assert.deepEqual(actual, expected, label + ' packless complete restore');
  await restarted.stop();
  Object.assign(r, restored);
  t.diagnostic('Main boundary bytes ' + label + ': ' + Buffer.byteLength(JSON.stringify(before)));
  return before;
}

export function mainIntent(s, node, choiceEvent) {
  return {
    type: 'INTERACT_SCENARIO',
    scenarioId: s.scenario.id,
    packFingerprint: s.scenario.packFingerprint,
    projectionFingerprint: s.scenario.projectionFingerprint,
    instanceId: node.id,
    sourceFingerprint: s.encounterFingerprints[node.id],
    heroId: s.round.activeHeroId,
    roundId: s.round.id,
    turnId: s.round.turnId,
    ...(choiceEvent ? { choiceEvent } : {}),
  };
}

/** One visible edge, with the real exploration/provocation continuation. */
export async function mainMove(r, actor, destination) {
  let s = await readSession(r.host);
  const heroId = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id).heroId;
  const progress = s.round.heroes.find((h) => h.heroId === heroId);
  if (!s.journey.travel?.remaining) {
    if (progress.actionsUsed === 2) return false;
    await ok(cycleCommand(r, 'START_TRAVEL', { heroId }, actor));
    s = await readSession(r.host);
  }
  const fromSpaceId = s.journey.heroes.find((h) => h.heroId === heroId).spaceId;
  const path = route(s, fromSpaceId, destination);
  assert.ok(path[1], 'A movement goal needs a distinct visible destination');
  const to = path[1];
  if (s.explorationFingerprints[to])
    await ok(
      command(
        r.host,
        actor,
        {
          type: 'EXPLORE_SCENARIO',
          scenarioId: s.scenario.id,
          packFingerprint: s.scenario.packFingerprint,
          projectionFingerprint: s.scenario.projectionFingerprint,
          sourceFingerprint: s.explorationFingerprints[to],
          mapId: s.journey.id,
          heroId,
          roundId: s.round.id,
          turnId: s.round.turnId,
          fromSpaceId,
          destinationSpaceId: to,
        },
        s,
      ),
    );
  else
    await ok(cycleCommand(r, 'MOVE_HERO', { heroId, fromSpaceId, destinationSpaceId: to }, actor));
  await drainPhase(r);
  return true;
}

function stepToEnemy(s, heroId) {
  const from = s.journey.heroes.find((h) => h.heroId === heroId).spaceId;
  const occupied = new Set(
    s.scenario.enemies.groups
      .filter((g) => g.placed && g.figures.some((f) => f.health > 0))
      .map((g) => g.spaceId),
  );
  const targets = new Set(
    s.scenario.spaceBindings.filter((b) => occupied.has(b.sourceId)).map((b) => b.id),
  );
  if (!targets.size || targets.has(from)) return;
  const queue = [{ at: from, first: null }],
    seen = new Set([from]);
  for (const { at, first } of queue) {
    if (targets.has(at)) {
      return first;
    }
    for (const [a, b] of s.journey.definition.connections) {
      const to = a === at ? b : b === at ? a : null;
      if (!to || seen.has(to) || s.explorationFingerprints[to]) continue;
      seen.add(to);
      queue.push({ at: to, first: first ?? to });
    }
  }
}

// Use only visible groups. On the mission route the other two heroes can
// move to support their companion, but never explore on the leader's behalf.
async function useAvailableAttacks(r, actor, heroId, defend = false) {
  for (let step = 0; step < 6; step++) {
    const s = await readSession(r.host);
    if (s.scenario.conclusion) return;
    const offer = s.combat.attacks.find((o) => !o.reason);
    const used = s.round.heroes.find((h) => h.heroId === heroId).actionsUsed;
    if (offer && used < 2) {
      await ok(command(r.host, actor, attackIntent(s, offer), s));
      await drainPhase(r);
      continue;
    }
    if (!defend || used === 2 || (used === 1 && !s.journey.travel?.remaining)) return;
    const next = stepToEnemy(s, heroId);
    if (!next) return;
    if (!(await mainMove(r, actor, next))) return;
  }
}

export async function mainRound(r, before = async () => {}, support = false) {
  for (let owner = 0; owner < r.actors.length; owner++) {
    const actor = r.actors[owner];
    let s = await readSession(r.host);
    if (s.scenario.conclusion) return s;
    const heroId = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id).heroId;
    if (s.round.heroes.find((h) => h.heroId === heroId).turnEnded) continue;
    if (s.round.activeHeroId !== heroId) await ok(cycleCommand(r, 'START_TURN', { heroId }, actor));
    if (support && actor !== r.player) {
      await useAvailableAttacks(r, actor, heroId, true);
      if ((await readSession(r.host)).scenario.conclusion) return readSession(r.host);
    }
    await ok(cycleCommand(r, 'END_TURN', { heroId }, actor));
    await drainPhase(r);
  }
  await before(await readSession(r.host));
  await ok(cycleCommand(r, 'BEGIN_SHADOW'));
  await drainPhase(r);
  let s = await readSession(r.host);
  if (s.scenario.conclusion) return s;
  assert.equal(s.round.shadowStep, 'threat');
  await ok(cycleCommand(r, 'CONFIRM_SHADOW_STEP', { step: 'threat' }));
  await drainPhase(r);
  s = await readSession(r.host);
  if (!s.scenario.conclusion) await completeRally(r);
  return readSession(r.host);
}

/** Decisions follow current visible entries, never a hidden map, deck or future draw. */
export async function mainMission(r, { outcome = 'victory', onBoundary = async () => {} } = {}) {
  let attacked = false,
    explored = false,
    harvested = false,
    assisted = false;
  for (let step = 0; step < 200; step++) {
    const actor = r.player;
    let s = await readSession(r.host);
    if (s.scenario.conclusion) {
      assert.equal(s.scenario.conclusion.outcome, outcome);
      assert.ok(
        attacked && explored && assisted,
        'Both routes exercise combat, exploration and the main interaction',
      );
      if (outcome === 'victory') assert.ok(harvested);
      return s;
    }
    const heroId = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id).heroId;
    if (s.round.heroes.find((h) => h.heroId === heroId).turnEnded) {
      // Exercise a real Shadow first. Companions can defend the party while
      // the leader assists the ranger, before the next tile is explored.
      await mainRound(
        r,
        (at) => onBoundary('before-shadow', at),
        attacked && (explored || s.round.number > 1),
      );
      await onBoundary('after-round', await readSession(r.host));
      continue;
    }
    if (s.round.activeHeroId !== heroId) {
      await ok(cycleCommand(r, 'START_TURN', { heroId }, actor));
      s = await readSession(r.host);
    }
    const position = s.journey.heroes.find((h) => h.heroId === heroId).spaceId;
    const actions = s.round.heroes.find((h) => h.heroId === heroId).actionsUsed;
    if (!attacked && actions < 2) {
      const offer = s.combat.attacks.find((o) => !o.reason);
      if (offer) {
        await onBoundary('before-attack', s);
        await ok(command(r.host, actor, attackIntent(s, offer), s));
        await onBoundary('attack-child', await readSession(r.host));
        await drainPhase(r);
        attacked = true;
        continue;
      }
      // The starting space is drawn. Approach a visible enemy before using a melee attack.
      const next = stepToEnemy(s, heroId);
      if (
        next &&
        (actions === 0 || s.journey.travel?.remaining) &&
        (await mainMove(r, actor, next))
      )
        continue;
    }
    const ranger = s.scenario.instances.find((i) =>
      s.scenario.pack.manifest.prefabs.some(
        (p) => p.source === i.prefab && p.nodeType === 'person',
      ),
    );
    const resource = s.scenario.instances.find(
      (i) =>
        i.visible &&
        s.scenario.pack.manifest.prefabs.some(
          (p) => p.source === i.prefab && p.nodeType === 'search',
        ),
    );
    const entry =
      ranger && s.scenario.mainMission.entries.find((e) => e.instanceId === ranger.id)?.action;
    const needsRanger =
      !assisted ||
      (entry?.op === 'choice' &&
        entry.options.some((o) => o.event === 'CONFIRM' || o.event === 'FINISHED'));
    const seekingFruit = assisted && entry?.op !== 'choice' && !s.scenario.mainMission.found;
    let target = needsRanger ? ranger : seekingFruit ? resource : null;
    if (s.scenario.mainMission.found && entry?.op === 'choice') target = ranger;
    const targetSpace =
      target && s.scenario.spaceBindings.find((b) => b.sourceId === target.spaceId).id;
    if (
      targetSpace &&
      targetSpace === position &&
      actions < 2 &&
      !(outcome === 'failure' && assisted)
    ) {
      const action = s.scenario.mainMission.entries.find((e) => e.instanceId === target.id)?.action;
      const choice = action?.op === 'choice' ? action.options[0]?.event : undefined;
      assert.ok(action && (action.op === 'confirm' || choice));
      const intent = { ...mainIntent(s, target, choice), requestId: randomUUID() };
      await onBoundary('before-interaction', s, { actor, intent });
      const response = await ok(command(r.host, actor, intent, s));
      const receipt = (await response.json()).receipt;
      await onBoundary(
        target === ranger ? 'ranger-child' : 'resource-child',
        await readSession(r.host),
        { actor, intent, at: s, receipt },
      );
      await drainPhase(r);
      const after = await readSession(r.host);
      if (target === ranger) assisted = true;
      else {
        harvested = true;
        assert.equal(after.scenario.mainMission.remaining, 2);
        assert.equal(after.scenario.mainMission.tokens.find((t) => t.heroId === heroId).count, 1);
      }
      continue;
    }
    if (
      (outcome === 'failure' && assisted && explored && attacked) ||
      (actions === 2 && !s.journey.travel?.remaining)
    ) {
      await ok(cycleCommand(r, 'END_TURN', { heroId }, actor));
      await drainPhase(r);
      continue;
    }
    let destination = targetSpace !== position ? targetSpace : null;
    if (!destination) {
      const candidates = s.journey.definition.spaces.filter((p) => s.explorationFingerprints[p.id]);
      const routes = candidates.map((p) => route(s, position, p.id));
      routes.sort((a, b) => a.length - b.length); // stable source order breaks equal path lengths
      destination = routes[0]?.at(-1);
    }
    if (!destination || !(await mainMove(r, actor, destination))) {
      await ok(cycleCommand(r, 'END_TURN', { heroId }, actor));
      await drainPhase(r);
    } else {
      const after = await readSession(r.host);
      explored ||=
        after.scenario.mainMission.unexplored.length < s.scenario.mainMission.unexplored.length ||
        after.scenario.mainMission.exploring;
      // Revealing adjacent sections can add more unexplored tiles. The durable
      // exploration attempt, inspected only as evidence, proves that first entry.
      explored ||= (await readBackup(r.host)).payload.state.scenario.explorations.attempts.some(
        (a) => a.returned,
      );
      await onBoundary('after-move', after);
    }
  }
  assert.fail(
    'The complete finite invented main mission did not reach its requested source outcome',
  );
}

export { readSession, readBackup, scenarioInput, ok, cycleCommand, command, drainPhase };

/** The low-damage-threshold third hero was authored before the A1 origin.
 * Deliberately choose zero negation; a real failed Last Stand owns removal.
 */
export async function defeatMainHero(r) {
  const actor = r.actors[2];
  let s = await readSession(r.host);
  const heroId = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id).heroId;
  if (s.round.activeHeroId && s.round.activeHeroId !== heroId) {
    const previous = r.actors.find(
      (a) =>
        a.body.player.id ===
        s.preparation.heroes.find((h) => h.heroId === s.round.activeHeroId).playerId,
    );
    await ok(cycleCommand(r, 'END_TURN', { heroId: s.round.activeHeroId }, previous));
    await drainPhase(r);
  }
  await ok(cycleCommand(r, 'START_TURN', { heroId }, actor));
  for (let n = 0; n < 4; n++) {
    s = await readSession(r.host);
    if (s.physical.lastStand.heroes.find((h) => h.heroId === heroId).defeated) break;
    if (!s.journey.travel?.remaining) await ok(cycleCommand(r, 'START_TRAVEL', { heroId }, actor));
    s = await readSession(r.host);
    const from = s.journey.heroes.find((h) => h.heroId === heroId).spaceId;
    const groups = s.scenario.enemies.groups.filter((g) => g.placed && !g.exhausted);
    const source = s.scenario.spaceBindings.find((b) => b.id === from).sourceId;
    const destinations = s.journey.definition.connections
      .flatMap(([a, b]) => (a === from ? [b] : b === from ? [a] : []))
      .filter((id) => !s.explorationFingerprints[id]);
    const target = groups.find((g) => g.spaceId === source);
    const to = target
      ? destinations[0]
      : route(
          s,
          from,
          s.scenario.spaceBindings.find((b) => b.sourceId === groups[0].spaceId).id,
        )[1];
    assert.ok(to, 'A source enemy in the initial explored area supplies the lawful provocation');
    await ok(
      cycleCommand(r, 'MOVE_HERO', { heroId, fromSpaceId: from, destinationSpaceId: to }, actor),
    );
    await drainBattle(r);
  }
  const full = (await readBackup(r.host)).payload.state;
  assert.equal(
    full.physical.snapshot.lastStand.heroes.find((h) => h.heroId === heroId).defeated,
    true,
  );
  assert.ok(
    full.physical.snapshot.lastStand.selections.some(
      (s) => s.heroId === heroId && s.outcome === 'fail',
    ),
  );
  return readSession(r.host);
}

/** Wait out the source threat limit while every owner uses ordinary attacks.
 * This is an independent finite threat route, without a terminal/counter shortcut.
 */
export async function mainThreatFailure(r) {
  for (let number = 0; number < 16; number++) {
    for (const actor of r.actors) {
      let s = await readSession(r.host);
      if (s.scenario.conclusion) return s;
      const heroId = s.preparation.heroes.find((h) => h.playerId === actor.body.player.id).heroId;
      if (s.round.heroes.find((h) => h.heroId === heroId).turnEnded) continue;
      if (s.round.activeHeroId !== heroId)
        await ok(cycleCommand(r, 'START_TURN', { heroId }, actor));
      await useAvailableAttacks(r, actor, heroId);
      await ok(cycleCommand(r, 'END_TURN', { heroId }, actor));
      await drainPhase(r);
    }
    await mainRound(r);
    const s = await readSession(r.host);
    if (s.scenario.conclusion) return s;
  }
  assert.fail('Finite ordinary rounds did not reach the source threat limit');
}
