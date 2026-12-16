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
  const { story, events, evidenceHash } = fifth;
  const [firstEvent, alarm, scout, ...waves] = events;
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
  // Use the full catalog frozen at the second camp, not the subset drawn
  // on the third journey. An unexplored tile can be new to the company.
  const second = state.episodes![1]!.scenario!.pack.manifest.campDeparture;
  invariant(
    second?.version === 'source-camp-departure-A3-v2' && common.exploration,
    'Catalogo di esplorazione mancante.',
  );
  const template = ScenarioPackSchema.parse(second.startup.pack).manifest.exploration;
  invariant(
    template && template.definition === common.exploration.definition,
    'Modello di esplorazione diverso dal viaggio precedente.',
  );
  const deployment = compileSourceDeployment(fifth.deployment);
  const projectionFingerprint = map.fingerprint;
  const combat = compileCombatClosure({ ...fifth.combat, projectionFingerprint });
  invariant(
    deployment.compiled.models.some((m) => m.source === story.tomb.model),
    'Guardiano assente dal catalogo nemici.',
  );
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
    handlers: {
      SCENARIO_BEGIN: 4,
      ADVENTURE_END_VICTORY: 7,
      ADVENTURE_END_FAILURE: 35,
      ADJACENT_TILE_EXPLORED: 22,
    },
    variables: [{ name: 'AdjacentSectionId', type: 'int', value: 0 }],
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
      step(
        22,
        [
          {
            op: 'switchInt',
            value: { kind: 'variable', ref: { scope: 'local', name: 'AdjacentSectionId' } },
            cases: [6, 3, 4].map((n) => ({
              equals: { kind: 'literal' as const, value: n },
              event: String(n),
            })),
          },
        ],
        { '3': 23, '4': 24, '6': 25, FINISHED: 26 },
      ),
      ...[3, 4, 6].map((sectionId, n) =>
        step(
          23 + n,
          [{ op: 'section', sectionId, text: text(story.start.replace('{0}', '{tile}')) }],
          26,
        ),
      ),
      step(26, [{ op: 'release' }]),
      step(35, [message(story.defeat[0])], 8),
      step(8, [message(story.defeat[1])], 34),
      step(
        34,
        [message(story.defeat[2]), { op: 'awardXP', amount: 3 }, { op: 'lore', amount: 1 }],
        9,
      ),
      step(9, [{ op: 'nextAdventure', id: 6, source: story.next.source }, { op: 'proceed' }], 10),
      step(
        7,
        [
          { op: 'set', target: { scope: 'global', name: story.won }, value: true },
          message(story.victory[0]),
        ],
        33,
      ),
      step(
        33,
        [message(story.victory[1]), { op: 'awardXP', amount: 4 }, { op: 'lore', amount: 2 }],
        9,
      ),
      step(10, [{ op: 'stop' }]),
    ],
  };
  const globals = previous.globals.filter((v) =>
    [
      ...Object.values(common.rounds!.bindings),
      common.followup!.playerCountBinding,
      common.followup!.enemyPointsBinding,
    ].includes(v.name),
  );
  globals.push({ name: story.won, type: 'bool', value: false });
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
  const selected = new Set([template.definition, ...prefabs.map((p) => p.fsmSource)]);
  const definition = firstEvent.definition;
  const { model, logic: sentryLogic, activation } = fifth.sentry;
  const special = combat.compiled.models
    .find((m) => m.source === model)
    ?.instructions.find((i) => i.source === activation);
  invariant(
    special?.override &&
      special.activation &&
      special.activation.movement === 0 &&
      special.activation.alternativeMovement === 0,
    'Istruzione della sentinella assente.',
  );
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
      step(21, [{ op: 'hideNode' }, { op: 'stop' }]),
    ],
  };
  const revealSites = sites
    .filter((s) => s !== captain)
    .map((s) => {
      const spawn = [
        { id: 100802, points: 5, section: 3, story: story.reinforce[0] },
        { id: 100803, points: 6, section: 2, story: story.reinforce[1] },
        { id: 100804, points: 6, section: 4, story: story.reinforce[2] },
        { id: 100806, points: 12, section: 5, story: story.reinforce[3] },
      ].find((r) => r.id === s.encounterId);
      const confirm = (line: string, label = story.searchLabel) => ({
        op: 'confirm' as const,
        text: text(line),
        label: text(label),
        cancelLabel: text(story.cancel),
        confirmEvent: 'yes',
        cancelEvent: 'no',
      });
      const points = { scope: 'local' as const, name: 'EP' };
      const entrance = story.entrance,
        pool = story.pool,
        count = map.context.heroes.length;
      const site =
        s.encounterId === 100803
          ? story.sites[0]
          : s.encounterId === 100804
            ? story.sites[1]
            : null;
      const test = (
        line: string,
        stat: 'spirit' | 'wit' | 'agility' | 'wisdom' | 'might',
        sum: boolean,
        maximum = count,
      ) => ({
        op: 'challenge' as const,
        text: text(line),
        stat,
        sum: sum
          ? { scope: 'local' as const, name: 'result' }
          : { kind: 'literal' as const, value: 0 },
        bounds: [
          { maximum, event: 'fail' },
          { maximum: 6, event: 'pass' },
        ],
      });
      const stat = s.encounterId === 100803 ? 'wit' : 'spirit';
      const award = [
        step(
          17,
          [
            {
              op: 'chooseHero',
              text: text(story.owner),
              target: { scope: 'local', name: 'recipient' },
            },
          ],
          18,
        ),
        step(18, [{ op: 'scepter', first: text(story.objective3), last: text(story.objective4) }], {
          first: 20,
          last: 21,
          done: 22,
        }),
        step(20, [message(story.first)], 23),
        step(23, [message(story.objective3, 'objective')], 22),
        step(21, [message(story.objective4, 'objective')], 22),
        step(22, [{ op: 'hideNode' }, { op: 'stop' }]),
      ];
      const { tower, tomb } = story;
      const damage = (line: string) => ({
        ...message(line),
        consequence: { family: 'damage' as const, amount: 4, face: 'faceup' as const },
      });
      const wave = (line: string, sections: number[] | null) => ({
        op: 'spawnRandom' as const,
        points,
        text: text(line),
        excludeGameEnemyPoints: false,
        filter: { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 0 },
        sections,
      });
      const budget = (factor: number) => ({
        op: 'multiplyInt' as const,
        target: points,
        left: {
          kind: 'variable' as const,
          ref: { scope: 'global' as const, name: common.followup!.playerCountBinding },
        },
        right: { kind: 'literal' as const, value: factor },
      });
      const steps =
        s.encounterId === 100801
          ? [
              step(
                10,
                [
                  {
                    op: 'choice',
                    text: text(tower.prompt),
                    options: [
                      { event: 'climb', label: text(tower.climb), cost: 'interact' },
                      { event: 'tip', label: text(tower.tip), cost: 'interact' },
                    ],
                    cancel: { event: 'cancel', label: text(story.cancel) },
                  },
                ],
                { climb: 11, tip: 12, cancel: 2 },
              ),
              step(11, [test(tower.climbTest, 'agility', false, 3)], { pass: 13, fail: 14 }),
              step(12, [test(tower.tipTest, 'might', false, 2)], { pass: 15, fail: 16 }),
              step(13, [message(tower.climbed)], 25),
              step(25, [message(tower.reward)], 17),
              step(14, [damage(tower.fallen)], 24),
              step(15, [message(tower.tipped)], 24),
              step(16, [damage(tower.failed)], 24),
              step(24, [budget(7), wave(tower.noise, [2, 3, 4])], 17),
              ...award,
            ]
          : s.encounterId === 100802
            ? [
                step(10, [confirm(tomb.intro)], { yes: 11, no: 2 }),
                step(11, [test(tomb.test, 'wisdom', false, 1)], { pass: 12, fail: 13 }),
                step(12, [message(tomb.pass)], 17),
                step(13, [message(tomb.fail)], 14),
                step(
                  14,
                  [
                    { op: 'addInt', target: points, value: { kind: 'literal', value: count + 17 } },
                    { ...wave(tomb.guard, null), fixedAtNode: tomb.model },
                  ],
                  17,
                ),
                ...award,
              ]
            : site
              ? [
                  step(10, [confirm(site.intro)], { yes: 11, no: 2 }),
                  step(11, [test(site.test, stat, true)], { fail: 12, pass: 16 }),
                  step(12, [message(site.fail)], 19),
                  step(19, [message(site.outro)], 13),
                  step(13, [], { 'NODE CLICKED': 14 }),
                  step(14, [confirm(site.again)], { yes: 15, no: 13 }),
                  step(15, [test(site.retry, stat, true)], {
                    fail: s.encounterId === 100803 ? 19 : 12,
                    pass: 16,
                  }),
                  step(16, [message(site.pass)], 17),
                  ...award,
                ]
              : s.encounterId === 100805
                ? [
                    step(10, [confirm(entrance.intro, entrance.label)], { yes: 11, no: 2 }),
                    step(11, [{ op: 'entrance' }], { '0': 12, '1': 13, '2': 14 }),
                    ...entrance.trials.flatMap((t, n) => [
                      step(
                        12 + n,
                        [test(t.test, (['wisdom', 'agility', 'spirit'] as const)[n]!, false)],
                        { pass: 15 + n, fail: 18 + n },
                      ),
                      step(15 + n, [message(t.pass)], 21),
                      step(18 + n, [message(t.fail)], 2),
                    ]),
                    step(21, [message(entrance.reveal)], 22),
                    step(
                      22,
                      [
                        {
                          op: 'section',
                          sectionId: 5,
                          text: text(story.start.replace('{0}', '{tile}')),
                        },
                      ],
                      23,
                    ),
                    step(23, [message(entrance.end), { op: 'hideNode' }, { op: 'stop' }]),
                  ]
                : s.encounterId === 100806
                  ? [
                      step(10, [confirm(pool.intro, pool.label)], { yes: 11, no: 2 }),
                      step(11, [{ op: 'pool' }], { wrong: 12, victory: 13 }),
                      step(12, [message(pool.wrong)], 2),
                      step(13, [{ op: 'endGame', success: true }, { op: 'stop' }]),
                    ]
                  : [];
      return {
        source: s.fsmSource,
        initial: 2,
        handlers: { REVEALED: 0 },
        variables: [
          { name: 'EP', type: 'int', value: 0 },
          { name: 'recipient', type: 'int', value: -1 },
          { name: 'result', type: 'int', value: 0 },
        ],
        states: [
          step(2, [], steps.length ? { 'NODE CLICKED': 10 } : {}),
          ...steps,
          step(0, [message(story.search)], spawn ? 3 : 1),
          ...(spawn
            ? [step(3, [budget(spawn.points), wave(spawn.story, [spawn.section])], 1)]
            : []),
          step(1, [{ op: 'release' }], 2),
        ],
      };
    });
  const reserved = fifth.deployment.assets.find((a) => a.source === target.model)!.data
    .StartingEnemyReserveList as { Enemy: { m_PathID: number } }[];
  const next = story.next;
  invariant(common.failure && common.failure.next.id === 4, 'Conclusione precedente assente.');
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
      {
        source: definition,
        initial: 1,
        handlers: { [common.followup.thresholdEvent]: 0 },
        variables: [],
        states: [
          step(1, []),
          step(0, [{ ...message(story.fear), journeyFear: true }], 3),
          step(3, [{ op: 'threat', source: alarm.source, threshold: 36 }], 2),
          step(2, [{ op: 'stop' }]),
        ],
      },
      {
        source: alarm.definition,
        initial: 0,
        handlers: { [common.followup.thresholdEvent]: 1 },
        variables: [],
        states: [
          step(0, []),
          step(1, [{ ...message(story.alarm.test), journeyAlarm: true }], {
            pass: 4,
            fail: 5,
            FINISHED: 5,
          }),
          step(4, [message(story.alarm.pass)], 3),
          step(5, [message(story.alarm.fail)], 6),
          step(3, [{ op: 'threat', source: waves[0].source, threshold: 58 }], 2),
          step(6, [{ op: 'threat', source: scout.source, threshold: 47 }], 2),
          step(2, [{ op: 'stop' }]),
        ],
      },
      {
        source: scout.definition,
        initial: 0,
        handlers: { [common.followup.thresholdEvent]: 1 },
        // The serialized AdditionalPoints is unnamed, not the similarly placed EP calculation.
        variables: [{ name: 'additional', type: 'int', value: 0 }],
        states: [
          step(0, []),
          step(
            1,
            [
              {
                op: 'spawnRandom',
                sentry: { model, logic: sentryLogic, activation },
                points: { scope: 'local', name: 'additional' },
                text: text(fifth.sentry.arrival),
                excludeGameEnemyPoints: false,
                filter: { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 0 },
                sections: null,
              },
            ],
            4,
          ),
          step(4, [{ op: 'threat', source: waves[0].source, threshold: 58 }], 3),
          step(3, [{ op: 'stop' }]),
        ],
      },
      {
        source: sentryLogic,
        initial: 0,
        handlers: { DEFEATED: 2 },
        variables: [],
        states: [
          step(0, []),
          step(2, [message(fifth.sentry.defeated)], 1),
          step(1, [{ op: 'stop' }]),
        ],
      },
      ...waves.map(({ definition }, n) => {
        const points = { scope: 'local' as const, name: 'EP' },
          next = waves[n + 1];
        return {
          source: definition,
          initial: 0,
          handlers: { [common.followup!.thresholdEvent]: 1 },
          variables: [{ name: 'EP', type: 'int', value: 0 }],
          states: [
            step(0, []),
            step(
              1,
              [
                {
                  op: 'multiplyInt',
                  target: points,
                  left: {
                    kind: 'variable',
                    ref: { scope: 'global', name: common.followup!.playerCountBinding },
                  },
                  right: { kind: 'literal', value: n === 2 ? 12 : 8 },
                },
                {
                  op: 'spawnRandom',
                  points,
                  text: text(story.waves[n]!),
                  excludeGameEnemyPoints: false,
                  filter: { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 0 },
                  sections: [
                    [2, 3],
                    [4, 5],
                    [2, 3, 4, 5],
                  ][n]!,
                },
              ],
              next ? 3 : 2,
            ),
            ...(next
              ? [step(3, [{ op: 'threat', source: next.source, threshold: n === 0 ? 68 : 79 }], 2)]
              : []),
            step(2, [{ op: 'stop' }]),
          ],
        };
      }),
      defeated,
      captive,
      ...revealSites,
      ...previous.definitions.filter((d) => selected.has(d.source)),
    ],
    manifest: {
      scope: 'original-encounter-v1',
      evidenceHash,
      prefabs,
      playablePrefabs: sites.map((s) => s.source),
      failure: {
        ...common.failure,
        evidenceHash,
        next: {
          ...next,
          id: 6,
          type: 'journey',
          restArea: 0,
          name: text(next.name),
          location: text(next.location),
          story: text(next.story),
        },
      },
      startupPreparation: common.startupPreparation,
      exploration: {
        ...template,
        evidenceHash,
        tiles: tiles.map((t) => {
          const row = template.tiles.find((r) => r.source === t.source);
          invariant(row, 'Presentazione tessera assente.');
          return row;
        }),
      },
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
        thresholds: events.map(({ source, definition }) => ({ source, definition })),
        instances: [
          ...events.map(({ source, ...event }) => ({
            ...event,
            kind: 'threat' as const,
            hasNode: false,
          })),
          {
            gameObject: fifth.sentry.gameObject,
            definition: sentryLogic,
            kind: 'logic',
            hasNode: false,
            initializationHash: fifth.sentry.hash,
            lifecycleHash: fifth.sentry.hash,
          },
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
