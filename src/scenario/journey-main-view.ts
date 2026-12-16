import { scepterInventory } from './fifth-scepters';
import type { State } from '../server/state';
import { scenarioView, type ScenarioView, type ScenarioRequest } from '../shared/scenario';
import { scenarioMapView } from '../shared/scenario-map';
import { encounterEntry, encounterOptions } from '../shared/encounter-entry';
import { explorationConfirmation } from '../shared/exploration';
import { journeyMain, mainInformation } from './journey-main';
import { invariant } from '../map-freeze/validate';
import type { PhysicalView } from '../shared/physical';
import { compileSourceText } from './text';

const scoutWaiting = 'Il proprietario risolve la Scoperta personale.';

/** Scout cards are personal, including their recorded placement order. */
export function journeyMainPhysicalView(
  view: PhysicalView | null,
  state: State,
  actorPlayerId: string | null,
) {
  if (!view) return;
  const owns = (heroId: string) =>
    state.preparation?.heroes.some((h) => h.heroId === heroId && h.playerId === actorPlayerId);
  if (
    view.active?.kind === 'decision' &&
    view.active.mode === 'scout' &&
    !owns(view.active.heroId)
  ) {
    view.active.options = [];
    view.active.title = scoutWaiting;
    if (view.current) view.current.step = scoutWaiting;
  }
  for (const parent of view.parents)
    for (const result of parent.results)
      if (
        result.setup &&
        ['scout', 'startup-scout', 'rally-scout'].includes(result.kind) &&
        !owns(result.heroId)
      )
        result.setup.revealed = [];
}

