// Complete finite invented material. Source-shaped numbers and control flow,
// invented identities, prose, geometry, cards, stocks and complete histories.
import { action, state, text } from './scenario.mjs';
import { native } from './clue-progression.mjs';
import { hash } from './map-freeze.mjs';
import { certificates } from './exploration.mjs';
import { attachActivationSource } from './shadow-activations.mjs';
import { compileCombatClosure } from '../../dist/combat-library.mjs';

const global = (name) => ({ scope: 'global', name });
const local = (name) => ({ scope: 'local', name });
const variable = (ref) => ({ kind: 'variable', ref });
const literal = (value) => ({ kind: 'literal', value });
const say = (value) =>
  action(0, 'message', { mode: 'ordinary', text: text(value), ignoreLog: false });
const lore = (index, amount) => native(index, 'lore', 'FFG.JIME.Actions.AddLore', { amount });
const add = (index, ref, value) =>
  native(index, 'addInt', 'HutongGames.PlayMaker.Actions.IntAdd', {
    target: ref,
    value: literal(value),
  });
const branch = (ref, yes, no) => action(0, 'branchBool', { ref, trueEvent: yes, falseEvent: no });
const flip = (index, name) => action(index, 'flip', { target: local(name) });
const confirm = (label) =>
  native(0, 'confirm', 'FFG.JIME.Actions.DisplayMessageCancelConfirm', {
    text: text(label),
    label: text('Conferma'),
    cancelLabel: text('Annulla'),
    confirmEvent: 'CONFIRM',
    cancelEvent: 'CANCEL',
  });
const choice = (options) =>
  native(0, 'choice', 'FFG.JIME.Actions.DisplayMessageMultipleChoice', {
    text: text('Decidi come aiutare la raminga inventata.'),
    options: options.map(([event, label, requirement]) => ({
      event,
      label: text(label),
      cost: 'interact',
      ...(requirement ? { requirement } : {}),
    })),
    cancel: { event: 'CANCEL', label: text('Annulla') },
  });
const challenge = (stat, name, bounds, body) =>
  native(0, 'challenge', 'FFG.JIME.Actions.DisplayMessageChallenge', {
    stat,
    sum: local(name),
    bounds: bounds.map(([maximum, event]) => ({ maximum, event })),
    text: text(body),
  });
const remaining = 'mainRemaining',
  found = 'mainFound',
  won = 'mainWon';

export function resignJourneyMain(c) {
  const pack = c.startup.pack,
    cap = pack.manifest.journeyMain;
  c.startup.certificates = certificates(pack);
  for (const row of pack.manifest.followup.instances) {
    const d = pack.definitions.find((d) => d.source === row.definition);
    const certificate = c.startup.certificates.find((r) => r.source === row.definition);
    row.lifecycleHash = certificate.lifecycleHash;
    row.initializationHash = hash({
      definition: d.source,
      initial: d.initial,
      variables: d.variables,
      actions: d.states.find((s) => s.index === d.initial).actions,
    });
  }
  for (const p of pack.manifest.prefabs) {
    const d = pack.definitions.find((d) => d.source === p.fsmSource);
    const certificate = c.startup.certificates.find((r) => r.source === p.fsmSource);
    p.initializationHash = hash({
      definition: d.source,
      initial: d.initial,
      variables: d.variables,
      actions: d.states.find((s) => s.index === d.initial).actions,
    });
    p.closureHash = certificate.lifecycleHash;
  }
  cap.principalHash = hash(pack.definitions.find((d) => d.source === pack.principal));
  cap.roundsFingerprint = hash(pack.manifest.rounds);
  cap.failureFingerprint = hash(pack.manifest.failure ?? null);
  cap.combatFingerprint = pack.manifest.combat.fingerprint;
  cap.owners.forEach((owner) => {
    const p = pack.manifest.prefabs.find((p) => p.modelSource === owner.model);
    if (!p) return;
    const d = pack.definitions.find((d) => d.source === p.fsmSource);
    const cert = c.startup.certificates.find((r) => r.source === d.source);
    Object.assign(owner, {
      prefab: p.source,
      definition: d.source,
      node: p.nodeSource,
      definitionHash: hash(d),
      objectHash: cert.objectHash,
      lifecycleHash: cert.lifecycleHash,
      certificateHash: hash(cert),
    });
  });
  for (const [key, value] of Object.entries({
    rounds: pack.manifest.rounds,
    followup: pack.manifest.followup,
    failure: pack.manifest.failure,
    journeyMain: cap,
    campSkills: pack.manifest.campSkills,
    campItems: pack.manifest.campItems,
    campPreparation: pack.manifest.campPreparation,
    shadow: pack.manifest.combat.source.shadow,
  }))
    if (value === undefined) delete c.startup[`${key}Certificate`];
    else c.startup[`${key}Certificate`] = { instructionHash: hash(value) };
  c.generatorHash = hash(c.generator);
  pack.manifest.journeyStartup.generatorHash = c.generatorHash;
  c.startupHash = hash(c.startup);
  return c;
}

