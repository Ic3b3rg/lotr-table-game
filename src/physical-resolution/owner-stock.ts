import { z } from 'zod';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import { requirePhysicalCatalog } from '../physical-content/catalog';
import { EXPECTED, parsePhysicalPack } from '../physical-content/model';
import { boundPhysicalInput } from '../physical-content/validation';
import { BoonKindSchema } from '../shared/combat';
import { HashSchema } from '../shared/generated-map';
import { compileBoons } from './boon-program';

const OwnerCounts = z.strictObject({
  version: z.literal('owner-boon-counts-v1'),
  baseline: HashSchema,
  counts: z.record(BoonKindSchema, z.int().min(1).max(EXPECTED.boon.copies)),
});

/** Offline only. The caller retains the canonical receipt beside the derived pack. */
export function applyOwnerBoonCounts(raw: unknown, input: unknown, receipt: unknown) {
  boundPhysicalInput(receipt);
  const proof = OwnerCounts.parse(receipt);
  const previous = compileBoons(raw, input);
  invariant(previous.fingerprint === proof.baseline, 'Conteggio riferito a un altro programma.');
  invariant(
    Object.values(proof.counts).reduce((sum, n) => sum + n, 0) === EXPECTED.boon.copies,
    'Totale benefici incompatibile con la scatola base.',
  );
  const pack = parsePhysicalPack(raw);
  const sourceId = 'owner-boon-counts-v1';
  pack.sources.push({
    id: sourceId,
    kind: 'derived-evidence',
    language: 'it',
    edition: 'Scatola base italiana del proprietario',
    uri: 'owner-counts.json',
    sha256: digest(proof),
  });
  const program = structuredClone(previous.input);
  for (const definition of program.definitions) {
    const card = pack.cards.find((c) => c.id === definition.cardId)!;
    invariant(
      card.quantity.status === 'unresolved' && card.quantity.value === null && !card.copies.length,
      'Il conteggio non può sostituire quantità o copie esistenti.',
    );
    const value = proof.counts[definition.kind];
    card.quantity = {
      ...card.quantity,
      value,
      status: 'verified',
      evidence: [...card.quantity.evidence, { sourceId, locator: '#/counts/' + definition.kind }],
      note: 'Conteggio dichiarato dal proprietario per questa scatola.',
    };
    card.copies = Array.from({ length: value }, (_, i) => ({
      id: card.id + '-copy-' + String(i + 1).padStart(2, '0'),
      ordinal: i + 1,
    }));
    definition.cardHash = digest(card);
  }
  const catalog = requirePhysicalCatalog(pack);
  return { raw: catalog, boons: compileBoons(catalog, program) };
}
