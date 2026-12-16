import type { State } from './state';
import type { CampDeckArtifact } from '../camp-decks/decks';
import type { DepartureCapability } from '../shared/camp-departure';

// Camp materialization gives draw order. The physical deck draws from the end.
export function campRoster(
  cap: Pick<DepartureCapability, 'deckCatalog' | 'campaignSkills'>,
  sourceFingerprint: string,
  campaign: { heroes: { heroId: string; itemCopies: string[] }[] },
  decks: CampDeckArtifact,
  deckSource: CampDeckArtifact['source'],
): NonNullable<State['preparation']> {
  const weakness = new Set(
    cap.deckCatalog.cards.filter((c) => c.kind === 'weakness').flatMap((c) => c.copies),
  );
  return {
    status: 'prepared',
    episode: {
      version: 'camp-departure-v1',
      sourceFingerprint,
      skills: structuredClone(cap.campaignSkills),
      heroes: decks.materialized.heroes.map((h) => ({
        heroId: h.heroId,
        accessory: deckSource.choices.find((c) => c.heroId === h.heroId)!.accessory,
        copies: [...h.prepared, ...h.deck].filter((c) => !weakness.has(c)),
      })),
    },
    weaknessDeck: [...decks.materialized.weaknessPool.reserve].reverse(),
    heroes: decks.materialized.heroes.map((h) => ({
      heroId: h.heroId,
      playerId: h.playerId,
      roleId: h.roleId,
      itemCopies: [...campaign.heroes.find((c) => c.heroId === h.heroId)!.itemCopies],
      inspiration: 0,
      prepared: [...h.prepared],
      deck: [...h.deck].reverse(),
      discard: [],
    })),
  };
}
