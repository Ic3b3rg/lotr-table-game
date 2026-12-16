import { readFileSync, statSync } from 'node:fs';
import { z } from 'zod';
import { compileCombatClosure } from '../combat/closure-compiler';
import { digest } from '../map-freeze/hash';
import { invariant, validateProjection } from '../map-freeze/validate';
import { ContentIdSchema, type Catalog } from '../shared/catalog';
import { HashSchema, type Projection } from '../shared/generated-map';
import { definitionId, type Preparation } from '../shared/preparation';
import { parseScenarioPack, validateScenarioBinding } from './pack';

// Offline release format for one audited map. No decks, owners' credentials or saved turns.
const schema = z.strictObject({
  version: z.literal('fixed-journey-v1'),
  reference: z.unknown(),
  scenario: z.unknown(),
  weaknesses: z
    .array(
      z.strictObject({
        id: ContentIdSchema,
        definitionHash: HashSchema,
        originalHash: HashSchema,
        locator: z.string().min(1).max(350),
        clauses: z.literal(0),
      }),
    )
    .max(20),
});

export function parseFixedJourney(raw: unknown) {
  const input = schema.parse(raw),
    reference = validateProjection(input.reference),
    scenario = parseScenarioPack(input.scenario).pack;
  invariant(
    reference.algorithm === 'frozen-A1-v1' &&
      scenario.identity.adventureId === 1 &&
      reference.context.heroCount === 3 &&
      new Set(reference.context.heroes.map((h) => h.playerId)).size === 3 &&
      scenario.manifest.rounds &&
      scenario.manifest.scope === 'original-encounter-v1',
    'Serve una prima avventura per tre posti distinti.',
  );
  if (scenario.manifest.campDeparture)
    invariant(
      scenario.manifest.boons && scenario.manifest.campDeparture.quantities.status === 'verified',
      'La partenza dal campo richiede una riserva verificata.',
    );
  validateScenarioBinding(scenario, reference);
  return { ...input, reference, scenario };
}
export type FixedJourney = ReturnType<typeof parseFixedJourney>;
export function loadFixedJourney(path: string) {
  invariant(statSync(path).size <= 8 * 1024 * 1024, 'Pacchetto avventura troppo grande.');
  return parseFixedJourney(JSON.parse(readFileSync(path, 'utf8')));
}
export function fixedRoster(fixed: FixedJourney) {
  return fixed.reference.context.heroes.map((h) => ({
    heroId: h.catalogId,
    roleId: h.roleId,
    itemCopies: h.items.map((i) => i.copy),
  }));
}

function checkWeaknesses(fixed: FixedJourney, catalog: Catalog) {
  const combat = fixed.scenario.manifest.combat;
  invariant(
    fixed.reference.context.catalogFingerprint === digest(catalog),
    'Catalogo della compagnia diverso.',
  );
  if (!combat) {
    invariant(!fixed.weaknesses.length, 'Debolezze senza programma di combattimento.');
    return;
  }
  const ids = new Set(fixed.weaknesses.map((d) => d.id));
  invariant(
    ids.size === catalog.weaknessCards.length &&
      ids.size === fixed.weaknesses.length &&
      catalog.weaknessCards.every((id) => ids.has(id)),
    'Copertura Debolezze incompleta.',
  );
  for (const d of fixed.weaknesses) {
    const skill = catalog.skills.find((c) => c.id === d.id);
    invariant(
      skill?.kind === 'weakness' &&
        !skill.success &&
        !skill.fate &&
        skill.text.verified &&
        skill.text.text === '—' &&
        digest(skill) === d.definitionHash,
      'Debolezza con effetti o dati diversi.',
    );
  }
  for (const d of combat.source.definitions.filter((d) => ids.has(d.id)))
    invariant(
      fixed.weaknesses.some((w) => digest(w) === digest(d)),
      'Debolezza di riferimento alterata.',
    );
}

