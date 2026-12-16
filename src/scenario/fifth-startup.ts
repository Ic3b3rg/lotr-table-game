import { compileCombatClosure } from '../combat/closure-compiler';
import { compileSourceDeployment } from '../combat/deployment-compiler';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import { plus, turn } from '../map-assembly/physical';
import type { State } from '../server/state';
import type { FifthDeparture } from '../shared/camp-departure';
import type { Projection } from '../shared/generated-map';
import { ScenarioPackSchema, type ScenarioAction } from '../shared/scenario';
import { fifthOpening } from './fifth-opening';
import { compileSourceText as text } from './text';
import { step } from './scenario-step';

export function bindFifthJourney(
  state: State,
  cap: FifthDeparture,
  map: Projection,
  entropy: string,
) {
  const { fifth, target } = cap;
  const { story, firstEvent, evidenceHash } = fifth;
  const previous = state.episodes?.[2]?.scenario?.pack;
  const common = previous?.manifest;
  invariant(
    previous?.identity.adventureId === 3 &&
      common?.journeyStartup &&
      common.rounds &&
      common.followup &&
      common.startupPreparation &&
      common.startupPreparation.frontsFingerprint === cap.frontsFingerprint &&
      map.context.catalogFingerprint === cap.catalogHash &&
      map.context.adventureSource === target.model,
    'Catalogo o regole del viaggio precedente assenti.',
  );
  const deployment = compileSourceDeployment(fifth.deployment);
  const projectionFingerprint = map.fingerprint;
  const combat = compileCombatClosure({ ...fifth.combat, projectionFingerprint });
  const opening = fifthOpening(map, deployment, combat, entropy, 0);
  const camp = map.sections[1]!.tiles.find((t) => t.source === opening.captain.tileSource)!;
  const patrol = { kind: 'hash' as const, value: camp.hashId };
  const start = { kind: 'start' as const };
  const message = (
    line: string,
    mode: Extract<ScenarioAction, { op: 'message' }>['mode'] = 'ordinary',
  ) => ({ op: 'message' as const, mode, text: text(line), ignoreLog: false });
  const principal = {
    source: target.principal,
    initial: 0,
    handlers: { SCENARIO_BEGIN: 4 },
    variables: [],
    states: [
      step(0, []),
      step(4, [{ op: 'threat', source: firstEvent.source, threshold: 25 }], 2),
      step(2, [message(story.intro)], 11),
      step(
        11,
        [
          { op: 'revealTile', tile: patrol },
          message(story.enemies.replace('{0}', camp.code), 'tile'),
        ],
        13,
      ),
      step(13, [message(story.captain)], 12),
      step(12, [message(story.reinforcements)], 3),
      step(
        3,
        [
          { op: 'revealTile', tile: start },
          message(story.start.replace('{0}', map.sections[0]!.tiles[0]!.code), 'tile'),
        ],
        6,
      ),
      step(
        6,
        [
          { ...message(story.heroes, 'scout'), scoutCount: 3, ignoreLog: true },
          { op: 'highlight', tile: start, spaceIndex: 0, randomSpace: 'unity-range-port-v1' },
        ],
        5,
      ),
      step(
        5,
        [
          { op: 'objective', id: 0, text: text(story.objective) },
          message(story.objective, 'objective'),
        ],
        1,
      ),
      step(1, [{ op: 'release' }]),
    ],
  };
  const globals = previous.globals.filter((v) =>
    [
      ...Object.values(common.rounds!.bindings),
      common.followup!.playerCountBinding,
      common.followup!.enemyPointsBinding,
    ].includes(v.name),
  );
  const tiles = map.sections.flatMap((s) => s.tiles);
  const explorationNodes = tiles.map((t) => {
    const n = common.journeyStartup!.explorationNodes.find((row) => row.tileSource === t.source);
    invariant(n, 'Tessera priva di segnalino esplorazione.');
    return { ...n, position: plus(turn(n.position, t.compositeRotation), t.worldPosition) };
  });
  const sites = fifth.sites.map((s) => {
    const a = map.assignments.find((a) => a.encounterId === s.encounterId);
    invariant(a && a.prefab.source === s.source, 'Segnalino di missione diverso dalla fonte.');
    return {
      ...s,
      modelSource: a.modelSource,
      nodeType: 'search' as const,
      inspection: text(story.search),
      capabilities: ['fifth-journey'],
    };
  });
  invariant(
    new Set(sites.map((s) => s.encounterId)).size === 7,
    'Segnalino di missione duplicato.',
  );
  const prefabs = map.assignments.map((a) => {
    const row = [...sites, ...common.prefabs].find(
      (s) =>
        s.modelSource === a.modelSource &&
        s.source === a.prefab.source &&
        s.encounterId === a.encounterId,
    );
    invariant(row, 'Incontro fuori dal catalogo della compagnia.');
    return row;
  });
  const selected = new Set(prefabs.map((p) => p.fsmSource));
  const { source, definition, ...event } = firstEvent;
  const captain = sites.find((s) => s.encounterId === 100800)!;
  const logic = opening.captain.logic!;
  const defeated = {
    source: logic,
    initial: 0,
    handlers: { DEFEATED: 3 },
    variables: [],
    states: [
      step(0, []),
      step(3, [message(story.capture), { op: 'objective', id: 1, text: text(story.capture) }], 4),
      step(4, [{ op: 'broadcast', event: 'A8_DEATH' }, { op: 'stop' }]),
    ],
  };
  const q = story.prisoner;
  const captive = {
    source: captain.fsmSource,
    initial: 20,
    handlers: { A8_DEATH: 3 },
    variables: [],
    states: [
      step(20, []),
      step(3, [{ op: 'revealNode' }, message(story.search)], 0),
      step(0, [], { 'NODE CLICKED': 5 }),
      step(
        5,
        [
          {
            op: 'choice',
            text: text(q.prompt),
            options: [{ event: 'ask', label: text(q.ask), cost: 'interact' }],
            cancel: null,
          },
        ],
        { ask: 7 },
      ),
      step(
        7,
        [
          {
            op: 'sourceTest',
            stat: 'agility',
            target: 2,
            text: text(q.test),
            passEvent: 'pass',
            failEvent: 'fail',
          },
        ],
        { pass: 8, fail: 9 },
      ),
      step(8, [{ ...message(q.success), inspiration: 1 }], 10),
      step(9, [message(q.failure)], 10),
      step(10, [message(q.discovery)], 11),
      step(
        11,
        [{ op: 'section', sectionId: 2, text: text(story.start.replace('{0}', '{tile}')) }],
        12,
      ),
      step(
        12,
        [{ op: 'objective', id: 2, text: text(q.objective) }, message(q.objective, 'objective')],
        21,
      ),
      step(21, []),
    ],
  };
  const idle = (source: string) => ({
    source,
    initial: 0,
    handlers: {},
    variables: [],
    states: [step(0, [])],
  });
  const reserved = fifth.deployment.assets.find((a) => a.source === target.model)!.data
    .StartingEnemyReserveList as { Enemy: { m_PathID: number } }[];
  const pack = ScenarioPackSchema.parse({
    formatVersion: 1,
    algorithm: 'source-startup-ir-v1',
    identity: { adventureId: 5, adventureSource: target.model, language: 'Italian' },
    name: target.name,
    sources: map.provenance.files,
    globals,
    principal: principal.source,
    timers: [],
    definitions: [
      principal,
      idle(definition),
      defeated,
      captive,
      ...sites.filter((s) => s !== captain).map((s) => idle(s.fsmSource)),
      ...previous.definitions.filter((d) => selected.has(d.source)),
    ],
    manifest: {
      scope: 'original-encounter-v1',
      evidenceHash,
      prefabs,
      playablePrefabs: [captain.source],
      startupPreparation: common.startupPreparation,
      journeyStartup: {
        version: 'source-journey-startup-A5-v1',
        generatorHash: digest(fifth.generator),
        heroIds: cap.heroIds,
        explorationNodes,
        startSpacePolicy: 'unity-range-port-v1',
        provocationPolicy: 'source-provocation-A5-v1',
        roundStartEvent: common.rounds.events.start,
        resetBindings: globals.map((v) => v.name),
        reserved: [
          { source: target.model.split(':')[0] + ':' + reserved[0]!.Enemy.m_PathID, count: 1 },
        ],
        reservedEliteBanners: 0,
      },
      rounds: {
        ...common.rounds,
        evidenceHash,
        projectionFingerprint,
        threat: { ...common.rounds.threat, limit: 90 },
        darkness: {
          ...common.rounds.darkness,
          spaces: map.spaces.map((s) => ({
            id: s.id,
            source: s.source,
            hasDarkness: s.hasDarkness,
            evidenceHash: digest({ space: s.source, hasDarkness: s.hasDarkness }),
          })),
        },
      },
      followup: {
        ...common.followup,
        projectionFingerprint,
        evidenceHash,
        deployment,
        explorationNodes,
        thresholds: [{ source, definition }],
        instances: [
          { ...event, definition, kind: 'threat', hasNode: false },
          {
            gameObject: logic,
            definition: logic,
            kind: 'logic',
            hasNode: false,
            initializationHash: fifth.combat.scriptedGroups![0]!.objectHash,
            lifecycleHash: digest(defeated),
          },
        ],
      },
      combat,
    },
  });
  return { pack, fingerprint: digest(pack), opening };
}
