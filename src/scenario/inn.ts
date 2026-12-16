import { step } from './scenario-step';
import { FifthDepartureSchema } from '../shared/camp-departure';
import { validateCampCapability } from './camp-capability';
import { validateCampItemsCapability } from './camp-items-capability';
import { validateCampPreparationCapability } from './camp-preparation-capability';
import type { BattleDeparture } from '../shared/camp-departure';
import {
  ScenarioDefinitionSchema,
  ScenarioPackSchema,
  type ScenarioPack,
  type Scenario,
  type ScenarioAction,
} from '../shared/scenario';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import { compileSourceText as text } from './text';
import { verifiedBattleBoard } from './battle-combat';
import { generateBattleDeployment } from './battle-deployment';
import type { State } from '../server/state';

type Inn = Extract<BattleDeparture, { version: 'source-camp-departure-A4-v1' }>;
type Step<T = ScenarioAction> = T extends ScenarioAction ? Omit<T, 'index' | 'origin'> : never;
const local = (name: string) => ({ scope: 'local' as const, name });
const globalRef = (name: string) => ({ scope: 'global' as const, name });
const literal = (value: number) => ({ kind: 'literal' as const, value });
const message = (line: string): Step => ({
  op: 'message',
  mode: 'ordinary',
  text: text(line),
  ignoreLog: false,
});
const increase = (value: number): Step => ({
  op: 'addInt',
  target: globalRef('battleThreat'),
  value: literal(value),
});
const disable = (name: string): Step => ({ op: 'set', target: local(name), value: false });

// Each answer is selected by the same secret draw. Asking costs one action even on failure.
const witnesses = [
  [1, 0, 2, 0, 2, 1],
  [0, 1, 2, 1, 2, 0],
  [2, 1, 0, 1, 0, 2],
] as const;
function guestDefinition(cap: Inn, n: number, secret: string) {
  const story = cap.story,
    g = story.guests[n]!;
  const ask = (event: string, line: string) => ({
    event,
    label: text(line),
    requirement: local(event),
    cost: 'interact' as const,
  });
  const identify = (events: readonly number[]): Step => ({
    op: 'switchInt',
    value: { kind: 'variable', ref: globalRef(secret) },
    cases: events.map((event, v) => ({ equals: literal(v), event: String(event) })),
  });
  return ScenarioDefinitionSchema.parse({
    source: g.handler,
    initial: 1,
    handlers: {},
    variables: ['chat', 'injury', 'others'].map((name) => ({ name, type: 'bool', value: true })),
    states: [
      step(1, [], { 'NODE CLICKED': 0 }),
      step(
        0,
        [
          {
            op: 'choice',
            text: text(g.prompt),
            options: [
              ask('chat', g.smallTalk),
              ask('injury', g.question),
              ask('others', story.others),
              { event: 'accuse', label: text(story.accuse), cost: 'interact' },
            ],
            cancel: null,
          },
        ],
        { chat: 5, injury: 10, others: 11, accuse: 16 },
      ),
      step(2, [{ op: 'release' }], 1),
      step(5, [disable('chat'), message(g.reply), increase(-3)], 2),
      step(
        10,
        [
          disable('injury'),
          {
            op: 'sourceTest',
            text: text(g.test),
            stat: (['wit', 'wisdom', 'might'] as const)[n]!,
            target: 2,
            passEvent: 'pass',
            failEvent: 'fail',
          },
        ],
        { pass: 3, fail: 9 },
      ),
      step(3, [{ op: 'broadcast', event: 'B3_ELF_INJURY' }, message(g.pass)], 2),
      step(9, [message(g.fail), increase(5)], 2),
      step(
        11,
        [
          disable('others'),
          {
            op: 'sourceTest',
            text: text(story.otherTest),
            stat: 'spirit',
            target: 3,
            passEvent: 'pass',
            failEvent: 'fail',
          },
        ],
        { pass: 12, fail: 6 },
      ),
      step(6, [increase(5), message(story.otherFail)], 12),
      step(12, [identify(witnesses[n]!)], { 0: 15, 1: 13, 2: 14 }),
      ...g.statements.map((s, i) => step([15, 13, 14][i]!, [message(s)], 2)),
      step(16, [identify(witnesses[n]!.map((_, v) => Number(Math.floor(v / 2) === 2 - n)))], {
        0: 19,
        1: 18,
      }),
      step(18, [{ op: 'endGame', success: true }, { op: 'stop' }]),
      step(19, [message(story.mistaken)], 23),
      step(23, [{ op: 'broadcast', event: 'B3_BAR_BRAWL' }, message(story.fire)], 22),
      step(22, [{ op: 'release' }, { op: 'stop' }]),
    ],
  });
}

