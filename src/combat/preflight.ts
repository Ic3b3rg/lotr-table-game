import { fifthGroupLogic } from '../scenario/fifth-opening';
import { battleLogicGroup, battleCallbackProblems } from '../scenario/battle-phase-runtime';
import type { State } from '../server/state';
import type { DeployedGroup } from '../shared/deployment';
import type { CombatClosure } from './compiler';
import { preflightGroupDependencies, effectiveGroup, reachableBoonKinds } from './group';
import {
  nearestThreatSteps,
  groupInRange,
  activationDistance,
  activationTargets,
} from './movement';
import { explorationProblem } from '../shared/exploration';
import { invariant } from '../map-freeze/validate';
import { firstCombatGroup, firstCombatCallbackProblems } from '../scenario/first-combat';
import { preflightBoonRequests } from '../physical-resolution/boon-stock';
import { battleCombat, battleCombatProblems } from '../scenario/battle-combat';
import { journeyMain } from '../scenario/journey-main';

/** Advisory maximum only. Negation, prevention and card returns are resolved before the actual draw. */
export function combatStockDemand(a: CombatClosure, groups: DeployedGroup[]) {
  const demand = { damage: 0, fear: 0 };
  for (const group of groups) {
    const { model, bonuses } = effectiveGroup(a, group);
    const size = group.figures.filter((f) => f.health > 0).length;
    for (const family of ['damage', 'fear'] as const) {
      const bonus = bonuses.reduce((n, b) => n + b[family], 0);
      const candidates = model.instructions.filter((i) => i.minimum <= size && i.maximum >= 1);
      demand[family] += Math.max(
        0,
        ...candidates.flatMap((i) =>
          i.damage
            .filter((row) => row.size <= size)
            .map(
              (row) =>
                row[family] +
                bonus +
                (i.addition?.effect.op === 'suffer' && i.addition.effect.family === family
                  ? i.addition.effect.amount
                  : 0),
            ),
        ),
      );
    }
  }
  return demand;
}

export function mainCombatStockProblems(state: State, demand: { damage: number; fear: number }) {
  if (!journeyMain(state)) return [];
  return (['damage', 'fear'] as const)
    .filter((family) => demand[family] > state.physical!.snapshot.decks[family].length)
    .map((family) => `main-finite-${family}-stock`);
}

/** Only a primary attack can execute its addition. Forced movement can change
 * reach and trigger provocations, so retain the broader closure in that case.
 * The selector always draws from the complete, unchanged population. */
export function shadowPrimaries(state: State, a: CombatClosure, groups: DeployedGroup[]) {
  const primaries = new Map<string, Set<string>>();
  for (const g of groups) {
    const { model, ranged } = effectiveGroup(a, g);
    const size = g.figures.filter((f) => f.health > 0).length;
    const reachable = model.instructions.filter(
      (i) =>
        i.minimum <= size &&
        size <= i.maximum &&
        activationTargets(state, g.spaceId, i.activation!, null, ranged ? 1 : 0).some(
          (t) => t.branch === 'primary',
        ),
    );
    // From the first possible forced move, even the moving group may
    // provoke. Earlier groups have already exhausted and cannot re-enter.
    if (reachable.some((i) => i.addition?.effect.op === 'move-pair-toward-threat')) break;
    primaries.set(g.id, new Set(reachable.map((i) => i.source)));
  }
  return primaries;
}

