import { parseGeneratorPack } from '../map-freeze/pack';
import { bindFifthJourney } from '../scenario/fifth-startup';
import type { FifthDeparture } from '../shared/camp-departure';
import { campRoster } from './camp-roster';
import { generateCampJourney } from './camp-journey-map';
import type { State } from './state';
import type { CampDepartureInput, JourneyDepartureCapability } from '../shared/camp-departure';
import { EpisodeBoundarySchema } from '../shared/camp-departure';
import type { CampDeckArtifact } from '../camp-decks/decks';
import type { FrontArtifact } from '../physical-resolution/front-program';
import { archiveDomain } from './episode-state';
import {
  validateJourneyDepartureSource,
  bindJourneyStartup,
} from '../scenario/journey-startup-source';
import { projectionToJourney } from '../scenario/geometry';
import { beginScenario } from '../scenario/runtime';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import { cycleUUID } from '../physical-resolution/cycle-request';
import { newRound } from './rounds';
import { initialCombat } from '../combat/controller';

/** All journeys after a battle use the same archive, draw order and physical ledger. */
export function activateJourneyEpisode(
  state: State,
  actor: { playerId: string; requestId: string; pendingId: string; sourceFingerprint: string },
  input: CampDepartureInput,
  cap: JourneyDepartureCapability | FifthDeparture,
  fronts: FrontArtifact,
  entropy: string,
  decks: CampDeckArtifact,
  deckSource: CampDeckArtifact['source'],
) {
  const chapter = cap.target.id,
    modern = cap.version !== 'source-camp-departure-A3-v1';
  invariant(
    state.schemaVersion === (modern ? 37 : 36) &&
      state.episodes?.length === chapter - 2 &&
      state.physical?.cycle?.version === (modern ? 5 : 4),
    'La cronologia non corrisponde al viaggio.',
  );
  const generator =
      cap.version === 'source-camp-departure-A5-v1'
        ? parseGeneratorPack(cap.fifth.generator)
        : validateJourneyDepartureSource(cap).generator,
    archived = archiveDomain(state),
    campaign = archived.scenario!.conclusion!.campaign!,
    sourceFingerprint = digest(cap),
    archiveFingerprint = digest(archived),
    archives = [...structuredClone(state.episodes), archived],
    chainFingerprint = digest(archives),
    id = cycleUUID({ kind: `episode${chapter}`, chainFingerprint, sourceFingerprint, entropy });
  const preparation = campRoster(cap, sourceFingerprint, campaign, decks, deckSource);
  const originPreparation = structuredClone(preparation);
  const { projection, startSpaceId, startSpaceIndex, seed, maximum } = generateCampJourney(
    generator,
    {
      content: state.content,
      preparation,
      episodes: state.episodes,
      groupItemCatalogIds: (campaign.inventory ?? []).map((i) => i.cardId),
    },
    entropy,
  );
  const parsed =
      cap.version === 'source-camp-departure-A5-v1'
        ? bindFifthJourney(state, cap, projection, entropy)
        : bindJourneyStartup(cap, projection),
    geometry = projectionToJourney(projection, startSpaceId, cap.target.name),
    journey = {
      id,
      definition: geometry.definition,
      travel: null,
      heroes: preparation.heroes.map((h) => ({
        heroId: h.heroId,
        spaceId: geometry.definition.startSpaceId,
      })),
    };
  const balances = structuredClone(campaign.training!.balances);
  for (const h of preparation.heroes)
    if (!balances.some((b) => b.heroId === h.heroId && b.roleId === h.roleId))
      balances.push({ heroId: h.heroId, roleId: h.roleId!, availableXP: 0 });
  const carried = archived.scenario!.battle!.campaign;
  const oldPhysical = state.physical;
  const titles = structuredClone(oldPhysical.snapshot.lastStand?.titles ?? []).map((t) => ({
    ...t,
    removed: false,
    pending: false,
  }));
  Object.assign(state, {
    episodes: archives,
    preparation,
    round: null,
    journey: null,
    skillTest: null,
    scout: null,
    scenario: null,
    physical: null,
    mapGeneration: { status: 'frozen', id, projection, requests: [] },
  });
  delete state.combat;
  beginScenario(
    state,
    parsed,
    {
      raw: oldPhysical.raw,
      rawSha256: oldPhysical.rawSha256,
      fronts,
      lastStand: oldPhysical.lastStand,
      boons: oldPhysical.boons,
    },
    {
      id,
      ...('opening' in parsed ? { opening: parsed.opening } : {}),
      physical: {
        entropy: digest({ stream: `episode${chapter}-physical-v1`, entropy }),
        campaignSkills: structuredClone(cap.campaignSkills),
        episode: { version: 'camp-departure-v1', titles },
      },
      state: {
        version: chapter === 5 ? 'source-journey-startup-A5-v1' : 'source-journey-startup-A3-v1',
        sourceFingerprint,
        stage: 'initial',
        runId: null,
        startSpaceIndex,
        startSpaceDraw: {
          policy: 'unity-range-port-v1',
          seed,
          maximum,
          value: startSpaceIndex,
        },
        campaign: {
          lore: archived.scenario!.play!.lore,
          completedAdventureIds: [...archived.scenario!.conclusion!.completedAdventureIds],
          balances,
          lastStandsFailed:
            carried.lastStandsFailed +
            (oldPhysical.snapshot.lastStand?.selections.filter((s) => s.outcome === 'fail')
              .length ?? 0),
          inventoryHash: digest(campaign),
          globals: {
            ...structuredClone(carried.globals),
            ...structuredClone(archived.scenario!.globals),
          },
          ownership: {
            heroes: campaign.heroes.map((h) => ({
              heroId: h.heroId,
              roleId: h.roleId,
              itemCopies: [...h.itemCopies],
              titleCopies: [...h.titleCopies],
              purchasedCopies: (h.skillCopies ?? []).filter((copy) =>
                cap.deckCatalog.cards.some(
                  (c) => c.kind === 'purchased' && c.copies.includes(copy),
                ),
              ),
            })),
            inventory: structuredClone(campaign.inventory ?? []),
          },
        },
      },
    },
  );
  if (parsed.pack.manifest.combat) state.combat = initialCombat(state);
  const receipt = {
    version: 'camp-departure-v2' as const,
    episodeNumber: chapter,
    chainFingerprint,
    archivedEpisodeId: archived.scenario!.id,
    episodeId: id,
    archiveFingerprint,
    sourceFingerprint,
    deckSourceFingerprint: decks.sourceFingerprint,
    deckArtifactFingerprint: decks.artifactFingerprint,
    boardArtifactFingerprint: projection.fingerprint,
    realizationFingerprint: decks.realizationFingerprint,
    drawOrder: [...deckSource.drawOrder],
  };
  const boundary = EpisodeBoundarySchema.parse({
    version: 'camp-departure-v2',
    ...actor,
    generation: state.generation,
    expectedRevision: state.revision,
    input: structuredClone(input),
    entropy,
    archiveFingerprint,
    chainFingerprint,
    receipt,
  });
  const round = newRound(state, 1);
  round.id = cycleUUID({ scenario: id, round: 1 });
  state.physical!.version = 3;
  state.physical!.cycle = {
    version: modern ? 5 : 4,
    ...(modern && fronts.interactionLook
      ? { interactionLookRules: fronts.interactionLook.version }
      : {}),
    seed: {
      departure: boundary,
      revision: state.revision + 1,
      round,
      journey,
      preparation: originPreparation,
    },
    records: [],
    pending: null,
  };
  state.scenario!.commands.push({
    playerId: actor.playerId,
    requestId: actor.requestId,
    pendingId: actor.pendingId,
    source: actor.sourceFingerprint,
    kind: 'camp-depart',
    revision: state.revision + 1,
  });
  return receipt;
}