/** Attach before accepting A2 origin. No live State is ever edited. */
export function attachJourneyMain(departure) {
  const c = departure.continuation,
    pack = c.startup.pack;
  c.version = 'source-camp-departure-A3-v2';
  const principal = pack.definitions.find((d) => d.source === pack.principal);
  pack.globals.push(
    { name: remaining, type: 'int', value: 3 },
    { name: found, type: 'bool', value: false },
    { name: won, type: 'bool', value: false },
  );
  pack.manifest.journeyStartup.resetBindings.push(remaining, found, won);
  principal.variables.push({ name: 'adjacentSection', type: 'int', value: 0 });
  for (let n = 2; n <= 6; n++)
    principal.variables.push({ name: `section${n}`, type: 'int', value: n });
  Object.assign(principal.handlers, {
    A2_EGLANTINE_FOUND: 20,
    ADJACENT_TILE_EXPLORED: 40,
    ADVENTURE_END_VICTORY: 60,
    ADVENTURE_END_FAILURE: 70,
  });
  const spawn = (
    start,
    multiplier,
    sections,
    filter = { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 128 },
  ) => [
    native(start, 'multiplyInt', 'HutongGames.PlayMaker.Actions.IntOperator', {
      target: local('points'),
      left: variable(global('companyCount')),
      right: literal(multiplier),
    }),
    native(start + 1, 'spawnRandom', 'FFG.JIME.Actions.SpawnRandomEnemyGroups', {
      points: local('points'),
      text: text('Colloca i nemici della fonte inventata.'),
      excludeGameEnemyPoints: false,
      filter,
      sections,
    }),
  ];
  principal.states.push(
    state(20, [add(0, global(remaining), -1)], { FINISHED: 21 }),
    state(
      21,
      [
        native(0, 'switchInt', 'HutongGames.PlayMaker.Actions.IntSwitch', {
          value: variable(global(remaining)),
          cases: [0, 1, 2, 3].map((n) => ({ equals: literal(n), event: String(n) })),
        }),
      ],
      { 0: 26, 1: 27, 2: 22, 3: 25 },
    ),
    state(
      22,
      [
        native(0, 'set', 'HutongGames.PlayMaker.Actions.SetBoolValue', {
          target: global(found),
          value: true,
        }),
        { ...say('Il primo frutto inventato permette di tentare la cura.'), index: 1 },
      ],
      { FINISHED: 23 },
    ),
    state(
      23,
      [
        say('Ritornate dalla raminga inventata.'),
        action(1, 'objective', {
          id: 1,
          text: text('Preparate l’antidoto per la raminga inventata.'),
        }),
      ],
      { FINISHED: 24 },
    ),
    state(24, spawn(0, 10, [0], { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 0 }), {
      FINISHED: 25,
    }),
    state(25, [action(0, 'release')]),
    state(26, [say('Avete raccolto tutti i frutti inventati.')], { FINISHED: 25 }),
    state(27, [say('Avete raccolto un altro frutto inventato.')], { FINISHED: 25 }),
    state(
      40,
      [
        native(0, 'switchInt', 'HutongGames.PlayMaker.Actions.IntSwitch', {
          value: variable(local('adjacentSection')),
          cases: [2, 3, 4, 5, 6].map((n) => ({
            equals: variable(local(`section${n}`)),
            event: String(n),
          })),
        }),
        native(1, 'send', 'HutongGames.PlayMaker.Actions.SendEvent', {
          definition: principal.source,
          event: 'FINISHED',
        }),
      ],
      { 2: 42, 3: 43, 4: 44, 5: 45, 6: 46, FINISHED: 25 },
    ),
    ...[2, 3, 4, 5, 6].map((n) =>
      state(
        40 + n,
        [
          action(0, 'section', { sectionId: n, text: text('Rivela la sezione inventata {tile}.') }),
          native(1, 'set', 'HutongGames.PlayMaker.Actions.SetIntValue', {
            target: local(`section${n}`),
            value: -1,
          }),
        ],
        { FINISHED: n === 2 ? 48 : n === 6 ? 47 : 25 },
      ),
    ),
    state(
      47,
      [
        native(0, 'compareInt', 'HutongGames.PlayMaker.Actions.IntCompare', {
          left: variable(global('companyCount')),
          right: literal(3),
          equalEvent: 'SMALL',
          lessEvent: 'SMALL',
          greaterEvent: 'LARGE',
        }),
      ],
      { SMALL: 25, LARGE: 48 },
    ),
    state(48, spawn(0, 7, [1]), { FINISHED: 25 }),
    state(
      60,
      [
        native(0, 'set', 'HutongGames.PlayMaker.Actions.SetBoolValue', {
          target: global(won),
          value: true,
        }),
        native(1, 'awardXP', 'FFG.JIME.Actions.AwardXP', { amount: 4 }),
        { ...say('Vittoria della missione inventata.'), index: 2 },
      ],
      { FINISHED: 61 },
    ),
    state(61, [say('La raminga inventata vi aiuterà.')], { FINISHED: 62 }),
    state(62, [say('Proseguite verso la destinazione inventata.'), lore(1, 2)], { FINISHED: 63 }),
    state(
      63,
      [
        native(0, 'nextAdventure', 'FFG.JIME.Actions.SetNextAdventure', {
          source: 'example.assets:980',
          id: 4,
        }),
        native(1, 'proceed', 'FFG.JIME.Actions.ProceedToNextGame', {}),
      ],
      { FINISHED: 64 },
    ),
    state(64, [action(0, 'stop')]),
    state(70, [say('Il limite della missione inventata è stato raggiunto.')], { FINISHED: 71 }),
    state(
      71,
      [
        say('La missione inventata termina in sconfitta.'),
        native(1, 'set', 'HutongGames.PlayMaker.Actions.SetBoolValue', {
          target: global(won),
          value: false,
        }),
        native(2, 'awardXP', 'FFG.JIME.Actions.AwardXP', { amount: 3 }),
        lore(3, 1),
      ],
      { FINISHED: 63 },
    ),
  );
  const ranger = pack.definitions.find((d) => d.source === pack.manifest.prefabs[0].fsmSource);
  ranger.initial = 20;
  ranger.variables = [
    { name: 'Last Result', type: 'int', value: 0 },
    { name: 'Result', type: 'int', value: 0 },
    { name: 'ARROW', type: 'bool', value: true },
    { name: 'SUPPLIES', type: 'bool', value: true },
  ];
  ranger.handlers = { REVEALED: 0 };
  ranger.deferredHandlers = {};
  const options = [
    ['CONFIRM', 'Rimuovi la freccia · Agilità', local('ARROW')],
    ['FINISHED', 'Prendi le provviste', local('SUPPLIES')],
  ];
  ranger.states = [
    state(0, [say('Colloca la raminga inventata.')], { FINISHED: 1 }),
    state(1, [action(0, 'release')], { FINISHED: 21 }),
    state(2, [], { 'NODE CLICKED': 3 }),
    state(3, [branch(local('ARROW'), 'TRUE', 'FALSE')], { TRUE: 4, FALSE: 13 }),
    state(4, [branch(local('SUPPLIES'), 'TRUE', 'FALSE')], { TRUE: 5, FALSE: 6 }),
    state(5, [choice(options)], { CONFIRM: 27, FINISHED: 7, CANCEL: 2 }),
    state(6, [choice(options)], { CONFIRM: 27, FINISHED: 7, CANCEL: 2 }),
    state(
      7,
      [
        say('Le provviste inventate riducono la Minaccia.'),
        flip(1, 'SUPPLIES'),
        add(2, global('pressure'), -4),
        lore(3, 1),
      ],
      { FINISHED: 2 },
    ),
    state(8, [say('La freccia inventata resiste.')], { FINISHED: 2 }),
    state(9, [say('La freccia inventata è quasi rimossa.')], { FINISHED: 2 }),
    state(
      10,
      [
        add(0, global('pressure'), -4),
        { ...say('Hai rimosso la freccia inventata.'), index: 1 },
        flip(2, 'ARROW'),
      ],
      { FINISHED: 2 },
    ),
    state(11, [action(0, 'getTile', { target: global('rangerTile') })], { FINISHED: 32 }),
    state(12, [say('Raccogliete almeno un frutto inventato.')], { FINISHED: 2 }),
    state(13, [branch(local('SUPPLIES'), 'TRUE', 'FALSE')], { TRUE: 6, FALSE: 14 }),
    state(14, [branch(global(found), 'TRUE', 'FALSE')], { TRUE: 15, FALSE: 12 }),
    state(15, [choice([['CONFIRM', 'Prepara l’antidoto · Saggezza']])], { CONFIRM: 29, CANCEL: 2 }),
    state(16, [say('L’antidoto inventato funziona.'), lore(1, 1)], { FINISHED: 17 }),
    state(17, [native(0, 'endGame', 'FFG.JIME.Actions.EndGame', { success: true })], {
      FINISHED: 18,
    }),
    state(18, [action(0, 'hideNode'), action(1, 'stop')]),
    state(19, [say('Ritenta la cura inventata; i risultati si conservano.')], { FINISHED: 2 }),
    state(20, [native(0, 'delay', 'FFG.Common.Actions.Delay', { seconds: 0.5 })], { FINISHED: 11 }),
    state(21, [], { 'NODE CLICKED': 22 }),
    state(22, [confirm('Aiuta la raminga inventata.')], { CONFIRM: 24, CANCEL: 21 }),
    state(
      23,
      [action(0, 'section', { sectionId: 1, text: text('Rivela il sentiero inventato {tile}.') })],
      { FINISHED: 26 },
    ),
    state(24, [say('L’aiuto richiede tempo: Minaccia +4.'), add(1, global('pressure'), 4)], {
      FINISHED: 25,
    }),
    state(25, [say('La raminga inventata descrive i frutti.'), lore(1, 1)], { FINISHED: 23 }),
    state(
      26,
      [
        say('Cercate i frutti inventati.'),
        action(1, 'objective', {
          id: 2,
          text: text('Raccogliete un frutto per la cura inventata.'),
        }),
      ],
      { FINISHED: 32 },
    ),
    state(
      27,
      [
        challenge(
          'agility',
          'Result',
          [
            [0, '0'],
            [3, '1'],
            [4, '2'],
          ],
          'Rimuovi la freccia inventata: prova di Agilità.',
        ),
      ],
      { 0: 8, 1: 9, 2: 10 },
    ),
    state(
      28,
      [
        challenge(
          'wisdom',
          'Last Result',
          [
            [3, 'CANCEL'],
            [4, 'CONFIRM'],
          ],
          'Prova di Saggezza: +1 successo per ogni tuo frutto inventato.',
        ),
      ],
      { CANCEL: 19, CONFIRM: 16 },
    ),
    state(
      29,
      [
        native(0, 'switchInt', 'HutongGames.PlayMaker.Actions.IntSwitch', {
          value: variable(global(remaining)),
          cases: [0, 1, 2, 3].map((n) => ({ equals: literal(n), event: String(n) })),
        }),
      ],
      { 0: 31, 1: 30, 2: 28, 3: 28 },
    ),
    state(
      30,
      [
        challenge(
          'wisdom',
          'Last Result',
          [
            [2, 'CANCEL'],
            [3, 'CONFIRM'],
          ],
          'Prova di Saggezza: +1 successo per ogni tuo frutto inventato.',
        ),
      ],
      { CANCEL: 19, CONFIRM: 16 },
    ),
    state(
      31,
      [
        challenge(
          'wisdom',
          'Last Result',
          [
            [1, 'CANCEL'],
            [2, 'CONFIRM'],
          ],
          'Prova di Saggezza: +1 successo per ogni tuo frutto inventato.',
        ),
      ],
      { CANCEL: 19, CONFIRM: 16 },
    ),
    state(32, [action(0, 'release')], { FINISHED: 2 }),
  ];
  const resource = pack.definitions.find((d) => d.source === pack.manifest.prefabs[1].fsmSource);
  resource.handlers = { REVEALED: 0 };
  resource.deferredHandlers = {};
  resource.initial = 3;
  resource.variables = [];
  resource.states = [
    state(0, [say('Colloca la ricerca inventata.')], { FINISHED: 1 }),
    state(1, [action(0, 'release')], { FINISHED: 3 }),
    state(2, [], { 'NODE CLICKED': 4 }),
    state(3, [], { FINISHED: 2 }),
    state(4, [confirm('Raccogli il frutto inventato.')], { CONFIRM: 5, CANCEL: 2 }),
    state(5, [say('Ottieni un frutto inventato sulla tua carta eroe e 1 Sapienza.'), lore(1, 1)], {
      FINISHED: 6,
    }),
    state(
      6,
      [
        native(0, 'broadcast', 'HutongGames.PlayMaker.Actions.SendEventByName', {
          event: 'A2_EGLANTINE_FOUND',
        }),
      ],
      { FINISHED: 7 },
    ),
    state(7, [action(0, 'release'), action(1, 'hideNode')], { FINISHED: 3 }),
  ];
  pack.manifest.playablePrefabs = [...new Set(pack.manifest.prefabs.map((p) => p.source))];
  pack.manifest.prefabs.forEach((p, n) => {
    p.capabilities = ['journey-main'];
    p.nodeType = n ? 'search' : 'person';
    p.token3DType = n ? 2 : 7;
  });
  const template = 'example.assets:51000';
  pack.definitions.push({
    source: template,
    initial: 0,
    variables: [{ name: 'tile', type: 'int', value: -1 }],
    handlers: { 'NODE CLICKED': 2 },
    deferredHandlers: {},
    states: [
      state(0),
      state(1, [action(0, 'hideNode'), action(1, 'stop')]),
      state(2, [confirm('Esplora la tessera inventata.')], { CONFIRM: 3, CANCEL: 0 }),
      state(
        3,
        [
          action(0, 'getTile', { target: local('tile') }),
          action(1, 'explore', {
            tile: variable(local('tile')),
            noInspiration: false,
            skipIntro: false,
            skipOutro: false,
            skipAdjacentSectionEvent: false,
          }),
        ],
        { FINISHED: 1 },
      ),
    ],
  });
  pack.manifest.exploration = {
    version: 'source-exploration-v1',
    definition: template,
    tiles: c.generator.template.geometry.tiles.map((t) => ({
      source: t.source,
      intros: [text('Esplori una tessera inventata.')],
    })),
    inspiration: 1,
    outro: text('Rivela i segnalini inventati della tessera.'),
    adjacent: { event: 'ADJACENT_TILE_EXPLORED', variable: local('adjacentSection') },
    evidenceHash: hash('invented complete exploration'),
  };
  const failure = structuredClone(departure.combat.terminal.failure);
  Object.assign(failure, { event: 'ADVENTURE_END_FAILURE' });
  Object.assign(failure.next, {
    id: 4,
    source: 'example.assets:980',
    type: 'battle',
    restArea: 0,
    name: text('Quarta avventura inventata'),
    location: text('Terzo campo inventato'),
    story: text('Seguito inventato ancora indisponibile.'),
  });
  failure.partyBonus.requiredSkillId = 232;
  failure.partyBonus.amount = 2;
  pack.manifest.failure = failure;
  pack.manifest.campSkills = structuredClone(c.camp.skills);
  pack.manifest.campItems = structuredClone(c.camp.items);
  pack.manifest.campPreparation = structuredClone(c.camp.preparation);
  pack.manifest.campSkills.failureFingerprint = pack.manifest.campItems.failureFingerprint =
    hash(failure);
  pack.manifest.campPreparation.skillsFingerprint = hash(pack.manifest.campSkills);
  pack.manifest.campPreparation.itemsFingerprint = hash(pack.manifest.campItems);
  const follow = pack.manifest.followup;
  follow.instances = [];
  follow.thresholds = [];
  const thresholds = [20, 30, 40, 48];
  for (let n = 0; n < 4; n++) {
    const definition = `example.assets:${52000 + n}`,
      target = `example.assets:${53000 + n}`;
    const actions =
      n === 0
        ? [say('Primo evento di Minaccia inventato.')]
        : n === 2
          ? [say('Evento di Minaccia inventato per la compagnia.')]
          : spawn(0, 8, null, { MustHaveAny: 3, MustHaveAll: 0, ExcludeIfAny: 128 });
    const states = [
      state(0),
      state(1, actions, { FINISHED: n === 2 ? 4 : 2 }),
      state(
        2,
        n < 3
          ? [
              action(0, 'threat', {
                source: `example.assets:${53001 + n}`,
                threshold: thresholds[n + 1],
              }),
            ]
          : [],
        { FINISHED: 3 },
      ),
      state(3, [action(0, 'hideNode'), action(1, 'stop')]),
    ];
    if (n === 2)
      states.push(
        state(
          4,
          [
            action(0, 'release'),
            native(1, 'compareInt', 'HutongGames.PlayMaker.Actions.IntCompare', {
              left: variable(global('companyCount')),
              right: literal(3),
              equalEvent: 'SMALL',
              lessEvent: 'SMALL',
              greaterEvent: 'LARGE',
            }),
          ],
          { SMALL: 5, LARGE: 2 },
        ),
        state(5, spawn(0, 7, [1]), { FINISHED: 2 }),
      );
    pack.definitions.push({
      source: definition,
      initial: 0,
      variables: [{ name: 'points', type: 'int', value: 0 }],
      handlers: { INVENTED_THRESHOLD: 1 },
      deferredHandlers: {},
      states,
    });
    follow.instances.push({
      gameObject: `example.assets:${54000 + n}`,
      definition,
      kind: 'threat',
      hasNode: false,
      initializationHash: hash('pending'),
      lifecycleHash: hash('pending'),
    });
    follow.thresholds.push({ source: target, definition });
  }
  principal.states[1].actions[0].source = 'example.assets:53000';
  principal.states[1].actions[0].origin.parameterHash = hash({
    source: 'example.assets:53000',
    threshold: 20,
  });
  pack.definitions = pack.definitions.filter((d) => d.source !== 'example.assets:993');
  const combat = structuredClone(pack.manifest.combat.source);
  // Expanded company population plus ordinary Shadow needs its new prospective
  // combat form. Both earlier closure discriminators preserve their constraints.
  combat.format = 'combat-closure-A3-main-v1';
  attachActivationSource(
    combat,
    c.generator.template.geometry.tiles.map((t) => t.source),
  );
  Object.assign(combat.shadow.controller, pack.manifest.rounds.controller);
  pack.manifest.combat = compileCombatClosure(combat);
  pack.manifest.journeyMain = {
    version: 'source-journey-main-A3-v1',
    evidenceHash: hash('invented complete main certificate'),
    generatorHash: c.generatorHash,
    principalHash: hash(principal),
    roundsFingerprint: hash(pack.manifest.rounds),
    failureFingerprint: hash(failure),
    combatFingerprint: pack.manifest.combat.fingerprint,
    bindings: { remaining, found, won },
    events: { found: 'A2_EGLANTINE_FOUND', victory: 'ADVENTURE_END_VICTORY' },
    owners: [0, 2, 4, 6].map((section, n) => ({
      role: n ? 'resource' : 'ranger',
      section,
      model: c.generator.template.selection.sections[section].fixedEncounterSources[0],
      prefab: 'example.assets:1',
      definition: 'example.assets:1',
      node: 'example.assets:1',
      definitionHash: hash('pending'),
      objectHash: hash('pending'),
      lifecycleHash: hash('pending'),
      certificateHash: hash('pending'),
    })),
    harvest: { state: 5, action: 0 },
    antidote: [28, 30, 31],
    methods: { controller: structuredClone(pack.manifest.rounds.controller) },
  };
  return resignJourneyMain(c);
}
