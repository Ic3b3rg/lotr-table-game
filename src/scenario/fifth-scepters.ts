import { journeySpaceId } from './geometry';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import type { Projection } from '../shared/generated-map';
import type { Journey } from '../shared/journey-map';

type Positions = Journey['heroes'];
type Token = { encounterId: number; spaceId: string; holder: string | null; spent: boolean };
type Scepters = { target: number; pool: string; tokens: Token[] };

// The hidden draw is the index of the successful attempt, not a particular
// token or site. Keep it out of the public inventory, even after a wrong try.
export function startScepters(
  projection: Pick<Projection, 'context' | 'assignments'>,
  entropy: string,
): Scepters {
  invariant(
    projection.context.adventureId === 5 && /^[a-f0-9]{64}$/.test(entropy),
    'Origine degli scettri non valida.',
  );
  const location = (id: number) => {
    const rows = projection.assignments.filter((a) => a.encounterId === id);
    invariant(rows.length === 1, 'Segnalino di missione assente o duplicato.');
    return journeySpaceId(rows[0]!.spaceId);
  };
  const tokens = [100801, 100802, 100803, 100804].map((encounterId) => ({
    encounterId,
    spaceId: location(encounterId),
    holder: null,
    spent: false,
  }));
  const pool = location(100806);
  invariant(
    new Set([...tokens.map((t) => t.spaceId), pool]).size === 5,
    'Segnalini di missione sovrapposti.',
  );
  return {
    target: parseInt(digest({ stream: 'journey5-pool-v1', entropy })[0]!, 16) % 4,
    pool,
    tokens,
  };
}

export function scepterInventory(s: Scepters) {
  return s.tokens.flatMap((t) => (t.holder && !t.spent ? [t.holder] : []));
}

function present(heroes: Positions, id: string, spaceId: string) {
  return heroes.some((h) => !h.removed && h.heroId === id && h.spaceId === spaceId);
}

// Some failed tests still grant a token. Transfer only on the award event.
export function collectScepter(
  s: Scepters,
  heroes: Positions,
  encounterId: number,
  actor: string,
  recipient: string,
) {
  const token = s.tokens.find((t) => t.encounterId === encounterId);
  invariant(
    s.tokens.filter((t) => t.spent).length <= s.target &&
      token &&
      !token.holder &&
      !token.spent &&
      present(heroes, actor, token.spaceId) &&
      present(heroes, recipient, token.spaceId),
    'Scegli un eroe nella tua casella per custodire lo scettro disponibile.',
  );
  token.holder = recipient;
  const found = s.tokens.filter((t) => t.holder).length;
  return { lore: 1, threat: -4, objective: found === 1 ? 3 : found === 4 ? 4 : null };
}

export function tryScepter(s: Scepters, heroes: Positions, actor: string) {
  invariant(present(heroes, actor, s.pool), 'Raggiungi il lago con il tuo eroe.');
  const token = s.tokens.find((t) => t.holder === actor && !t.spent);
  const attempts = s.tokens.filter((t) => t.spent).length;
  invariant(
    token && attempts <= s.target,
    'Occorre uno scettro in tuo possesso e una ricerca ancora aperta.',
  );
  token.spent = true;
  return attempts === s.target ? 'victory' : 'wrong';
}
