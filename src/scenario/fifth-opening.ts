import type { State } from '../server/state';
import type { DeployedGroup } from '../shared/deployment';
import { startScepters } from './fifth-scepters';
import { assignGroupTokens, generateDeployment, scriptedGroup } from '../combat/deployment';
import { verifySourceDeployment, type DeploymentArtifact } from '../combat/deployment-compiler';
import { verifyCombatClosure, type CombatClosure } from '../combat/closure-compiler';
import { validateProjection, invariant } from '../map-freeze/validate';
import { digest } from '../map-freeze/hash';
import type { Projection } from '../shared/generated-map';
import { deploymentSpaces } from './deployment';

// The first two groups of placements precede the reveal of the heroes' tile.
// The captain is already in play when the ordinary groups spend their points.
export function fifthOpening(
  map: Projection,
  deployment: DeploymentArtifact,
  combat: CombatClosure,
  entropy: string,
  enemyPoints: number,
) {
  const projection = validateProjection(map);
  const { source, compiled, fingerprint } = verifySourceDeployment(deployment);
  const closure = verifyCombatClosure(combat);
  const { context } = projection;
  invariant(
    context.adventureId === 5 &&
      context.adventureSource === source.adventure &&
      closure.version === 'combat-closure-A5-v1' &&
      closure.source.deploymentFingerprint === fingerprint &&
      closure.source.projectionFingerprint === projection.fingerprint &&
      Number.isSafeInteger(enemyPoints) &&
      enemyPoints >= 0,
    'Partenza del quinto viaggio non collegata alla compagnia.',
  );
  const recipe = closure.source.scriptedGroups![0]!;
  const model = compiled.models.find((m) => m.source === recipe.model);
  const adventure = source.assets.find((a) => a.source === source.adventure)!.data;
  const reserve = adventure.StartingEnemyReserveList;
  invariant(
    model &&
      model.capacity > 0 &&
      adventure.ThreatLimit === 90 &&
      adventure.NumberReservedEliteBanners === 0 &&
      Array.isArray(reserve) &&
      reserve.length === 1,
    'Modello, soglia o riserva del quinto viaggio mancanti.',
  );
  const row = reserve[0] as {
    Enemy?: { m_FileID: number; m_PathID: number };
    Quantity?: number;
  } | null;
  const reservedSource = source.adventure.split(':')[0] + ':' + row?.Enemy?.m_PathID;
  invariant(
    row?.Quantity === 1 &&
      row.Enemy?.m_FileID === 0 &&
      compiled.models.some((m) => m.source === reservedSource && m.source !== recipe.model),
    'Riserva del quinto viaggio diversa dalla fonte.',
  );
  invariant(
    digest(closure.source.models) === digest(compiled.models.map((m) => m.source)),
    'Pool avversari incompleto.',
  );
  for (const a of source.assets.filter(
    (a) => a.cls === 'EnemyBonusModel' || compiled.models.some((m) => m.source === a.source),
  )) {
    invariant(
      digest(a) === digest(closure.source.assets.find((c) => c.source === a.source)),
      'Modello o bonus diverso dalla fonte.',
    );
  }
  const camps = projection.assignments.filter((a) => a.encounterId === 100800);
  const camp = camps[0],
    space = projection.spaces.find((s) => s.id === camp?.spaceId);
  invariant(
    camps.length === 1 &&
      camp &&
      space &&
      space.sectionId === 1 &&
      projection.sections[1]?.tiles.some(
        (t) => t.source === space.tileSource && t.code === '307A',
      ) &&
      projection.sections[0]?.tiles[0]?.code === '200A',
    'Posizione del capitano non valida.',
  );
  const id = digest({ opening: projection.fingerprint, entropy });
  const captain = scriptedGroup(closure.source, recipe.key, id + '/captain', {
    spaceId: space.id,
    tileSource: space.tileSource,
    position: camp.nodePosition,
  });
  assignGroupTokens(compiled, [], [captain]);
  const heroes = context.heroes.length;
  const reinforcement = generateDeployment(deployment, {
    id,
    entropy,
    cursor: 0,
    heroes,
    threat: 0,
    limit: adventure.ThreatLimit,
    points: heroes * 8,
    enemyPoints,
    excludeGameEnemyPoints: false,
    filter: { MustHaveAny: 0, MustHaveAll: 0, ExcludeIfAny: 128 },
    sections: null,
    reserved: [{ source: reservedSource, count: 1 }],
    inPlay: [captain],
    spaces: deploymentSpaces(projection, (t) => t === space.tileSource),
  });
  return { captain, reinforcement, scepters: startScepters(projection, entropy) };
}

export function isFifthJourney(state: State) {
  const sc = state.scenario;
  return (
    sc?.journeyStartup?.version === 'source-journey-startup-A5-v1' &&
    sc.pack.identity.adventureId === 5 &&
    sc.pack.manifest.combat?.source.format === 'combat-closure-A5-v1'
  );
}

export function fifthGroupLogic(state: State, group: DeployedGroup) {
  if (!isFifthJourney(state)) return;
  if (group.activationOverride) {
    const sc = state.scenario!;
    const matches = sc.pack.definitions.some((d) =>
      d.states.some((s) =>
        s.actions.some(
          (a) =>
            a.op === 'spawnRandom' &&
            a.sentry &&
            a.sentry.logic === group.logic &&
            a.sentry.activation === group.activationOverride &&
            a.sentry.model === group.source,
        ),
      ),
    );
    return matches
      ? sc.instances.find((i) => i.kind === 'logic' && i.definition === group.logic && !i.stopped)
      : undefined;
  }
  if (group.battleRecipe !== 'captain') return;
  const sc = state.scenario!;
  const recipe = sc.pack.manifest.combat!.source.scriptedGroups![0]!;
  if (
    group.logic !== recipe.logic ||
    group.source !== recipe.model ||
    digest(group.bonuses) !== digest(recipe.bonuses)
  )
    return;
  return sc.instances.find(
    (i) => i.kind === 'logic' && i.definition === recipe.logic && !i.stopped,
  );
}