export function checkFixedCatalog(fixed: FixedJourney, catalog: Catalog) {
  checkWeaknesses(fixed, catalog);
  const heroes = fixedRoster(fixed);
  for (const h of heroes) {
    const card = catalog.heroes.find((c) => c.id === h.heroId);
    invariant(
      card &&
        catalog.roles.some((r) => r.id === h.roleId) &&
        digest(h.itemCopies.map(definitionId)) === digest(card.startingItemIds),
      'Eroe, ruolo o dotazione iniziale non disponibili.',
    );
  }
}

// Recompile only references to the new table and the randomly dealt weaknesses.
// Compare the whole reference after substituting just the three identity fields.
export function bindFixedJourney(
  raw: unknown,
  projection: Projection,
  catalog: Catalog,
  preparation: Preparation,
) {
  const fixed = parseFixedJourney(raw);
  checkFixedCatalog(fixed, catalog);
  const p = validateProjection(projection),
    expected = structuredClone(fixed.reference);
  invariant(
    p.context.heroes.length === 3 && new Set(p.context.heroes.map((h) => h.playerId)).size === 3,
    'Posti non distinti.',
  );
  expected.context.heroes.forEach((h, i) => (h.playerId = p.context.heroes[i]!.playerId));
  expected.contextFingerprint = digest(expected.context);
  const { fingerprint: _, ...data } = expected;
  invariant(
    digest(data) === p.fingerprint,
    'Mappa o compagnia diversa dalla configurazione verificata.',
  );
  const roster = fixedRoster(fixed).map((h, i) => ({
    ...h,
    playerId: p.context.heroes[i]!.playerId,
  }));
  const prepared = preparation.heroes.map(({ heroId, roleId, itemCopies, playerId }) => ({
    heroId,
    roleId,
    itemCopies,
    playerId,
  }));
  invariant(
    preparation.status === 'prepared' && digest(roster) === digest(prepared),
    'La preparazione non corrisponde ai posti della mappa.',
  );
  const pack = fixed.scenario,
    m = pack.manifest;
  const rounds = m.rounds!;
  rounds.projectionFingerprint = p.fingerprint;
  for (const cap of [m.clues, m.followup, m.firstCombat, m.threatContinuations])
    if (cap) cap.projectionFingerprint = p.fingerprint;
  const roundsHash = digest(rounds);
  for (const cap of [
    m.baseProducts,
    m.firstCombat,
    m.items,
    m.linked,
    m.liveGroups,
    m.searches,
    m.threatContinuations,
    m.threatTokens,
  ])
    if (cap) cap.roundsFingerprint = roundsHash;
  if (m.followup) {
    const followupHash = digest(m.followup);
    for (const cap of [m.liveGroups, m.firstCombat])
      if (cap) cap.followupFingerprint = followupHash;
  }
  if (m.lair && m.clues) m.lair.cluesFingerprint = digest(m.clues);
  if (m.combat) {
    const source = m.combat.source;
    const dealt = preparation.heroes.map((h) =>
      h.deck.map(definitionId).filter((id) => catalog.weaknessCards.includes(id)),
    );
    invariant(
      dealt.length === 3 &&
        dealt.every((ids) => ids.length === 1) &&
        new Set(dealt.flat()).size === 3,
      'Debolezze iniziali incoerenti.',
    );
    const { items, heroes, clauses } = source;
    source.projectionFingerprint = p.fingerprint;
    source.definitions = [
      ...source.definitions.filter((d) => !catalog.weaknessCards.includes(d.id)),
      ...dealt.flat().map((id) => fixed.weaknesses.find((d) => d.id === id)!),
    ];
    if (source.shadow)
      source.shadow.companyFingerprint = digest({
        items,
        heroes,
        clauses,
        definitions: source.definitions,
      });
    m.combat = compileCombatClosure(source);
    if (m.firstCombat) m.firstCombat.combatFingerprint = m.combat.fingerprint;
  }
  const parsed = parseScenarioPack(pack);
  validateScenarioBinding(parsed.pack, p);
  return parsed;
}
