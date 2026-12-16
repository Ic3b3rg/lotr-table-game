import { z } from 'zod';
import { HashSchema, SourceSchema } from './generated-map';
import { ContentIdSchema } from './catalog';

const owner = (role: 'ranger' | 'resource', section: 0 | 2 | 4 | 6) =>
  z.strictObject({
    role: z.literal(role),
    section: z.literal(section),
    model: SourceSchema,
    prefab: SourceSchema,
    definition: SourceSchema,
    node: SourceSchema,
    definitionHash: HashSchema,
    objectHash: HashSchema,
    lifecycleHash: HashSchema,
    certificateHash: HashSchema,
  });

/** Prospective A3 main authority. It never grants a historical startup new actions. */
export const JourneyMainCapabilitySchema = z.strictObject({
  version: z.literal('source-journey-main-A3-v1'),
  evidenceHash: HashSchema,
  generatorHash: HashSchema,
  principalHash: HashSchema,
  roundsFingerprint: HashSchema,
  failureFingerprint: HashSchema,
  combatFingerprint: HashSchema,
  owners: z.tuple([
    owner('ranger', 0),
    owner('resource', 2),
    owner('resource', 4),
    owner('resource', 6),
  ]),
  bindings: z.strictObject({
    remaining: z.string().min(1).max(150),
    found: z.string().min(1).max(150),
    won: z.string().min(1).max(150),
  }),
  events: z.strictObject({
    found: z.literal('A2_EGLANTINE_FOUND'),
    victory: z.literal('ADVENTURE_END_VICTORY'),
  }),
  harvest: z.strictObject({ state: z.int().nonnegative(), action: z.int().nonnegative() }),
  antidote: z.array(z.int().nonnegative()).length(3),
  methods: z.strictObject({
    controller: z.strictObject({
      assemblyHash: HashSchema,
      method: z.string().regex(/^06[0-9a-f]{6}$/),
      bodyHash: HashSchema,
    }),
  }),
});
export type JourneyMainCapability = z.infer<typeof JourneyMainCapabilitySchema>;

/** Only durable main materials; source cursors, actors and commands stay in their owners. */
export const JourneyMainStateSchema = z.strictObject({
  version: z.literal('source-journey-main-A3-v1'),
  tokens: z
    .array(z.strictObject({ heroId: ContentIdSchema, count: z.int().min(0).max(3) }))
    .min(2)
    .max(5),
});
export type JourneyMainState = z.infer<typeof JourneyMainStateSchema>;