/** Current instructions and visible geometry only. Frozen programs stay private. */
export function journeyMainView(state: State, actorPlayerId: string | null) {
  const main = journeyMain(state);
  const sc = state.scenario;
  if (!sc || (!main && sc.pack.identity.adventureId !== 5)) return undefined;
  // Opening Scouts precede the placement of heroes. Privacy starts at departure.
  const map = state.journey ? scenarioMapView(state) : null;
  invariant(!state.journey || map, 'Mappa principale assente.');
  const { pack, ...rest } = sc;
  const clean = { ...structuredClone(rest), pack };
  clean.completedSetup = clean.completedSetup.filter(
    (c) =>
      c.kind !== 'scout' ||
      state.preparation?.heroes.some((h) => h.heroId === c.heroId && h.playerId === actorPlayerId),
  );
  const visible = sc.instances.filter((i) => map && i.kind === 'encounter' && i.visible);
  const entries: NonNullable<ScenarioView['mainMission']>['entries'] = visible.flatMap((i) => {
    const a = encounterEntry(sc.pack, i, sc.globals)?.action;
    if (!a) return [];
    return [
      {
        instanceId: i.id,
        action:
          a.op === 'confirm'
            ? { op: a.op, text: a.text, label: a.label, cancelLabel: a.cancelLabel }
            : {
                op: a.op,
                text: a.text,
                options: encounterOptions(a, i, sc.globals)
                  .filter((o) => o.cost === 'interact')
                  .map((o) => ({ event: o.event, label: o.label, cost: 'interact' as const })),
              },
      },
    ];
  });
  const currentPrefabs = sc.pack.manifest.prefabs.filter((p) =>
    visible.some((i) => i.prefab === p.source),
  );
  clean.pack = {
    ...clean.pack,
    sources: clean.pack.sources.slice(0, 1),
    globals: [],
    timers: [],
    preparedEffects: [],
    definitions: [
      {
        source: sc.pack.principal,
        initial: 0,
        variables: [],
        handlers: {},
        deferredHandlers: {},
        states: [{ index: 0, actions: [], transitions: {} }],
      },
    ],
    manifest: {
      scope: 'original-encounter-v1',
      evidenceHash: sc.pack.manifest.evidenceHash,
      prefabs: currentPrefabs.map(({ progress: _progress, ...p }) => {
        const information = visible
          .filter((i) => i.prefab === p.source)
          .map((i) => mainInformation(state, i))
          .find(Boolean);
        return information
          ? {
              ...p,
              inspection: structuredClone(information),
              capabilities: [...p.capabilities, 'journey-main-information'],
            }
          : p;
      }),
      playablePrefabs: currentPrefabs
        .filter((p) => sc.pack.manifest.playablePrefabs!.includes(p.source))
        .map((p) => p.source),
      ...(sc.conclusion && sc.pack.manifest.campSkills
        ? { campSkills: sc.pack.manifest.campSkills }
        : {}),
      ...(sc.conclusion && sc.pack.manifest.campItems
        ? { campItems: sc.pack.manifest.campItems }
        : {}),
      ...(sc.conclusion && sc.pack.manifest.campPreparation
        ? { campPreparation: sc.pack.manifest.campPreparation }
        : {}),
    },
  };
  // EndGame hides all encounter nodes. Keep only the opaque principal in that
  // case so the public scenario still satisfies its nonempty-instance contract.
  const shown = visible.length ? visible : sc.instances.filter((i) => i.kind === 'principal');
  clean.instances = shown.map((i) => ({
    ...i,
    state: 0,
    entry: 0,
    variables: {},
    started: [],
    completed: [],
    processing: 0,
  }));
  clean.globals = {};
  clean.tasks = [];
  clean.threats = [];
  clean.events = [];
  clean.commands = [];
  clean.effects = [];
  clean.messageLog = clean.messageLog.map((m, n) => ({ id: `message-${n}`, text: m.text }));
  clean.tiles = clean.tiles.filter((t) => map && t.visible);
  const visibleSpaces = new Set(map?.definition.spaces.map((s) => s.id));
  clean.spaceBindings = clean.spaceBindings.filter((s) => visibleSpaces.has(s.id));
  delete clean.journeyMain;
  delete clean.scepters;
  delete clean.rounds;
  delete clean.explorations;
  delete clean.explorationMarkers;
  delete clean.cardEffects;
  if (clean.play) {
    clean.play.active = null;
    clean.play.attempts = [];
    clean.play.tests = [];
  }
  if (clean.enemies) {
    clean.enemies.cursor = 0;
    clean.enemies.attempts = [];
    clean.enemies.groups = clean.enemies.groups.filter((g) =>
      map?.groups.some((v) => v.id === g.id),
    );
  }
  const pending = (q: ScenarioRequest | null) =>
    q
      ? {
          ...q,
          instanceId: 'principal',
          state: 0,
          entry: 0,
          action: 0,
          ...(q.kind === 'physical' &&
          state.physical?.snapshot.active?.kind === 'decision' &&
          state.physical.snapshot.active.mode === 'scout' &&
          q.actorPlayerId !== actorPlayerId
            ? { text: compileSourceText(scoutWaiting) }
            : {}),
        }
      : null;
  clean.pending = pending(clean.pending);
  if (clean.conclusion) {
    clean.conclusion.suspendedRequest = pending(clean.conclusion.suspendedRequest);
    clean.conclusion.suspendedPrincipal = {
      ...clean.conclusion.suspendedPrincipal,
      state: 0,
      entry: 0,
      variables: {},
      started: [],
      completed: [],
      processing: 0,
    };
  }
  const journey =
    state.journey && map?.definition.spaces.length
      ? { ...state.journey, definition: map.definition }
      : null;
  const display = {
    entries,
    unexplored: map?.unexplored ?? [],
    groups: map?.groups.map((g) => ({ groupId: g.id, name: g.name, bonuses: g.bonuses })) ?? [],
    markers:
      map?.markers.flatMap((m) =>
        m.kind === 'enemy' || m.kind === 'exploration' ? [{ ...m, kind: m.kind }] : [],
      ) ?? [],
  };

  const rounds = sc.pack.manifest.rounds!;
  const frame = sc.rounds?.frames.find((f) => f.id === sc.rounds!.active);
  const confirmation = explorationConfirmation(sc)!;
  const status = {
    exploration: {
      text: confirmation.text,
      label: confirmation.label,
      cancelLabel: confirmation.cancelLabel,
    },

    round: Number(sc.globals[rounds.bindings.round]),
    threat: Number(sc.globals[rounds.bindings.threat]),

    stage: frame?.stage ?? null,
    threshold: frame?.threshold
      ? (sc.threats.find((t) => t.source === frame.threshold)?.threshold ?? null)
      : null,
    darkness: sc.globals[rounds.bindings.darkness] === true,
    exploring: !!sc.explorations?.active,
    change: frame?.threat
      ? {
          before: frame.threat.before,
          after: frame.threat.after,
          delta: frame.threat.delta,
          heroes: frame.threat.heroes * 2,
          tokens: frame.threat.tokens.length,
          tiles: frame.threat.tiles.length,
        }
      : null,
  };
  if (!main) {
    const scenario: ScenarioView = {
      ...scenarioView(clean)!,
      patrol: {
        ...display,
        ...status,
        limit: 90,
        holders: scepterInventory(sc.scepters!),
        destination: sc.conclusion ? sc.pack.manifest.failure!.next : null,
        bonusText: sc.conclusion?.bonusLore ? sc.pack.manifest.failure!.partyBonus.text : null,
      },
    };
    return { scenario, journey };
  }
  const { cap, data } = main;
  const test = sc.play?.tests.at(-1);

  const view: ScenarioView = {
    ...scenarioView(clean)!,
    campContinuation: !!sc.pack.manifest.campDeparture,
    mainMission: {
      remaining: Number(sc.globals[cap.bindings.remaining]),
      found: sc.globals[cap.bindings.found] === true,
      tokens: structuredClone(data.tokens),
      ...status,
      limit: 68,
      lastTest: test
        ? { heroId: test.heroId, stat: test.stat, successes: test.successes, total: test.total }
        : null,
      ...display,
      destination: sc.conclusion ? sc.pack.manifest.failure!.next : null,
      bonusText: sc.conclusion?.bonusLore ? sc.pack.manifest.failure!.partyBonus.text : null,
    },
  };
  return { scenario: view, journey };
}
