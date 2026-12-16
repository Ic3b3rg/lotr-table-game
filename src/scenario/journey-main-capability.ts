import type {
  ScenarioAction,
  ScenarioDefinition,
  ScenarioPack,
  VariableRef,
} from '../shared/scenario';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';

const same = (a: unknown, b: unknown) => digest(a) === digest(b);
const ref = (name: string): VariableRef => ({ scope: 'global', name });
const operations = (d: ScenarioDefinition) => d.states.flatMap((s) => s.actions);

function finishedPath(d: ScenarioDefinition, start: number | undefined) {
  const path: ScenarioDefinition['states'] = [];
  const seen = new Set<number>();
  while (start !== undefined) {
    invariant(!seen.has(start), 'Ritorno principale ciclico.');
    seen.add(start);
    const state = d.states.find((s) => s.index === start);
    invariant(state, 'Ramo principale senza destinazione.');
    path.push(state);
    start = state.transitions.FINISHED;
  }
  return path;
}

/** A static closure proof, not an executor. Every possible required branch must settle. */
function closes(d: ScenarioDefinition, start: number, requiredRelease: boolean) {
  const active = new Set<string>();
  const memo = new Map<string, boolean>();
  const visit = (index: number, released: boolean): boolean => {
    const key = `${index}:${released}`;
    if (memo.has(key)) return memo.get(key)!;
    if (active.has(key)) return false;
    const state = d.states.find((s) => s.index === index);
    if (
      !state ||
      Object.keys(state.deferredTransitions ?? {}).some((event) => event !== 'NODE CLICKED')
    )
      return false;
    active.add(key);
    for (const action of state.actions) {
      if (action.op === 'release') released = true;
      if (action.op === 'stop') {
        active.delete(key);
        memo.set(key, true);
        return true;
      }
    }
    const targets = Object.entries(state.transitions)
      .filter(([event]) => event !== 'NODE CLICKED')
      .map(([, target]) => target);
    const result = targets.length
      ? targets.every((target) => visit(target, released))
      : released || !requiredRelease;
    active.delete(key);
    memo.set(key, result);
    return result;
  };
  return visit(start, false);
}