/** Finite mandatory closure, including ready groups reachable through forced moves. No pool is filtered. */
export function preflightCombatOperation(
  state: State,
  a: CombatClosure,
  first: DeployedGroup,
  heroId: string,
  cause: 'counterattack' | 'provocation' | 'activation',
  primary?: ReadonlySet<string>,
) {
  const battleProblems = battleCombatProblems(state, heroId, {
    attack: cause === 'counterattack',
    negation: false,
  });
  if (battleProblems.includes('battle-mandatory-physical-terminal')) return battleProblems;
  if (cause === 'counterattack') {
    // A hero can defeat this target even when it cannot answer the attack.
    if (battleLogicGroup(state, first))
      battleProblems.push(...battleCallbackProblems(state, first));
    const effect = effectiveGroup(a, first);
    if ((!effect.elite && first.exhausted) || !groupInRange(state, heroId, first, effect.ranged))
      return battleProblems;
  }
  const sc = state.scenario!,
    groups = sc.enemies!.groups.filter((g) => g.placed && g.figures.some((f) => f.health > 0));
  if (firstCombatGroup(state, first) && !groups.some((g) => g.id === first.id))
    groups.unshift(first);
  const heroSpace = sc.spaceBindings.find(
    (b) => b.id === state.journey!.heroes.find((h) => h.heroId === heroId)!.spaceId,
  )!.sourceId;
  const triggered = new Set([first.id]),
    heroSpaces = new Set([heroSpace]);
  const positions = new Map(groups.map((g) => [g.id, new Set([g.spaceId])]));
  const missing = new Set<string>(battleProblems);
  let changed = true,
    iterations = 0;
  while (changed) {
    invariant(++iterations < 10000, 'Chiusura movimento non finita.');
    changed = false;
    let moves = false;
    for (const g of groups.filter((g) => triggered.has(g.id))) {
      for (const dep of preflightGroupDependencies(
        a,
        g,
        {
          boons: state.physical!.snapshot.resolution!.resources?.boons ?? [],
          quantities: null,
          artifact: state.physical?.boons,
          custody: state.physical?.snapshot.resolution?.resources?.boonCustody,
          heroIds: [heroId],
        },
        g.id === first.id && cause === 'activation' ? primary : undefined,
      ))
        missing.add(dep);
      if (g.logic && !fifthGroupLogic(state, g)) {
        if (!(firstCombatGroup(state, g) || battleLogicGroup(state, g)))
          missing.add('scenario-combat-continuation');
        else
          for (const problem of battleLogicGroup(state, g)
            ? battleCallbackProblems(state, g)
            : firstCombatCallbackProblems(state))
            missing.add(problem);
      }
      const model = a.compiled.models.find((m) => m.source === g.source)!;
      const size = g.figures.filter((f) => f.health > 0).length;
      const canMove =
        !(cause === 'activation' && primary && g.id === first.id) &&
        model.instructions.some(
          (i) =>
            i.minimum <= size &&
            i.maximum >= 1 &&
            i.addition?.effect.op === 'move-pair-toward-threat',
        );
      if (!canMove) continue;
      moves = true;
      const spaces = positions.get(g.id)!;
      for (const from of [...spaces])
        for (const to of nearestThreatSteps(state, from))
          if (!spaces.has(to.destination)) {
            spaces.add(to.destination);
            changed = true;
          }
    }
    if (moves)
      for (const from of [...heroSpaces])
        for (const to of nearestThreatSteps(state, from)) {
          if (!heroSpaces.has(to.destination)) {
            heroSpaces.add(to.destination);
            changed = true;
          }
          if (!battleCombat(state)) {
            invariant(state.mapGeneration?.status === 'frozen', 'Chiusura senza mappa.');
            const space = state.mapGeneration.projection.spaces.find(
              (s) => s.id === to.destination,
            )!;
            if (
              !sc.tiles.find((t) => t.source === space.tileSource)!.explored &&
              explorationProblem(sc, state.mapGeneration.projection, space.tileSource)
            )
              missing.add('forced-exploration');
          }
        }
    for (const g of groups) {
      if (
        !moves ||
        g.exhausted ||
        (cause === 'counterattack' && g.id === first.id) ||
        triggered.has(g.id)
      )
        continue;
      const provokes = [...positions.get(g.id)!].some((p) => heroSpaces.has(p));
      const effect = effectiveGroup(a, g),
        size = g.figures.filter((f) => f.health > 0).length;
      // A forced hero step can enable a later primary without provoking that
      // group. Include its complete attack closure before the phase begins.
      const laterActivation =
        cause === 'activation' &&
        groups.indexOf(g) > groups.indexOf(first) &&
        [...positions.get(g.id)!].some((from) =>
          [...heroSpaces].some((to) => {
            const distance = activationDistance(state, from, to);
            return (
              distance !== undefined &&
              effect.model.instructions.some(
                (i) =>
                  i.minimum <= size &&
                  i.maximum >= 1 &&
                  distance <= i.activation!.movement + (effect.ranged ? 1 : 0),
              )
            );
          }),
        );
      if (provokes || laterActivation) {
        triggered.add(g.id);
        changed = true;
      }
    }
  }
  for (const problem of battleCombatProblems(state, heroId, {
    attack: false,
    negation: true,
    spaces: heroSpaces,
  }))
    missing.add(problem);
  if (state.physical?.boons) {
    const requests = groups
      .filter((g) => triggered.has(g.id))
      .flatMap((g) => {
        const kinds = reachableBoonKinds(
          a,
          g,
          g.id === first.id && cause === 'activation' ? primary : undefined,
        );
        return kinds.length ? [{ heroes: [heroId], kinds }] : [];
      });
    for (const dep of preflightBoonRequests(
      state.physical.boons,
      state.physical.snapshot.resolution?.resources?.boonCustody ?? [],
      requests,
    ))
      missing.add(dep);
  }
  return [...missing];
}
