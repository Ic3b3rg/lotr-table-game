import { deriveContext, type GeneratorPack } from '../map-freeze/pack';
import { runGenerationAttempt } from '../map-freeze/pipeline';
import type { Projection, AttemptRecord } from '../shared/generated-map';
import { SourceRandom } from '../map-generation/primitives';
import { digest } from '../map-freeze/hash';
import { invariant } from '../map-freeze/validate';
import { ApiError } from './errors';
import type { State } from './state';

// Battles have no journey map. Carry the history frozen two chapters back,
// including the first trip's encounters, and derive both draws from this departure.
export function generateCampJourney(
  generator: GeneratorPack,
  state: Parameters<typeof deriveContext>[1] & Pick<State, 'episodes'>,
  entropy: string,
) {
  const context = deriveContext(generator, state);
  const chapter = generator.identity.adventureId;
  invariant(chapter === 3 || chapter === 5, 'Mappa non prevista al campo.');
  const previous = state.episodes?.[chapter - 3]?.mapGeneration;
  invariant(
    previous?.status === 'frozen' && previous.projection.context.adventureId === chapter - 2,
    'Manca la mappa del viaggio precedente.',
  );
  Object.assign(context, structuredClone(previous.projection.history));
  const requestedSeed = Buffer.from(
    digest({ stream: `journey${chapter}-map-v1`, entropy }),
    'hex',
  ).readInt32LE(0);
  let incoming = generator.template.selection.incoming;
  const attempts: AttemptRecord[] = [];
  let projection: Projection | undefined;
  for (let attempt = 0; attempt < 64; attempt++) {
    const result = runGenerationAttempt(generator, context, {
      requestedSeed,
      seed: (requestedSeed + attempt) | 0,
      attempt,
      incoming,
      attempts,
    });
    if (result.status === 'frozen') {
      projection = result.projection;
      break;
    }
    if (!result.retry)
      throw new ApiError(
        409,
        `ADVENTURE${chapter}_GENERATION_GATED`,
        'La ricetta di viaggio si è fermata al proprio limite. Nessuna partenza o carta è stata applicata.',
      );
    incoming = result.incoming;
    attempts.push(result.record);
  }
  if (!projection)
    throw new ApiError(
      409,
      `ADVENTURE${chapter}_GENERATION_GATED`,
      'La generazione ha raggiunto il limite di tentativi. La Compagnia resta al campo.',
    );
  const start = projection.sections[0]!.tiles[0]!,
    spaces = projection.spaces
      .filter((s) => s.tileSource === start.source)
      .sort((a, b) => a.index - b.index),
    seed = Buffer.from(
      digest({ stream: `journey${chapter}-unity-range-port-v1`, entropy }),
      'hex',
    ).readInt32LE(0),
    random = new SourceRandom(seed),
    startSpaceIndex = random.nextInt(0, spaces.length);
  return {
    projection,
    startSpaceId: spaces[startSpaceIndex]!.id,
    startSpaceIndex,
    seed,
    maximum: spaces.length,
  };
}
