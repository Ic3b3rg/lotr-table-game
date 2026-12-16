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

function step(index: number, actions: Step[], next: number | Record<string, number> = {}) {
  return {
    index,
    transitions: typeof next === 'number' ? { FINISHED: next } : next,
    actions: actions.map((a, n) => ({
      ...a,
      index: n,
      origin: { load: 'hash-match-positional', type: a.op, parameterHash: digest(a) },
    })),
  };
}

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

export function innPack(cap: Inn, base: ScenarioPack, archived: Scenario) {
  const o = cap.instructions[0],
    story = cap.story,
    next = story.next,
    previous = archived.pack.manifest.failure;
  invariant(
    o?.op === 'investigation' && previous?.next.id === 4,
    'Destinazione della compagnia assente.',
  );
  const guests = story.guests.map((_, n) => guestDefinition(cap, n, o.informant));
  const principal = ScenarioDefinitionSchema.parse({
    source: cap.target.principal,
    initial: 0,
    handlers: { ADVENTURE_END_VICTORY: 19, ADVENTURE_END_FAILURE: 20 },
    variables: [],
    states: [
      step(0, []),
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
  const prefabs = guests.map((d) => {
    const lead = cap.instructions.find((i) => i.op === 'lead' && i.handler === d.source);
    invariant(lead?.op === 'lead', 'Ospite senza segnalino.');
    return {
      source: lead.node,
      nodeSource: lead.node,
      modelSource: cap.target.model,
      encounterId: 0,
      nodeType: 'person',
      fsmSource: d.source,
      initializationHash: digest(lead),
      closureHash: digest(d),
      inspection: text(lead.text),
      capabilities: ['investigation'],
    };
  });
  return ScenarioPackSchema.parse({
    ...base,
    globals: [{ name: story.won, type: 'bool', value: false }],
    definitions: [principal, ...guests],
    manifest: {
      ...base.manifest,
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
}

export function seatGuests(sc: Scenario, cap: Inn) {
  const board = verifiedBattleBoard(cap);
  const layout = board.compiled.layouts.find((l) => l.id === board.compiled.selectedAlternative)!;
  for (const p of sc.pack.manifest.prefabs) {
    const lead = cap.instructions.find((i) => i.op === 'lead' && i.handler === p.fsmSource);
    invariant(lead?.op === 'lead', 'Ospite senza posto.');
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
    cap?.version === 'source-camp-departure-A4-v1' && sc.battle && !sc.enemies?.attempts.length,
    'Rissa non disponibile.',
  );
  const board = verifiedBattleBoard(cap),
    layout = board.compiled.layouts.find((l) => l.id === board.compiled.selectedAlternative)!;
  const entropy = digest({ stream: 'inn-spawn-v1', entropy: state.physical!.entropy });
  const deployment = generateBattleDeployment(cap, state.preparation!.heroes.length, entropy, {
    id: 'inn',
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
    cursor: 0,
    inPlay: [],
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
    groups: deployment.groups,
    attempts: deployment.attempts,
  };
  for (const group of sc.enemies.groups) group.placed = true;
  for (const i of sc.instances) if (i.kind === 'encounter') i.visible = false;
  sc.battle.placements = sc.battle.placements.filter((p) => !['person', 'search'].includes(p.kind));
  for (const p of layout.placements)
    if (p.kind === 'threat') sc.battle.placements.push({ kind: 'threat', anchor: p.id });
  sc.objective = { id: 1, text: text(cap.story.objective) };
}
