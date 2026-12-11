import { z } from 'zod';

const count = z.int().min(0).max(999);
const code = z
  .string()
  .max(64)
  .transform((value) => value.replace(/[\s-]/g, '').toUpperCase())
  .pipe(z.string().regex(/^[A-F0-9]{24}$/));
const name = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
const tableId = z.uuid();
export const PlayerCount = z.int().min(1).max(5);
export const Counter = z.enum(['damage', 'fear', 'inspiration']);
export const Outcome = z.enum(['won', 'lost']);

export const Join = z.strictObject({ tableId, name, code });
export const Recover = z.strictObject({ tableId, code });
const command = { tableId, revision: z.int().nonnegative() };
export const Update = z.discriminatedUnion('type', [
  z.strictObject({
    ...command,
    type: z.literal('start'),
    playerCount: PlayerCount,
    title: z.string().trim().max(80).default(''),
  }),
  z.strictObject({ ...command, type: z.literal('turn'), playerId: z.uuid().nullable() }),
  z.strictObject({ ...command, type: z.literal('remove-seat'), playerId: z.uuid() }),
  z.strictObject({ ...command, type: z.literal('next-round') }),
  z.strictObject({
    ...command,
    type: z.literal('status'),
    threat: count,
    note: z.string().trim().max(600),
  }),
  z.strictObject({
    ...command,
    type: z.literal('counter'),
    counter: Counter,
    delta: z.union([z.literal(-1), z.literal(1)]),
  }),
  z.strictObject({ ...command, type: z.literal('finish'), outcome: Outcome }),
  z.strictObject({ ...command, type: z.literal('new-table') }),
]);

export const Player = z.strictObject({
  id: z.uuid(),
  name,
  inspiration: count,
  damage: count,
  fear: count,
});
const publicFields = {
  id: tableId,
  revision: z.int().nonnegative(),
  title: z.string().max(80),
  status: z.enum(['setup', 'playing', 'finished']),
  startedAt: z.iso.datetime().nullable(),
  finishedAt: z.iso.datetime().nullable(),
  round: z.int().nonnegative(),
  activePlayerId: z.uuid().nullable(),
  threat: count,
  note: z.string().max(600),
  outcome: Outcome.nullable(),
};
export const SavedTable = z.strictObject({
  ...publicFields,
  players: z.array(Player.extend({ codeHash: z.string().regex(/^[a-f0-9]{64}$/) })).max(5),
});
export const Table = z.strictObject({ ...publicFields, players: z.array(Player).max(5) });
const HistoryEntry = Table.pick({
  id: true,
  title: true,
  round: true,
  outcome: true,
  finishedAt: true,
});
export const TableView = z.strictObject({
  table: Table,
  isHost: z.boolean(),
  viewerId: z.uuid().nullable(),
  history: z.array(HistoryEntry).max(12),
  invites: z.array(z.strictObject({ address: z.ipv4(), label: z.string(), joinUrl: z.url() })),
});
export type SavedTable = z.infer<typeof SavedTable>;
export type TableView = z.infer<typeof TableView>;
export type Player = z.infer<typeof Player>;
export type Update = z.infer<typeof Update>;
export type UpdateInput<T = Update> = T extends Update ? Omit<T, 'tableId' | 'revision'> : never;