function keeperDefinition(cap: Inn, source: string, bonus: boolean) {
  const k = cap.story.keeper;
  const options = ['food', 'guests', 'room', ...(bonus ? ['flirt'] : [])];
  const test = (stat: 'wit' | 'spirit', target: number, line: string): Step => ({
    op: 'sourceTest',
    stat,
    target,
    text: text(line),
    passEvent: 'pass',
    failEvent: 'fail',
  });
  return ScenarioDefinitionSchema.parse({
    source,
    initial: 1,
    handlers: {},
    variables: [
      ...options.map((name) => ({ name, type: 'bool', value: true })),
      { name: 'talk', type: 'int', value: 0 },
    ],
    states: [
      step(1, [], { 'NODE CLICKED': 0 }),
      step(
        0,
        [
          {
            op: 'choice',
            text: text(k.prompt),
            options: options.map((event, i) => ({
              event,
              label: text(k.options[i]!),
              requirement: local(event),
              cost: 'interact',
            })),
            cancel: null,
          },
        ],
        { food: 4, guests: 14, room: 13, flirt: 8 },
      ),
      step(4, [disable('food'), message(k.food)], 2),
      step(14, [disable('guests'), test('wit', 3, k.guests)], { pass: 6, fail: 7 }),
      step(6, [message(k.guestsPass)], 2),
      step(7, [increase(5), message(k.guestsFail)], 2),
      step(13, [disable('room'), test('spirit', 1, k.room)], { pass: 3, fail: 12 }),
      step(3, [message(k.roomPass)], 2),
      step(12, [message(k.roomFail), increase(5)], 2),
      ...(bonus
        ? [
            step(
              8,
              [
                disable('flirt'),
                message(k.flirt),
                increase(-3),
                { op: 'set', target: globalRef('innFriendly'), value: true },
              ],
              2,
            ),
          ]
        : []),
      step(2, [{ op: 'addInt', target: local('talk'), value: literal(1) }, { op: 'release' }], 19),
      step(
        19,
        [{ op: 'branchBool', ref: globalRef('innFriendly'), trueEvent: 'yes', falseEvent: 'no' }],
        { yes: 1, no: 15 },
      ),
      step(
        15,
        [
          {
            op: 'switchInt',
            value: { kind: 'variable', ref: local('talk') },
            cases: [{ equals: literal(2), event: 'friends' }],
          },
        ],
        { friends: 16, FINISHED: 1 },
      ),
      step(
        16,
        [{ op: 'set', target: globalRef('innFriendly'), value: true }, message(k.friendly)],
        2,
      ),
    ],
  });
}

function searchDefinition(cap: Inn, source: string, n: number) {
  const x = cap.story.searches[n]!,
    k = cap.story.keeper,
    opening = cap.instructions[0]!;
  invariant(opening.op === 'investigation', 'Indagine assente.');
  const select = (name: string, values: number[]): Step => ({
    op: 'switchInt',
    value: { kind: 'variable', ref: globalRef(name) },
    cases: values.map((v) => ({ equals: literal(v), event: 'match' })),
  });
  const route = [2, 1, 2, 0][n]!;
  const cat = n === 1,
    books = n === 2;
  const normal: Step[] = [
    ...(books ? [{ op: 'lore' as const, amount: 1 }] : []),
    message(x.normal),
    ...(n === 3 ? [increase(-3)] : []),
  ];
  return ScenarioDefinitionSchema.parse({
    source,
    initial: 1,
    handlers: {},
    variables: [],
    states: [
      step(1, [], { 'NODE CLICKED': books ? 7 : 0 }),
      ...(books
        ? [
            step(
              7,
              [
                {
                  op: 'branchBool',
                  ref: globalRef('innFriendly'),
                  trueEvent: 'yes',
                  falseEvent: 'no',
                },
              ],
              { yes: 0, no: 8 },
            ),
            step(8, [message(k.booksLocked)], 1),
          ]
        : []),
      step(
        0,
        [
          {
            op: 'confirm',
            text: text(x.prompt),
            label: text(x.label),
            cancelLabel: text('Annulla'),
            confirmEvent: 'CONFIRM',
            cancelEvent: 'CANCEL',
          },
        ],
        { CONFIRM: cat ? 10 : 5, CANCEL: 1 },
      ),
      ...(cat
        ? [
            step(
              10,
              [
                {
                  op: 'sourceTest',
                  text: text(k.catTest),
                  stat: 'wit',
                  target: 2,
                  passEvent: 'pass',
                  failEvent: 'fail',
                },
              ],
              { pass: 5, fail: 11 },
            ),
            step(11, [message(k.catFail), { op: 'release' }], 1),
          ]
        : []),
      step(5, [select(opening.informant, n === 0 ? [1, 4] : [3, 5])], { match: 6, FINISHED: 3 }),
      step(6, [select(opening.route, [route])], { match: 2, FINISHED: 3 }),
      step(3, normal, 4),
      step(2, [message(x.clue)], 9),
      step(
        9,
        [...(n === 0 ? [message(k.poison)] : []), { op: 'broadcast', event: 'B3_ELF_ESCAPE' }],
        4,
      ),
      step(4, [{ op: 'hideNode' }, { op: 'release' }, { op: 'stop' }]),
    ],
  });
}