/** Reconstruct the main contract from its complete programs and their bound materials. */
export function validateJourneyMainCapability(pack: ScenarioPack): void {
  const cap = pack.manifest.journeyMain;
  if (!cap) return;
  const startup = pack.manifest.journeyStartup;
  const rounds = pack.manifest.rounds;
  const followup = pack.manifest.followup;
  const combat = pack.manifest.combat;
  const failure = pack.manifest.failure;
  const exploration = pack.manifest.exploration;
  const principal = pack.definitions.find((d) => d.source === pack.principal);
  invariant(
    pack.identity.adventureId === 3 &&
      startup &&
      principal &&
      rounds &&
      followup &&
      failure &&
      exploration &&
      combat?.source.format === 'combat-closure-A3-main-v1' &&
      combat.source.shadow?.version === 'source-shadow-activations-v1' &&
      !pack.manifest.battleStartup &&
      (!pack.manifest.campDeparture ||
        (pack.manifest.campDeparture.version === 'source-camp-departure-A4-v1' &&
          pack.manifest.campDeparture.target.model === failure.next.source &&
          pack.manifest.campDeparture.instructions.some(
            (i) => i.op === 'previous-victory' && i.binding === cap.bindings.won,
          ))) &&
      !pack.manifest.linked &&
      !pack.manifest.lair &&
      !pack.timers.length &&
      cap.generatorHash === startup.generatorHash &&
      cap.principalHash === digest(principal) &&
      cap.roundsFingerprint === digest(rounds) &&
      cap.failureFingerprint === digest(failure) &&
      cap.combatFingerprint === combat.fingerprint &&
      same(cap.methods.controller, rounds.controller),
    'Autorità principale viaggio3 incompleta o con materiali estranei.',
  );
  invariant(
    rounds.version === 'source-rounds-v1' &&
      rounds.configuration.mapType === 'journey' &&
      !rounds.configuration.disableDarkness &&
      same(rounds.threat, { perHero: 2, perToken: 1, perUnexploredTile: 1, limit: 68 }) &&
      rounds.darkness.amount === 2 &&
      rounds.darkness.negate === 'spirit' &&
      rounds.events.end === 'ROUND_END' &&
      rounds.events.start === 'ROUND_START' &&
      exploration.inspiration === 1 &&
      exploration.adjacent.event === 'ADJACENT_TILE_EXPLORED' &&
      exploration.adjacent.variable?.scope === 'local',
    'Fasi o esplorazione principali diverse dalla fonte A3.',
  );
  invariant(
    new Set(Object.values(cap.bindings)).size === 3 &&
      Object.entries(cap.bindings).every(
        ([key, name]) =>
          pack.globals.some(
            (v) =>
              v.name === name &&
              v.type === (key === 'remaining' ? 'int' : 'bool') &&
              v.value === (key === 'remaining' ? 3 : false),
          ) && startup.resetBindings.includes(name),
      ),
    'Valori iniziali principali diversi dalla fonte.',
  );
  invariant(
    new Set(cap.owners.map((o) => o.model)).size === 4,
    'Proprietario principale duplicato.',
  );
  for (const owner of cap.owners) {
    const prefab = pack.manifest.prefabs.find((p) => p.modelSource === owner.model);
    const definition = pack.definitions.find((d) => d.source === owner.definition);
    invariant(
      prefab &&
        definition &&
        prefab.source === owner.prefab &&
        prefab.nodeSource === owner.node &&
        prefab.fsmSource === owner.definition &&
        owner.definitionHash === digest(definition) &&
        !Object.keys(definition.deferredHandlers).length &&
        definition.states.every((s) => !Object.keys(s.deferredTransitions ?? {}).length),
      'Identità, programma o ricevitore principale incompleto.',
    );
  }
  const ranger = pack.definitions.find((d) => d.source === cap.owners[0].definition)!;
  const resource = pack.definitions.find((d) => d.source === cap.owners[1].definition)!;
  invariant(
    cap.owners
      .slice(1)
      .every((o) => o.prefab === cap.owners[1].prefab && o.definition === resource.source) &&
      cap.owners[0].prefab !== cap.owners[1].prefab &&
      same(
        [...new Set(pack.manifest.playablePrefabs)].sort(),
        [...new Set(cap.owners.map((o) => o.prefab))].sort(),
      ),
    'Pool principale ristretto, ampliato o con prefab riassegnati.',
  );
  const pActions = operations(principal);
  const changedRemaining = pActions.filter(
    (a) => a.op === 'addInt' && same(a.target, ref(cap.bindings.remaining)),
  );
  invariant(
    changedRemaining.length === 1 &&
      changedRemaining[0]!.op === 'addInt' &&
      same(changedRemaining[0]!.value, { kind: 'literal', value: -1 }),
    'Evento della risorsa principale diverso dalla fonte.',
  );
  const foundStart = principal.states.find((s) => s.index === principal.handlers[cap.events.found]);
  invariant(
    foundStart && foundStart.actions.includes(changedRemaining[0]!),
    'Evento della risorsa senza ricevitore.',
  );
  const switchState = principal.states.find((s) => s.index === foundStart.transitions.FINISHED);
  const switchAction = switchState?.actions[0];
  invariant(
    switchAction?.op === 'switchInt' &&
      same(switchAction.value, { kind: 'variable', ref: ref(cap.bindings.remaining) }) &&
      same(
        switchAction.cases.map((c) => c.equals),
        [0, 1, 2, 3].map((value) => ({ kind: 'literal', value })),
      ),
    'Progresso della risorsa senza i quattro rami fonte.',
  );
  const flagBranch = switchState!.transitions[switchAction.cases[2]!.event];
  const flagState = principal.states.find((s) => s.index === flagBranch);
  const foundWrites = pActions.filter(
    (a) => a.op === 'set' && same(a.target, ref(cap.bindings.found)),
  );
  invariant(
    foundWrites.length === 1 &&
      foundWrites[0]!.op === 'set' &&
      foundWrites[0]!.value === true &&
      flagState?.actions.includes(foundWrites[0]!),
    'Obiettivo principale non aggiornato al primo frutto.',
  );
  for (const [n, branch] of switchAction.cases.entries()) {
    const actions = finishedPath(principal, switchState!.transitions[branch.event]).flatMap(
      (s) => s.actions,
    );
    invariant(
      actions.map((a) => a.op).join(',') ===
        [
          'message,release',
          'message,release',
          'set,message,message,objective,multiplyInt,spawnRandom,release',
          'release',
        ][n] &&
        (n !== 2 || actions.some((a) => a.op === 'objective' && a.id === 1)) &&
        (n !== 2 || actions.some((a) => a.op === 'spawnRandom' && same(a.sections, [0]))),
      'Ramo della raccolta principale diverso dalla fonte.',
    );
  }
  const adjacent = principal.states.find(
    (s) => s.index === principal.handlers[exploration.adjacent.event],
  );
  const adjacentSwitch = adjacent?.actions[0],
    adjacentFinish = adjacent?.actions[1];
  invariant(
    adjacent?.actions.length === 2 &&
      adjacentSwitch?.op === 'switchInt' &&
      same(adjacentSwitch.value, { kind: 'variable', ref: exploration.adjacent.variable }) &&
      adjacentSwitch.cases.length === 5 &&
      adjacentFinish?.op === 'send' &&
      adjacentFinish.definition === principal.source &&
      adjacentFinish.event === 'FINISHED',
    'Dispatch delle sezioni adiacenti diverso dalla fonte.',
  );
  const returns = (start: number | undefined, spawn: boolean) => {
    const actions = finishedPath(principal, start).flatMap((s) => s.actions);
    return (
      actions.map((a) => a.op).join(',') ===
        (spawn ? 'multiplyInt,spawnRandom,release' : 'release') &&
      (!spawn || actions.some((a) => a.op === 'spawnRandom' && same(a.sections, [1])))
    );
  };
  invariant(
    returns(adjacent.transitions.FINISHED, false),
    'Dispatch adiacente senza rilascio fonte.',
  );
  for (const [n, branch] of adjacentSwitch.cases.entries()) {
    const section = n + 2,
      value = branch.equals;
    invariant(
      value.kind === 'variable' &&
        value.ref.scope === 'local' &&
        principal.variables.some(
          (v) => v.name === value.ref.name && v.type === 'int' && v.value === section,
        ),
      'Selettore iniziale della sezione adiacente diverso dalla fonte.',
    );
    const reveal = principal.states.find((s) => s.index === adjacent.transitions[branch.event]);
    invariant(
      reveal?.actions.length === 2 &&
        reveal.actions[0]?.op === 'section' &&
        reveal.actions[0].sectionId === section &&
        reveal.actions[1]?.op === 'set' &&
        same(reveal.actions[1].target, value.ref) &&
        reveal.actions[1].value === -1,
      'Rivelazione principale ripetibile o riassegnata.',
    );
    if (section !== 6) {
      invariant(
        returns(reveal.transitions.FINISHED, section === 2),
        'Seguito della sezione adiacente diverso dalla fonte.',
      );
    } else {
      const test = principal.states.find((s) => s.index === reveal.transitions.FINISHED);
      const comparison = test?.actions[0];
      invariant(
        test?.actions.length === 1 &&
          comparison?.op === 'compareInt' &&
          same(comparison.left, { kind: 'variable', ref: ref(followup.playerCountBinding) }) &&
          same(comparison.right, { kind: 'literal', value: 3 }) &&
          returns(test.transitions[comparison.equalEvent], false) &&
          returns(test.transitions[comparison.lessEvent], false) &&
          returns(test.transitions[comparison.greaterEvent], true),
        'Partecipanti della sezione6 diversi dalla fonte.',
      );
    }
  }
  const harvest = resource.states.find((s) => s.index === cap.harvest.state);
  invariant(
    resource.states.length === 8 &&
      harvest?.actions.length === 2 &&
      harvest.actions.find((a) => a.index === cap.harvest.action)?.op === 'message' &&
      harvest.actions[1]!.op === 'lore' &&
      harvest.actions[1]!.amount === 1 &&
      operations(resource).filter((a) => a.op === 'broadcast').length === 1 &&
      operations(resource).some((a) => a.op === 'broadcast' && a.event === cap.events.found) &&
      operations(resource).filter((a) => a.op === 'hideNode').length === 1,
    'Raccolta, premio o consumo del proprietario diversi dalla fonte.',
  );
  const resourcePaths: [string, Record<string, number>][] = [
    ['message', { FINISHED: 1 }],
    ['release', { FINISHED: 3 }],
    ['', { 'NODE CLICKED': 4 }],
    ['', { FINISHED: 2 }],
    ['confirm', { CONFIRM: 5, CANCEL: 2 }],
    ['message,lore', { FINISHED: 6 }],
    ['broadcast', { FINISHED: 7 }],
    ['release,hideNode', { FINISHED: 3 }],
  ];
  invariant(
    resource.initial === 3 && resource.handlers.REVEALED === 0,
    'Inizializzazione della risorsa principale diversa dalla fonte.',
  );
  for (const [index, [ops, transitions]] of resourcePaths.entries()) {
    const state = resource.states.find((s) => s.index === index);
    invariant(
      state &&
        state.actions.map((a) => a.op).join(',') === ops &&
        same(state.transitions, transitions),
      'Ramo o ritorno della risorsa principale diverso dalla fonte.',
    );
  }
  invariant(
    ranger.states.length === 33 && ranger.initial === 20 && ranger.handlers.REVEALED === 0,
    'Lifecycle della raminga principale incompleto.',
  );
  const rangerPaths: [string, Record<string, number>][] = [
    ['message', { FINISHED: 1 }],
    ['release', { FINISHED: 21 }],
    ['', { 'NODE CLICKED': 3 }],
    ['branchBool', { TRUE: 4, FALSE: 13 }],
    ['branchBool', { TRUE: 5, FALSE: 6 }],
    ['choice', { CONFIRM: 27, FINISHED: 7, CANCEL: 2 }],
    ['choice', { CONFIRM: 27, FINISHED: 7, CANCEL: 2 }],
    ['message,flip,addInt,lore', { FINISHED: 2 }],
    ['message', { FINISHED: 2 }],
    ['message', { FINISHED: 2 }],
    ['addInt,message,flip', { FINISHED: 2 }],
    ['getTile', { FINISHED: 32 }],
    ['message', { FINISHED: 2 }],
    ['branchBool', { TRUE: 6, FALSE: 14 }],
    ['branchBool', { TRUE: 15, FALSE: 12 }],
    ['choice', { CONFIRM: 29, CANCEL: 2 }],
    ['message,lore', { FINISHED: 17 }],
    ['endGame', { FINISHED: 18 }],
    ['hideNode,stop', {}],
    ['message', { FINISHED: 2 }],
    ['delay', { FINISHED: 11 }],
    ['', { 'NODE CLICKED': 22 }],
    ['confirm', { CONFIRM: 24, CANCEL: 21 }],
    ['section', { FINISHED: 26 }],
    ['message,addInt', { FINISHED: 25 }],
    ['message,lore', { FINISHED: 23 }],
    ['message,objective', { FINISHED: 32 }],
    ['challenge', { '0': 8, '1': 9, '2': 10 }],
    ['challenge', { CANCEL: 19, CONFIRM: 16 }],
    ['switchInt', { '0': 31, '1': 30, '2': 28, '3': 28 }],
    ['challenge', { CANCEL: 19, CONFIRM: 16 }],
    ['challenge', { CANCEL: 19, CONFIRM: 16 }],
    ['release', { FINISHED: 2 }],
  ];
  for (const [index, [ops, transitions]] of rangerPaths.entries()) {
    const state = ranger.states.find((s) => s.index === index);
    invariant(
      state &&
        state.actions.map((a) => a.op).join(',') === ops &&
        same(state.transitions, transitions),
      'Ramo, annullamento o ritorno della raminga diverso dalla fonte.',
    );
  }
  const at = (index: number, action = 0) =>
    ranger.states.find((s) => s.index === index)!.actions[action]!;
  const antidoteSelector = at(29);
  invariant(
    antidoteSelector.op === 'switchInt' &&
      same(antidoteSelector.value, { kind: 'variable', ref: ref(cap.bindings.remaining) }) &&
      same(
        antidoteSelector.cases,
        [0, 1, 2, 3].map((value) => ({
          equals: { kind: 'literal', value },
          event: String(value),
        })),
      ),
    'Selettore dell’antidoto diverso dalla risorsa e dai rami fonte.',
  );
  for (const [index, binding] of [
    [3, { scope: 'local', name: 'ARROW' }],
    [4, { scope: 'local', name: 'SUPPLIES' }],
    [13, { scope: 'local', name: 'SUPPLIES' }],
    [14, ref(cap.bindings.found)],
  ] as const) {
    const branch = at(index);
    invariant(
      branch.op === 'branchBool' &&
        same(branch.ref, binding) &&
        branch.trueEvent === 'TRUE' &&
        branch.falseEvent === 'FALSE',
      'Binding della scelta principale diverso dalla fonte.',
    );
  }
  const suppliesFlip = at(7, 1),
    arrowFlip = at(10, 2),
    rangerSection = at(23),
    rangerTile = at(11);
  invariant(
    suppliesFlip.op === 'flip' &&
      same(suppliesFlip.target, { scope: 'local', name: 'SUPPLIES' }) &&
      arrowFlip.op === 'flip' &&
      same(arrowFlip.target, { scope: 'local', name: 'ARROW' }) &&
      rangerSection.op === 'section' &&
      rangerSection.sectionId === 1 &&
      rangerTile.op === 'getTile' &&
      startup.version === 'source-journey-startup-A3-v1' &&
      same(rangerTile.target, ref(startup.rangerTileBinding)),
    'Consumo o rivelazione della raminga diversi dalla fonte.',
  );
  for (const index of [5, 6, 15]) {
    const choice = at(index);
    invariant(
      choice.op === 'choice' &&
        choice.cancel?.event === 'CANCEL' &&
        same(
          choice.options.map((o) => ({ event: o.event, cost: o.cost, requirement: o.requirement })),
          index === 15
            ? [{ event: 'CONFIRM', cost: 'interact', requirement: undefined }]
            : [
                {
                  event: 'CONFIRM',
                  cost: 'interact',
                  requirement: { scope: 'local', name: 'ARROW' },
                },
                {
                  event: 'FINISHED',
                  cost: 'interact',
                  requirement: { scope: 'local', name: 'SUPPLIES' },
                },
              ],
        ),
      'Scelte, dipendenze o costo della raminga diversi dalla fonte.',
    );
  }
  invariant(
    same(cap.antidote, [28, 30, 31]) && same(cap.harvest, { state: 5, action: 0 }),
    'Consumer della risorsa principale riassegnato.',
  );
  for (const name of ['ARROW', 'SUPPLIES'])
    invariant(
      ranger.variables.some((v) => v.name === name && v.type === 'bool' && v.value === true),
      'Opzione iniziale della raminga diversa dalla fonte.',
    );
  for (const name of ['Result', 'Last Result'])
    invariant(
      ranger.variables.some((v) => v.name === name && v.type === 'int' && v.value === 0),
      'Risultato cumulativo iniziale della raminga diverso dalla fonte.',
    );
  for (const [n, index] of cap.antidote.entries()) {
    const test = ranger.states.find((s) => s.index === index)?.actions[0];
    invariant(
      test?.op === 'challenge' &&
        test.stat === 'wisdom' &&
        same(test.sum, { scope: 'local', name: 'Last Result' }) &&
        same(test.bounds, [
          { maximum: 3 - n, event: 'CANCEL' },
          { maximum: 4 - n, event: 'CONFIRM' },
        ]),
      'Prova cumulativa dell’antidoto diversa dalla fonte.',
    );
  }
  const rangerActions = operations(ranger);
  const end = rangerActions.filter((a) => a.op === 'endGame');
  invariant(
    end.length === 1 &&
      end[0]!.op === 'endGame' &&
      end[0]!.success &&
      rangerActions.filter((a) => a.op === 'lore').length === 3 &&
      rangerActions.filter((a) => a.op === 'lore').every((a) => a.op === 'lore' && a.amount === 1),
    'Esito o premi dell’interazione principale diversi dalla fonte.',
  );
  const arrow = rangerActions.find((a) => a.op === 'challenge' && a.stat === 'agility');
  invariant(
    arrow?.op === 'challenge' &&
      same(arrow.sum, { scope: 'local', name: 'Result' }) &&
      same(arrow.bounds, [
        { maximum: 0, event: '0' },
        { maximum: 3, event: '1' },
        { maximum: 4, event: '2' },
      ]),
    'Prova della freccia diversa dalla fonte.',
  );
  const pressure = rangerActions.filter((a) => a.op === 'addInt');
  invariant(
    pressure.length === 3 &&
      pressure.every((a) => a.op === 'addInt' && same(a.target, ref(rounds.bindings.threat))) &&
      same(
        pressure
          .map((a) => (a.op === 'addInt' && a.value.kind === 'literal' ? a.value.value : null))
          .sort((a, b) => (a ?? 0) - (b ?? 0)),
        [-4, -4, 4],
      ),
    'Costi e conseguenze della raminga diversi dalla fonte.',
  );
  for (const [index, action, delta] of [
    [7, 2, -4],
    [10, 0, -4],
    [24, 1, 4],
  ]) {
    const a = at(index!, action!);
    invariant(
      a.op === 'addInt' && same(a.value, { kind: 'literal', value: delta }),
      'Costo o conseguenza assegnato al ramo principale sbagliato.',
    );
  }
  const thresholds = [20, 30, 40, 48];
  invariant(
    followup.thresholds.length === 4 && followup.instances.length === 4,
    'Catena di soglie principali incompleta.',
  );
  for (const [n, row] of followup.thresholds.entries()) {
    const d = pack.definitions.find((d) => d.source === row.definition);
    invariant(
      d &&
        followup.instances.some((i) => i.definition === d.source && i.kind === 'threat') &&
        d.handlers[followup.thresholdEvent] !== undefined &&
        closes(d, d.handlers[followup.thresholdEvent]!, true),
      'Soglia principale senza ricevitore completo.',
    );
    const registrations = pack.definitions
      .flatMap((d) => operations(d))
      .filter((a) => a.op === 'threat' && a.source === row.source);
    invariant(
      registrations.length === 1 &&
        registrations[0]!.op === 'threat' &&
        registrations[0]!.threshold === thresholds[n],
      'Soglia principale alterata o duplicata.',
    );
    const spawns = operations(d).filter((a) => a.op === 'spawnRandom');
    invariant(spawns.length === (n === 0 ? 0 : 1), 'Popolazione della soglia principale alterata.');
    for (const spawn of spawns) {
      const state = d.states.find((s) => s.actions.includes(spawn))!;
      const budget = state.actions.find(
        (a) => a.op === 'multiplyInt' && same(a.target, spawn.points),
      );
      invariant(
        budget?.op === 'multiplyInt' &&
          budget.right.kind === 'literal' &&
          budget.right.value === (n === 2 ? 7 : 8) &&
          same(budget.left, { kind: 'variable', ref: ref(followup.playerCountBinding) }) &&
          same(spawn.filter, { MustHaveAny: n === 2 ? 0 : 3, MustHaveAll: 0, ExcludeIfAny: 128 }) &&
          same(spawn.sections, n === 2 ? [1] : null) &&
          !spawn.excludeGameEnemyPoints &&
          !spawn.suffering &&
          !spawn.trial,
        'Budget o filtro della soglia principale alterato.',
      );
    }
    const nextRegistrations = operations(d).filter((a) => a.op === 'threat');
    invariant(
      n === 3
        ? nextRegistrations.length === 0
        : nextRegistrations.length === 1 &&
            nextRegistrations[0]!.op === 'threat' &&
            nextRegistrations[0]!.source === followup.thresholds[n + 1]!.source &&
            nextRegistrations[0]!.threshold === thresholds[n + 1],
      'Registrazione della catena principale alterata.',
    );
    if (n === 2) {
      const state = d.states.find((s) => s.actions.some((a) => a.op === 'compareInt'));
      const comparison = state?.actions.find((a) => a.op === 'compareInt');
      const spawned = d.states.find((s) => s.actions.includes(spawns[0]!));
      const registered = d.states.find((s) => s.actions.includes(nextRegistrations[0]!));
      invariant(
        state &&
          comparison?.op === 'compareInt' &&
          same(comparison.left, { kind: 'variable', ref: ref(followup.playerCountBinding) }) &&
          same(comparison.right, { kind: 'literal', value: 3 }) &&
          state.actions.some((a) => a.op === 'release' && a.index < comparison.index) &&
          state.transitions[comparison.equalEvent] === spawned?.index &&
          state.transitions[comparison.lessEvent] === spawned?.index &&
          state.transitions[comparison.greaterEvent] === registered?.index,
        'Partecipanti o rilascio della soglia40 diversi dalla fonte.',
      );
    }
  }
  const mainSpawns = principal.states.flatMap((s) =>
    s.actions.filter((a) => a.op === 'spawnRandom').map((a) => ({ state: s, action: a })),
  );
  invariant(mainSpawns.length === 3, 'Spawn della missione principale incompleto.');
  for (const row of mainSpawns) {
    // Serialized state order is not execution order. The three source calls
    // have distinct section restrictions; bind each budget to that call.
    const n = row.action.sections === null ? 0 : same(row.action.sections, [0]) ? 1 : 2;
    const budget =
      row.state.actions.find((a) => a.op === 'multiplyInt' && same(a.target, row.action.points)) ??
      principal.states
        .find((s) => s.transitions.FINISHED === row.state.index)
        ?.actions.find((a) => a.op === 'multiplyInt');
    invariant(
      budget?.op === 'multiplyInt' &&
        budget.right.kind === 'literal' &&
        budget.right.value === [7, 10, 7][n] &&
        same(budget.left, { kind: 'variable', ref: ref(followup.playerCountBinding) }) &&
        same(row.action.sections, [null, [0], [1]][n]) &&
        !row.action.excludeGameEnemyPoints &&
        same(
          row.action.filter,
          [
            { MustHaveAny: 3, MustHaveAll: 0, ExcludeIfAny: 128 },
            { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 0 },
            { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 128 },
          ][n],
        ),
      'Budget o filtro dello spawn principale alterato.',
    );
  }
  invariant(
    new Set(mainSpawns.map(({ action }) => digest(action.sections))).size === 3,
    'Spawn principale duplicato o riassegnato.',
  );
  const path = (event: string) => {
    const states: ScenarioDefinition['states'] = [];
    let index = principal.handlers[event];
    const seen = new Set<number>();
    while (index !== undefined) {
      invariant(!seen.has(index), 'Termine principale ciclico.');
      seen.add(index);
      const state = principal.states.find((s) => s.index === index);
      invariant(
        state && !Object.keys(state.deferredTransitions ?? {}).length,
        'Termine principale incompleto.',
      );
      states.push(state);
      index = state.transitions.FINISHED;
    }
    return states;
  };
  const loss = path(failure.event),
    victory = path(cap.events.victory);
  invariant(
    loss.map((s) => s.actions.map((a) => a.op).join(',')).join(';') ===
      'message;message,set,awardXP,lore;nextAdventure,proceed;stop' &&
      victory.map((s) => s.actions.map((a) => a.op).join(',')).join(';') ===
        'set,awardXP,message;message;message,lore;nextAdventure,proceed;stop',
    'Termine principale diverso dalla fonte intera.',
  );
  const xp = (states: typeof loss) =>
    states.flatMap((s) => s.actions).find((a) => a.op === 'awardXP');
  const reward = (states: typeof loss) =>
    states.flatMap((s) => s.actions).find((a) => a.op === 'lore');
  const flag = (states: typeof loss) =>
    states.flatMap((s) => s.actions).find((a) => a.op === 'set');
  const next = loss[2]!.actions[0];
  invariant(
    xp(loss)?.amount === 3 &&
      xp(victory)?.amount === 4 &&
      reward(loss)?.amount === 1 &&
      reward(victory)?.amount === 2 &&
      flag(loss)?.value === false &&
      flag(victory)?.value === true &&
      same(flag(loss)?.target, ref(cap.bindings.won)) &&
      same(flag(victory)?.target, ref(cap.bindings.won)) &&
      loss[2] === victory[3] &&
      loss[3] === victory[4] &&
      next?.op === 'nextAdventure' &&
      next.id === 4 &&
      failure.next.id === 4 &&
      failure.next.source === next.source &&
      failure.next.type === 'battle' &&
      failure.next.restArea === 0 &&
      failure.partyBonus.requiredSkillId === 232 &&
      failure.partyBonus.amount === 2,
    'Esiti, partecipanti, premi o destinazione principale alterati.',
  );
  const bindingWrites: [string, (ScenarioAction | undefined)[]][] = [
    [cap.bindings.remaining, [changedRemaining[0]]],
    [cap.bindings.found, [foundWrites[0]]],
    [cap.bindings.won, [flag(loss), flag(victory)]],
  ];
  for (const d of pack.definitions) {
    invariant(closes(d, d.initial, false), 'Initialization principale o selezionabile incompleta.');
    for (const event of [
      'PRE_REVEAL',
      'REVEALED',
      rounds.events.end,
      rounds.events.start,
      exploration.adjacent.event,
    ]) {
      invariant(!d.deferredHandlers[event], 'Ricevitore obbligatorio selezionabile non compilato.');
      const start = d.handlers[event];
      if (start !== undefined)
        invariant(closes(d, start, true), 'Ricevitore obbligatorio selezionabile senza ritorno.');
    }
    for (const a of operations(d)) {
      for (const [name, allowed] of bindingWrites) {
        const writes =
          ('target' in a && same(a.target, ref(name))) ||
          (a.op === 'challenge' && 'scope' in a.sum && same(a.sum, ref(name)));
        invariant(
          !writes || (d === principal && allowed.includes(a)),
          'Binding principale scritto fuori dal proprio ramo fonte.',
        );
      }
      if ((a.op === 'broadcast' || a.op === 'send') && a.event === cap.events.found)
        invariant(
          d === resource && a.op === 'broadcast',
          'Risorsa principale emessa da un altro proprietario.',
        );
      invariant(
        a.op !== 'chooseHero' && a.op !== 'awardTitle' && (a.op !== 'choice' || d === ranger),
        'Interazione opzionale introdotta fuori dalla capacità principale.',
      );
      if (a.op === 'endGame')
        invariant(
          d === ranger && end.includes(a),
          'Esito principale introdotto fuori dalla raminga.',
        );
      if (['awardXP', 'nextAdventure', 'proceed'].includes(a.op))
        invariant(
          d === principal && [...loss, ...victory].some((s) => s.actions.includes(a)),
          'Premio fuori dalla conclusione fonte.',
        );
      if (a.op === 'lore' && d === principal)
        invariant(
          [...loss, ...victory].some((s) => s.actions.includes(a)),
          'Sapienza principale fuori dal termine fonte.',
        );
    }
  }
}
