import { materializeCampDecks } from '../camp-decks';
import { compileCombatClosure } from '../combat/closure-compiler';
import { compileSourceDeployment } from '../combat/deployment-compiler';
import { digest } from '../map-freeze/hash';
import { parseGeneratorPack } from '../map-freeze/pack';
import { invariant } from '../map-freeze/validate';
import { projectCampDeckSource, verifyCampStock } from '../scenario/camp-departure';
import { validateCampPreparationState } from '../scenario/camp-preparation';
import { fifthOpening } from '../scenario/fifth-opening';
import { projectionToJourney } from '../scenario/geometry';
import type { CombatClosureSource } from '../shared/combat';
import { campRoster } from './camp-roster';
import { generateCampJourney } from './camp-journey-map';
import type { State } from './state';

// Assemble the complete opening before changing the campaign. In particular,
// a failed placement must not spend any cards or invalidate confirmations.
export function prepareFifthJourney(
  state: State,
  source: {
    generator: unknown;
    deployment: unknown;
    combat: CombatClosureSource;
  },
  entropy: string,
  enemyPoints: number,
) {
  const sc = state.scenario;
  const inn = sc?.pack.manifest.battleStartup;
  const conclusion = sc?.conclusion;
  const campaign = conclusion?.campaign;
  invariant(
    inn?.version === 'source-camp-departure-A4-v1' &&
      inn.carryCamp &&
      sc?.pack.identity.adventureId === 4 &&
      state.episodes?.length === 3 &&
      conclusion?.stage === 'camp-preparation' &&
      conclusion.campEntryCount === 1 &&
      conclusion.nextAdventureId === 5 &&
      campaign?.next?.id === 5 &&
      campaign.preparation?.heroes.every((h) => h.confirmedRevision !== null),
    'Prima di partire ogni giocatore deve confermare il proprio eroe al quarto campo.',
  );
  validateCampPreparationState(state);
  verifyCampStock(state, inn.quantities);
  const generator = parseGeneratorPack(source.generator);
  const deployment = compileSourceDeployment(source.deployment);
  invariant(
    generator.identity.adventureId === 5 &&
      generator.identity.adventureSource === campaign.next.source &&
      deployment.source.adventure === campaign.next.source &&
      generator.catalog.fingerprint === inn.catalogHash &&
      source.combat.deploymentFingerprint === deployment.fingerprint,
    'La destinazione e i materiali del viaggio non corrispondono.',
  );
  const deckSource = projectCampDeckSource(state, inn);
  const decks = materializeCampDecks(deckSource, { seed: entropy });
  invariant(decks.format === 'camp-decks-artifact-v1', 'I mazzi confermati non sono disponibili.');
  const preparation = campRoster(inn, digest(source), campaign, decks, deckSource);
  const map = generateCampJourney(
    generator,
    {
      content: state.content,
      preparation,
      episodes: state.episodes,
      groupItemCatalogIds: (campaign.inventory ?? []).map((item) => item.cardId),
    },
    entropy,
  );
  const combat = compileCombatClosure({
    ...source.combat,
    projectionFingerprint: map.projection.fingerprint,
  });
  const opening = fifthOpening(map.projection, deployment, combat, entropy, enemyPoints);
  const geometry = projectionToJourney(
    map.projection,
    map.startSpaceId,
    sc.pack.manifest
      .failure!.next.name.filter((t) => t.kind === 'text')
      .map((t) => t.text)
      .join(''),
  );
  const heroes = preparation.heroes.map((h) => ({
    heroId: h.heroId,
    spaceId: geometry.definition.startSpaceId,
  }));
  return { preparation, decks, map, combat, opening, geometry, heroes };
}