function fireDefinition(cap: Inn, source: string, heroes: number) {
  const x = cap.story.extinguish;
  return ScenarioDefinitionSchema.parse({
    source,
    initial: 1,
    variables: [],
    handlers: {},
    states: [
      step(1, [], { 'NODE CLICKED': 0 }),
      step(
        0,
        [
          {
            op: 'confirm',
            text: text(x.prompt),
            label: text(x.label),
            cancelLabel: text('Annulla'),
            confirmEvent: 'CONFIRM',
            cancelEvent: 'CANCEL',
          },
        ],
        { CONFIRM: 2, CANCEL: 1 },
      ),
      step(
        2,
        [
          {
            op: 'sourceTest',
            text: text(x.test),
            stat: 'agility',
            target: Math.min(4, heroes),
            passEvent: 'pass',
            failEvent: 'fail',
          },
        ],
        { pass: 3, fail: 4 },
      ),
      step(4, [message(x.fail), { op: 'release' }], 1),
      step(
        3,
        [
          message(x.pass),
          { op: 'addInt', target: globalRef('innFires'), value: literal(-1) },
          { op: 'hideNode' },
        ],
        9,
      ),
      step(
        9,
        [
          {
            op: 'switchInt',
            value: { kind: 'variable', ref: globalRef('innFires') },
            cases: [{ equals: literal(0), event: 'last' }],
          },
        ],
        { last: 10, FINISHED: 8 },
      ),
      step(8, [{ op: 'release' }, { op: 'stop' }]),
      step(10, [{ op: 'endGame', success: true }, { op: 'stop' }]),
    ],
  });
}

