import { digest } from '../map-freeze/hash';
import { deriveContext, loadGeneratorPack } from '../map-freeze/pack';
import { runGenerationAttempt } from '../map-freeze/pipeline';
import { checkFixedCatalog, fixedRoster, loadFixedJourney } from '../scenario/fixed-journey';
import type { State } from './state';
import { ApiError } from './errors';
import { invariant } from '../map-freeze/validate';

export function loadFixedCompany(path: string, generatorPath: string, state: State) {
  const fixed = loadFixedJourney(path),
    p = fixed.reference,
    generator = loadGeneratorPack(generatorPath);
  invariant(
    state.content && digest(generator) === p.packFingerprint && !p.attempts.length,
    'Generatore della mappa non corrispondente.',
  );
  checkFixedCatalog(fixed, state.content);
  const company = fixedRoster(fixed);
  const context = deriveContext(generator, {
    content: state.content,
    preparation: {
      status: 'prepared',
      weaknessDeck: [],
      heroes: company.map((h, i) => ({
        ...h,
        playerId: p.context.heroes[i]!.playerId,
        deck: [],
        prepared: [],
        discard: [],
        inspiration: 0,
      })),
    },
  });
  invariant(digest(context) === p.contextFingerprint, 'Compagnia non riproducibile.');
  const seed = p.requestedSeed;
  const run = runGenerationAttempt(generator, context, {
    seed,
    requestedSeed: seed,
    attempt: 0,
    attempts: [],
    incoming: generator.template.selection.incoming,
  });
  invariant(
    run.status === 'frozen' && run.projection.fingerprint === p.fingerprint,
    'La mappa non è riproducibile dal generatore installato.',
  );
  return { company, seed, packFingerprint: p.packFingerprint };
}
export type FixedCompany = ReturnType<typeof loadFixedCompany>;

// Assign physical copies in the certified hero order, independently of join order.
export function configureFixedCompany(state: State, fixed: FixedCompany) {
  const p = state.preparation!;
  for (const h of p.heroes) {
    const selected = fixed.company.find((c) => c.heroId === h.heroId);
    if (!selected)
      throw new ApiError(
        409,
        'HERO_UNAVAILABLE',
        'Scegli uno degli eroi indicati per questa mappa.',
      );
    h.roleId = selected.roleId;
    h.itemCopies = [...selected.itemCopies];
  }
  p.heroes.sort(
    (a, b) =>
      fixed.company.findIndex((c) => c.heroId === a.heroId) -
      fixed.company.findIndex((c) => c.heroId === b.heroId),
  );
}
export function checkFixedCompany(state: State, fixed: FixedCompany) {
  const rows = state.preparation?.heroes.map(({ heroId, roleId, itemCopies }) => ({
    heroId,
    roleId,
    itemCopies,
  }));
  if (state.players.length !== fixed.company.length || digest(rows ?? []) !== digest(fixed.company))
    throw new ApiError(
      409,
      'COMPANY_INCOMPLETE',
      'Ogni partecipante deve scegliere uno dei tre eroi con il ruolo e gli oggetti indicati.',
    );
}
