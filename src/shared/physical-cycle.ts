import { EpisodeBoundarySchema } from './camp-departure';
import * as z from 'zod';
import { CombatIntentSchema, CombatStateSchema } from './combat-controller';
import { ContentIdSchema } from './catalog';
import { RoundSchema } from './rounds';
import { JourneySchema } from './journey-map';
import { PhysicalInputSchema } from './physical';
import { PreparationSchema } from './preparation';
import { AdventureLossSchema } from './last-stand';
import { EncounterIntentSchema, ScenarioSchema } from './scenario';
import { SkillTestSchema } from './skill-tests';
import { InteractionRulesSchema } from './interaction-look';
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const base = { expectedRevision: z.int().nonnegative(), roundId: z.uuid() };
const hero = { ...base, heroId: ContentIdSchema };
const turn = { ...hero, turnId: z.uuid() };
export const CycleAnswerSchema = z.strictObject({
  type: z.literal('CYCLE_INPUT'),
  expectedRevision: z.int().nonnegative(),
  runId: z.uuid(),
  pendingId: z.uuid(),
  sourceFingerprint: hash,
  input: PhysicalInputSchema,
});
export const CycleIntentSchema = z.discriminatedUnion('type', [
  z.strictObject({ ...hero, type: z.literal('START_TURN'), agreed: z.literal(true) }),
  z.strictObject({ ...turn, type: z.literal('END_TURN') }),
  z.strictObject({ ...turn, type: z.literal('START_TRAVEL'), mapId: z.uuid() }),
  z.strictObject({
    ...turn,
    type: z.literal('MOVE_HERO'),
    mapId: z.uuid(),
    fromSpaceId: z.string(),
    destinationSpaceId: z.string(),
  }),
  z.strictObject({ ...base, type: z.literal('BEGIN_SHADOW'), agreed: z.literal(true) }),
  z.strictObject({
    ...base,
    type: z.literal('CONFIRM_SHADOW_STEP'),
    step: z.enum(['enemies', 'darkness', 'threat']),
    agreed: z.literal(true),
  }),
  z.strictObject({ ...base, type: z.literal('END_RALLY'), agreed: z.literal(true) }),
  z.strictObject({ ...hero, type: z.literal('START_RALLY_SCOUT') }),
  CycleAnswerSchema,
]);
export const CyclePendingSchema = z.strictObject({
  runId: z.uuid(),
  type: z.enum([
    'END_TURN',
    'START_RALLY_SCOUT',
    'CONFIRM_SHADOW_STEP',
    'BEGIN_SHADOW',
    'START_ATTACK',
  ]),
  heroId: ContentIdSchema,
});
export const CycleStateSchema = z
  .strictObject({
    interactionLookRules: InteractionRulesSchema.optional(),
    version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    seed: z.strictObject({
      departure: EpisodeBoundarySchema.optional(),
      generation: z.uuid().optional(),
      revision: z.int().nonnegative(),
      round: RoundSchema,
      journey: JourneySchema,
      preparation: PreparationSchema.optional(),
      combat: CombatStateSchema.optional(),
      scenario: ScenarioSchema.optional(),
      skillTest: SkillTestSchema.nullable().optional(),
    }),
    records: z
      .array(
        z.strictObject({
          playerId: z.uuid(),
          requestId: z.string().min(24).max(80),
          intent: z.discriminatedUnion('type', [
            ...CycleIntentSchema.options,
            ...CombatIntentSchema.options,
            ...EncounterIntentSchema.options,
          ]),
          lastStandRules: z.literal('source-last-stand-v1').optional(),
          explorationEntropy: hash.optional(),
          shadowEntropy: hash.optional(),
          generation: z.uuid().optional(),
        }),
      )
      .min(0)
      .max(4000),
    pending: CyclePendingSchema.nullable(),
    terminal: AdventureLossSchema.optional(),
  })
  .superRefine((cycle, ctx) => {
    if (
      cycle.version === 5 && !cycle.seed.departure
        ? !cycle.seed.generation
        : cycle.seed.generation !== undefined
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Generation iniziale fuori dalla propria versione del ciclo.',
      });
  });
export type CycleState = z.infer<typeof CycleStateSchema>;
export type CycleIntent = z.infer<typeof CycleIntentSchema>;

/** Cycle5 also owns the prospective A1 prefix before its first departure boundary. */
export function initialSourceCycle(cycle: CycleState): boolean {
  return cycle.version === 2 || (cycle.version === 5 && !cycle.seed.departure);
}
