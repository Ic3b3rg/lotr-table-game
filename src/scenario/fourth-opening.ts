import { startBrawl } from './inn';
import type { PhysicalProgram } from '../shared/physical';
import { defeatedHeroes } from '../server/physical-defeat';
import type { State } from '../server/state';
import type { BattleMapArtifact } from '../battle-map';
import type { BattleDeparture } from '../shared/camp-departure';
import { invariant } from '../map-freeze/validate';

type FourthDeparture = Extract<BattleDeparture, { version: 'source-camp-departure-A4-v1' }>;

/** Every marker has one receiver. Two pits and five later threats are intentionally absent at setup. */
export function validateFourthOpening(s: FourthDeparture, board: BattleMapArtifact) {
  const steps = s.instructions;
  const order = [
    'investigation',
    'board',
    'heroes',
    'scout',
    'furnish',
    'furnish',
    'furnish',
    'furnish',
    'welcome',
    'message',
    'objective',
    'lead',
    'lead',
    'previous-victory',
    'lead',
    'lead',
    'lead',
    'lead',
    'lead',
    'lead',
    'message',
    'handoff',
  ];
  const first = steps[0];
  invariant(
    s.target.model === board.source.model.record &&
      first?.op === 'investigation' &&
      first.informant !== first.route &&
      new Set([first.threshold, first.warning, first.brawl]).size === 3 &&
      steps.length === order.length &&
      steps.every((step, n) => step.op === order[n]),
    'Allestimento della quarta avventura incompleto.',
  );
  const people = steps
    .filter((i) => i.op === 'lead')
    .filter((i) => i.kind === 'person')
    .slice(1);
  invariant(
    s.story.guests.every((g, n) => g.handler === people[n]?.handler) &&
      new Set([
        first.informant,
        first.route,
        s.story.won,
        'battleThreat',
        'battleThreshold',
        'battleLimit',
      ]).size === 6,
    'Identità degli ospiti o variabili della locanda non valide.',
  );
  const furniture = steps.filter((i) => i.op === 'furnish');
  const leads = steps.filter((i) => i.op === 'lead');
  invariant(
    furniture.map((i) => i.kinds.join(',')).join('|') ===
      'statue,bush,bush|wall,wall,wall,wall|table,table,table,fire|barrels,statue' &&
      furniture.every((i) => i.kinds.length === i.anchors.length) &&
      leads.map((i) => i.kind).join(',') ===
        'search,person,search,search,person,search,person,person' &&
      new Set(leads.map((i) => i.node)).size === 8 &&
      new Set(leads.map((i) => i.handler)).size === 8,
    'Terreni, persone o ricerche non corrispondenti alla quarta avventura.',
  );
  for (const layout of board.compiled.layouts) {
    invariant(
      layout.cells.length === 10 &&
        layout.geometricEdges.length === 19 &&
        layout.walkableEdges.length === 15 &&
        layout.walls.length === 4 &&
        layout.spawnOrder.length === 5 &&
        layout.placements.length === 34,
      'Tabellone della quarta avventura incompleto.',
    );
    const unused = new Map(layout.placements.map((p) => [p.id, p]));
    function use(id: string, kind: string) {
      const p = unused.get(id);
      invariant(
        p && p.kind === kind && (kind === 'wall' ? p.border : p.cell),
        'Posizione assente, duplicata o di tipo errato.',
      );
      unused.delete(id);
    }
    for (const i of steps) {
      if (i.op === 'heroes') use(i.anchor, 'hero');
      if (i.op === 'furnish')
        i.anchors.forEach((id, n) => use(id, i.kinds[n] === 'wall' ? 'wall' : 'terrain'));
      if (i.op === 'lead') use(i.anchor, 'search');
    }
    const remaining = [...unused.values()];
    const fires = s.story.fires;
    invariant(
      new Set(fires.map((f) => f.anchor)).size === 5 &&
        new Set(fires.map((f) => f.node)).size === 5 &&
        new Set([...fires, ...leads].map((f) => f.handler)).size === fires.length + leads.length &&
        fires.every((f) =>
          remaining.some((p) => p.kind === 'threat' && p.id === f.anchor && p.record === f.node),
        ),
      'Incendi senza corrispondenza univoca sulla mappa.',
    );
    invariant(
      remaining.filter((p) => p.kind === 'terrain').length === 2 &&
        remaining.filter((p) => p.kind === 'threat').length === 5 &&
        remaining.filter((p) => p.kind === 'spawn').length === 5,
      'Piazzamenti successivi della quarta avventura incompleti.',
    );
  }
}

export function investigation(state: State) {
  const cap = state.scenario?.pack.manifest.battleStartup;
  if (cap?.version !== 'source-camp-departure-A4-v1') return;
  const first = cap.instructions[0];
  invariant(first?.op === 'investigation', 'Indagine senza istruzioni.');
  return first;
}

export function investigationThreat(state: State) {
  const before = Number(state.scenario!.globals.battleThreat);
  const heroes = state.preparation!.heroes.length * 2;
  const tokens = state.scenario!.battle!.placements.filter((p) => p.kind === 'threat').length;
  return { before, after: before + heroes + tokens, heroes, tokens, delta: heroes + tokens };
}

export function resolveInvestigationThreat(
  state: State,
): Extract<PhysicalProgram, { profile: 'source-fronts-v1' }>['children'] {
  const first = investigation(state);
  if (!first) return [];
  const sc = state.scenario!,
    { after } = investigationThreat(state);

  sc.globals.battleThreat = after;
  const next = sc.threats[0]!;
  if (!next || after < next.threshold) return [];
  if (next.source === first.brawl) {
    startBrawl(state);
    sc.threats = [];
    sc.globals.battleThreshold = 55;
    return [];
  }
  const defeated = defeatedHeroes(state);
  const heroes = state.physical!.heroes.flatMap((h, n) => (defeated.includes(h.heroId) ? [] : [n]));
  invariant(heroes.length > 0, 'Nessun eroe attivo.');
  if (next.source === first.threshold) {
    sc.threats = [{ source: first.warning, threshold: 26 }];
    sc.globals.battleThreshold = 26;
    return [
      {
        kind: 'group-suffer',
        heroes,
        hero: heroes[0]!,
        family: 'fear',
        amount: sc.objective?.id === 1 ? 4 : 3,
        face: 'faceup',
        negate: 'spirit',
      },
    ];
  }
  invariant(next.source === first.warning, 'Soglia inattesa nella locanda.');
  sc.threats = [{ source: first.brawl, threshold: 34 }];
  sc.globals.battleThreshold = 34;
  return heroes.map((hero) => ({ kind: 'discard-one-boon', hero }));
}