export function innPack(cap: Inn, base: ScenarioPack, archived: Scenario, heroes: number) {
  const o = cap.instructions[0],
    story = cap.story,
    next = story.next,
    previous = archived.pack.manifest.failure;
  invariant(
    o?.op === 'investigation' && previous?.next.id === 4,
    'Destinazione della compagnia assente.',
  );
  const guests = story.guests.map((_, n) => guestDefinition(cap, n, o.informant));
  const leads = cap.instructions.filter((i) => i.op === 'lead');
  const previousWin = cap.instructions.find((i) => i.op === 'previous-victory')!;
  const bonus = archived.globals[previousWin.binding] === true;
  const searches = leads
    .filter((l) => l.kind === 'search')
    .map((l, n) => searchDefinition(cap, l.handler, n));
  const keeper = keeperDefinition(cap, leads[1]!.handler, bonus);
  const visitors = [...guests, keeper, ...searches];
  const fires = story.fires.map((f) => fireDefinition(cap, f.handler, heroes));
  const principal = ScenarioDefinitionSchema.parse({
    source: cap.target.principal,
    initial: 0,
    handlers: { INN_FIRE_VICTORY: 23, ADVENTURE_END_VICTORY: 19, ADVENTURE_END_FAILURE: 20 },
    variables: [],
    states: [
      step(0, []),
      step(
        23,
        [
          { op: 'set', target: globalRef(story.won), value: true },
          { op: 'awardXP', amount: 4 },
          message(story.partial),
          { op: 'lore', amount: 1 },
        ],
        21,
      ),
      step(
        19,
        [
          { op: 'set', target: globalRef(story.won), value: true },
          { op: 'awardXP', amount: 4 },
          message(story.victory[0]),
          { op: 'lore', amount: 3 },
        ],
        27,
      ),
      step(27, [message(story.victory[1])], 21),
      step(
        20,
        [
          message(story.defeat),
          { op: 'set', target: globalRef(story.won), value: false },
          { op: 'awardXP', amount: 3 },
          { op: 'lore', amount: 1 },
        ],
        21,
      ),
      step(21, [{ op: 'nextAdventure', id: 5, source: next.source }, { op: 'proceed' }], 22),
      step(22, [{ op: 'stop' }]),
    ],
  });
  const prefabs = visitors.map((d) => {
    const lead = cap.instructions.find((i) => i.op === 'lead' && i.handler === d.source);
    invariant(lead?.op === 'lead', 'Ospite senza segnalino.');
    return {
      source: lead.node,
      nodeSource: lead.node,
      modelSource: cap.target.model,
      encounterId: 0,
      nodeType: lead.kind as ScenarioPack['manifest']['prefabs'][number]['nodeType'],
      fsmSource: d.source,
      initializationHash: digest(lead),
      closureHash: digest(d),
      inspection: text(d === searches[2] ? story.keeper.booksLocked : lead.text),
      capabilities: ['investigation'],
    };
  });
  for (const [index, d] of fires.entries()) {
    const fire = story.fires[index]!;
    prefabs.push({
      source: fire.node,
      nodeSource: fire.node,
      modelSource: cap.target.model,
      encounterId: 0,
      nodeType: 'threat',
      fsmSource: d.source,
      initializationHash: digest(fire),
      closureHash: digest(d),
      inspection: text(story.extinguish.prompt),
      capabilities: ['investigation'],
    });
  }
  const pack = ScenarioPackSchema.parse({
    ...base,
    globals: [
      { name: story.won, type: 'bool', value: false },
      { name: 'innFriendly', type: 'bool', value: false },
      { name: 'innFires', type: 'int', value: 0 },
      { name: 'innRound', type: 'int', value: 1 },
      { name: 'innDark', type: 'bool', value: false },
      { name: 'innDarkOverride', type: 'string', value: '' },
    ],
    definitions: [principal, ...visitors, ...fires],
    manifest: {
      ...base.manifest,
      combat: archived.pack.manifest.combat,
      rounds: {
        ...archived.pack.manifest.rounds!,
        version: 'source-battle-rounds-v1',
        evidenceHash: cap.evidenceHash,
        projectionFingerprint: cap.boardFingerprint,
        configuration: {
          difficulty: 'normal',
          mapType: 'battle',
          disableDarkness: false,
          initialEnemyGroups: [],
        },
        bindings: {
          round: 'innRound',
          threat: 'battleThreat',
          darkness: 'innDark',
          darknessOverride: 'innDarkOverride',
        },
        threat: { perHero: 2, perToken: 1, perUnexploredTile: 0, limit: 55 },
        darkness: { ...archived.pack.manifest.rounds!.darkness, spaces: [], tokenPrefabs: [] },
      },
      prefabs,
      playablePrefabs: prefabs.map((p) => p.source),
      failure: {
        ...previous,
        evidenceHash: cap.evidenceHash,
        next: {
          ...next,
          id: 5,
          type: 'journey',
          name: text(next.name),
          location: text(next.location),
          story: text(next.story),
          restArea: 0,
        },
      },
    },
  });
  if (cap.carryCamp) {
    // Reuse the company's verified catalogs. Only their link to the current
    // conclusion changes. Earlier saves must rebuild the exact old pack.
    const { campSkills, campItems, campPreparation } = archived.pack.manifest;
    invariant(
      campSkills &&
        campItems &&
        campPreparation &&
        digest(campPreparation) === cap.preparationHash &&
        campPreparation.catalogFingerprint === cap.catalogHash,
      'Mancano i materiali del campo precedente.',
    );
    const failureFingerprint = digest(pack.manifest.failure);
    pack.manifest.campSkills = { ...campSkills, failureFingerprint };
    pack.manifest.campItems = { ...campItems, failureFingerprint };
    pack.manifest.campPreparation = {
      ...campPreparation,
      skillsFingerprint: digest(pack.manifest.campSkills),
      itemsFingerprint: digest(pack.manifest.campItems),
    };
    if (cap.fifth) {
      const {
        catalogHash,
        ownedProductIds,
        deckCatalog,
        campaignSkills,
        fronts,
        frontsFingerprint,
        windows,
        quantities,
        fifth,
      } = cap;
      pack.manifest.campDeparture = FifthDepartureSchema.parse({
        version: 'source-camp-departure-A5-v1',
        catalogHash,
        ownedProductIds,
        deckCatalog,
        campaignSkills,
        fronts,
        frontsFingerprint,
        windows,
        quantities,
        fifth,
        evidenceHash: fifth.evidenceHash,
        preparationHash: digest(pack.manifest.campPreparation),
        target: { id: 5, model: next.source, principal: fifth.principal, name: next.name },
        heroIds: archived.journeyStartup!.campaign.ownership.heroes.map((h) => h.heroId),
      });
    }
    validateCampCapability(pack);
    validateCampItemsCapability(pack);
    validateCampPreparationCapability(pack);
  }
  return pack;
}

