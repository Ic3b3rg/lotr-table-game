import * as z from 'zod';
import { ContentIdSchema, CampaignSkillDefinitionSchema, type Catalog } from './catalog';
import type { SkillTest } from './skill-tests';
import type { Scouting } from './scouting';

export const CopyIdSchema = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9_-]+:[1-9][0-9]*$/);
export const PreparedHeroSchema = z.strictObject({
  heroId: ContentIdSchema,
  playerId: z.uuid(),
  roleId: ContentIdSchema.nullable(),
  itemCopies: z.array(CopyIdSchema).max(3),
  inspiration: z.int().nonnegative(),
  prepared: z.array(CopyIdSchema).max(4),
  deck: z.array(CopyIdSchema).max(201),
  discard: z.array(CopyIdSchema).max(201),
});
export const EpisodeCompositionSchema = z.strictObject({
  version: z.literal('camp-departure-v1'),
  sourceFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  heroes: z
    .array(
      z.strictObject({
        heroId: ContentIdSchema,
        copies: z.array(CopyIdSchema).min(14).max(201),
        accessory: CopyIdSchema.nullable(),
      }),
    )
    .min(2)
    .max(5),
  skills: z.array(CampaignSkillDefinitionSchema).max(221),
});
export const PreparationSchema = z.strictObject({
  episode: EpisodeCompositionSchema.optional(),
  status: z.enum(['draft', 'prepared']),
  heroes: z.array(PreparedHeroSchema).max(5),
  weaknessDeck: z.array(CopyIdSchema).max(20),
});
export const PreparationViewSchema = z.strictObject({
  episode: EpisodeCompositionSchema.optional(),
  status: z.enum(['draft', 'prepared']),
  heroes: z
    .array(
      PreparedHeroSchema.omit({ deck: true, discard: true }).extend({
        deckCount: z.int().nonnegative(),
        discardCount: z.int().nonnegative(),
        composition: z.array(CopyIdSchema).max(201),
      }),
    )
    .max(5),
});
export type Preparation = z.infer<typeof PreparationSchema>;
export type PreparedHero = z.infer<typeof PreparedHeroSchema>;

export const definitionId = (copy: string) => copy.slice(0, copy.lastIndexOf(':'));
export function validCopy(copy: string, entries: { id: string; quantity: number }[]) {
  const entry = entries.find((value) => value.id === definitionId(copy));
  const index = Number(copy.slice(copy.lastIndexOf(':') + 1));
  return entry && index >= 1 && index <= entry.quantity;
}
export function preparationProblem(
  catalog: Catalog,
  playerIds: string[],
  preparation: Preparation,
  test: SkillTest | null = null,
  scout: Scouting | null = null,
  physical?: {
    held: { heroId: string; cards: string[] }[];
    titles?: { heroId: string; copy: string; removed: boolean; pending: boolean }[];
  },
): string | null {
  const heroes = preparation.heroes;
  if (
    new Set(heroes.map((hero) => hero.heroId)).size !== heroes.length ||
    heroes.some((hero) => !playerIds.includes(hero.playerId))
  )
    return 'Eroe o proprietario non valido.';
  const roles = heroes.flatMap((hero) => (hero.roleId ? [hero.roleId] : []));
  if (new Set(roles).size !== roles.length) return 'Questo ruolo è già assegnato a un altro eroe.';
  const equipped = heroes.flatMap((hero) => hero.itemCopies);
  if (new Set(equipped).size !== equipped.length)
    return 'Una copia di questo oggetto è già assegnata.';
  for (const hero of heroes) {
    if (
      !catalog.heroes.some((entry) => entry.id === hero.heroId) ||
      (hero.roleId && !catalog.roles.some((entry) => entry.id === hero.roleId))
    )
      return 'Eroe o ruolo assente dal catalogo.';
    if (hero.itemCopies.some((copy) => !validCopy(copy, catalog.items)))
      return 'Questa copia di oggetto non è disponibile.';
    const items = hero.itemCopies.map(
      (copy) => catalog.items.find((entry) => entry.id === definitionId(copy))!,
    );
    if (
      hero.inspiration > catalog.heroes.find((entry) => entry.id === hero.heroId)!.stats.inspiration
    )
      return 'L’ispirazione supera il limite dell’eroe.';
    if (
      (!preparation.episode && items.some((item) => item.rank !== 1 || item.slot === 'trinket')) ||
      items.reduce((n, item) => n + item.hands, 0) >
        catalog.heroes.find((entry) => entry.id === hero.heroId)!.maxHands ||
      items.filter((item) => item.slot === 'armor').length > 1
    )
      return `Scegli oggetti iniziali di rango I: questo eroe può equipaggiare al massimo ${catalog.heroes.find((entry) => entry.id === hero.heroId)!.maxHands} mani e un’armatura, senza monili.`;
    if (
      preparation.status === 'draft' &&
      (hero.prepared.length || hero.deck.length || hero.discard.length || hero.inspiration)
    )
      return 'Un mazzo non può esistere prima della preparazione.';
  }
  if (preparation.status === 'prepared') {
    const roster = rosterProblem(playerIds, preparation);
    if (roster) return roster;
    const seen = new Set<string>();
    const reserve = preparation.weaknessDeck;
    for (const copy of reserve) {
      if (
        seen.has(copy) ||
        !validCopy(copy, catalog.skills) ||
        !catalog.weaknessCards.includes(definitionId(copy))
      )
        return 'Riserva delle debolezze incoerente.';
      seen.add(copy);
    }
    if (!physical && !preparation.episode && reserve.length !== 20 - heroes.length)
      return 'Numero di debolezze nella riserva non valido.';
    for (const hero of heroes) {
      const definition = catalog.heroes.find((entry) => entry.id === hero.heroId)!;
      const role = catalog.roles.find((entry) => entry.id === hero.roleId)!;
      const revealed = [
        ...(test?.status === 'converting' && test.heroId === hero.heroId ? test.revealed : []),
        ...(scout?.heroId === hero.heroId ? scout.revealed : []),
        ...(physical?.held.filter((h) => h.heroId === hero.heroId).flatMap((h) => h.cards) ?? []),
      ];
      const expected = [...catalog.basicSkills, ...definition.skills, ...role.skills];
      const actual = [...hero.prepared, ...hero.deck, ...hero.discard, ...revealed];
      const titles =
        physical?.titles
          ?.filter((t) => t.heroId === hero.heroId && !t.removed && !t.pending)
          .map((t) => t.copy) ?? [];
      if (!preparation.episode && (hero.deck.length > 30 || hero.discard.length > 30))
        return 'Zone iniziali oltre il limite storico.';
      if (!physical && !preparation.episode && actual.length !== 15)
        return 'L’eroe deve conservare le sue quindici carte abilità.';
      const definitions = actual.filter((c) => !titles.includes(c)).map(definitionId);
      if (
        !preparation.episode &&
        (expected.some((id) => definitions.filter((value) => value === id).length !== 1) ||
          definitions.filter((id) => catalog.weaknessCards.includes(id)).length < 1 ||
          titles.some((copy) => !actual.includes(copy)) ||
          actual.length !==
            14 +
              definitions.filter((id) => catalog.weaknessCards.includes(id)).length +
              titles.length)
      )
        return 'Composizione del mazzo iniziale non valida.';
      if (preparation.episode) {
        const lineage = preparation.episode.heroes.find((h) => h.heroId === hero.heroId);
        if (
          !lineage ||
          actual.length !==
            lineage.copies.length +
              definitions.filter((id) => catalog.weaknessCards.includes(id)).length ||
          lineage.copies.some((copy) => !actual.includes(copy)) ||
          !definitions.some((id) => catalog.weaknessCards.includes(id))
        )
          return 'Composizione della campagna non conservata.';
      }
      for (const copy of actual) {
        if (
          seen.has(copy) ||
          (!titles.includes(copy) &&
            !validCopy(copy, [...catalog.skills, ...(preparation.episode?.skills ?? [])]))
        )
          return 'Copie del mazzo duplicate o inesistenti.';
        seen.add(copy);
      }
    }
    if (catalog.weaknessCards.some((id) => !seen.has(`${id}:1`)))
      return 'La riserva comune delle debolezze non è conservata.';
  }
  if (preparation.status === 'draft' && preparation.weaknessDeck.length)
    return 'La riserva non è ancora preparata.';
  return null;
}
export function preparationView(
  preparation: Preparation | null,
  test: SkillTest | null = null,
  scout: Scouting | null = null,
  physicalHeld: { heroId: string; cards: string[] }[] = [],
) {
  if (!preparation) return null;
  return {
    status: preparation.status,
    ...(preparation.episode
      ? {
          episode: {
            ...structuredClone(preparation.episode),
            heroes: preparation.episode.heroes.map((h) => ({ ...h, copies: [...h.copies].sort() })),
          },
        }
      : {}),
    heroes: preparation.heroes.map(({ deck, discard, ...hero }) => ({
      ...hero,
      deckCount: deck.length,
      discardCount: discard.length,
      composition: [
        ...hero.prepared,
        ...deck,
        ...discard,
        ...(test?.status === 'converting' && test.heroId === hero.heroId ? test.revealed : []),
        ...(scout?.heroId === hero.heroId ? scout.revealed : []),
        ...physicalHeld.filter((h) => h.heroId === hero.heroId).flatMap((h) => h.cards),
      ].sort(),
    })),
  };
}

export function rosterProblem(
  playerIds: string[],
  preparation: { heroes: Pick<PreparedHero, 'playerId' | 'roleId'>[] },
): string | null {
  const heroes = preparation.heroes;
  if (playerIds.length === 1) {
    if (heroes.length < 2 || heroes.length > 4)
      return 'In solitario occorrono da due a quattro eroi.';
  } else if (
    playerIds.length < 2 ||
    heroes.length !== playerIds.length ||
    playerIds.some((id) => heroes.filter((hero) => hero.playerId === id).length !== 1)
  )
    return 'Ogni partecipante deve scegliere esattamente un eroe.';
  if (heroes.some((hero) => !hero.roleId))
    return 'Scegli un ruolo per ogni eroe prima di preparare i mazzi.';
  return null;
}