export function seatGuests(sc: Scenario, cap: Inn, fires = false) {
  const board = verifiedBattleBoard(cap);
  const layout = board.compiled.layouts.find((l) => l.id === board.compiled.selectedAlternative)!;
  for (const p of sc.pack.manifest.prefabs) {
    if ((p.nodeType === 'threat') !== fires) continue;
    const lead = fires
      ? cap.story.fires.find((f) => f.handler === p.fsmSource)
      : cap.instructions.filter((i) => i.op === 'lead').find((i) => i.handler === p.fsmSource);
    invariant(lead, 'Segnalino senza posto.');
    const d = sc.pack.definitions.find((d) => d.source === p.fsmSource)!;
    sc.instances.push({
      id: lead.anchor,
      kind: 'encounter',
      definition: d.source,
      prefab: p.source,
      spaceId: layout.placements.find((p) => p.id === lead.anchor)!.cell!,
      variables: Object.fromEntries(d.variables.map((v) => [v.name, v.value])),
      state: d.initial,
      entry: 0,
      started: [],
      completed: [],
      visible: true,
      stopped: false,
      settled: true,
      processing: 0,
    });
  }
}

export function startBrawl(state: State) {
  const sc = state.scenario!,
    cap = sc.pack.manifest.battleStartup;
  invariant(
    cap?.version === 'source-camp-departure-A4-v1' && sc.battle && sc.battle.placements.length > 0,
    'Rissa non disponibile.',
  );
  const board = verifiedBattleBoard(cap),
    layout = board.compiled.layouts.find((l) => l.id === board.compiled.selectedAlternative)!;
  const repeat = sc.objective?.id === 1;
  const entropy = digest({ stream: 'inn-spawn-v1', entropy: state.physical!.entropy });
  const deployment = generateBattleDeployment(cap, state.preparation!.heroes.length, entropy, {
    id: repeat ? 'inn-reinforcements' : 'inn',
    source: cap.deployment,
    points: layout.spawnOrder.map((anchor, n) => {
      const p = layout.placements.find((p) => p.id === anchor)!;
      const restricted = n === 1 || n === 4;
      return {
        anchor,
        position: p.position,
        cell: p.cell!,
        perHero: 6,
        filter: {
          MustHaveAny: restricted ? 1 : 0,
          MustHaveAll: 0,
          ExcludeIfAny: restricted ? 0 : 136,
        },
      };
    }),
    enemyPoints: 4,
    cursor: sc.enemies!.cursor,
    inPlay: sc.enemies!.groups.filter((g) => g.placed && g.figures.length > 0),
    reserved: cap.reserved,
    reservedEliteBanners: cap.reservedEliteBanners,
    banners: {
      normal: cap.deployment.mechanics.normalBanners,
      elite: cap.deployment.mechanics.eliteBanners.slice(0, 6 - cap.reservedEliteBanners),
    },
  });
  sc.enemies = {
    entropy,
    cursor: deployment.cursor,
    groups: [...sc.enemies!.groups, ...deployment.groups],
    attempts: [...sc.enemies!.attempts, ...deployment.attempts],
  };
  for (const group of deployment.groups) group.placed = true;
  if (repeat) return;
  sc.globals.innFires = 5;
  for (const i of sc.instances) if (i.kind === 'encounter') i.visible = false;
  sc.battle.placements = sc.battle.placements.filter((p) => !['person', 'search'].includes(p.kind));
  for (const p of layout.placements)
    if (p.kind === 'threat') sc.battle.placements.push({ kind: 'threat', anchor: p.id });
  seatGuests(sc, cap, true);
  sc.objective = { id: 1, text: text(cap.story.objective) };
}
