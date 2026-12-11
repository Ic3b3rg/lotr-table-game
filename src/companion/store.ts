import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ApiError } from '../server/errors';
import { Player, SavedTable, Table, type Update } from './protocol';

const hash = (code: string) => createHash('sha256').update(code).digest('hex');
export const publicTable = (table: SavedTable) =>
  Table.parse({ ...table, players: table.players.map(publicPlayer) });

function publicPlayer({ id, name, inspiration, damage, fear }: Player): Player {
  return { id, name, inspiration, damage, fear };
}

export class TableStore {
  readonly secret: string;
  private readonly db: DatabaseSync;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(join(directory, 'companion.sqlite'));
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA busy_timeout=1000;
      CREATE TABLE IF NOT EXISTS tables (
        sequence INTEGER PRIMARY KEY,
        id TEXT UNIQUE NOT NULL,
        data TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
    `);
    this.transaction(() => {
      if (!this.db.prepare('SELECT sequence FROM tables LIMIT 1').get()) this.insertTable();
      this.db
        .prepare("INSERT OR IGNORE INTO settings VALUES ('cookie-secret', ?)")
        .run(randomBytes(32).toString('hex'));
    });
    const row = this.db.prepare("SELECT value FROM settings WHERE key='cookie-secret'").get();
    if (typeof row?.value !== 'string') throw new Error('Chiave del tavolo non disponibile.');
    this.secret = row.value;
  }

  private transaction<T>(change: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = change();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  read(): SavedTable {
    const row = this.db.prepare('SELECT data FROM tables ORDER BY sequence DESC LIMIT 1').get();
    if (typeof row?.data !== 'string') throw new Error('Salvataggio del tavolo non disponibile.');
    return SavedTable.parse(JSON.parse(row.data));
  }

  history() {
    return this.db
      .prepare('SELECT data FROM tables ORDER BY sequence DESC LIMIT 12 OFFSET 1')
      .all()
      .map((row) => {
        if (typeof row.data !== 'string') throw new Error('Storico del tavolo non disponibile.');
        const { id, title, round, finishedAt, outcome } = SavedTable.parse(JSON.parse(row.data));
        return { id, title, round, finishedAt, outcome };
      });
  }

  private insertTable() {
    const table: SavedTable = {
      id: randomUUID(),
      revision: 0,
      title: '',
      status: 'setup',
      startedAt: null,
      finishedAt: null,
      round: 0,
      activePlayerId: null,
      threat: 0,
      note: '',
      outcome: null,
      players: [],
    };
    this.db
      .prepare('INSERT INTO tables (id, data) VALUES (?, ?)')
      .run(table.id, JSON.stringify(table));
    return table;
  }

  private save(table: SavedTable) {
    table.revision++;
    this.db.prepare('UPDATE tables SET data=? WHERE id=?').run(JSON.stringify(table), table.id);
    return table;
  }

  join(tableId: string, name: string, code: string) {
    return this.transaction(() => {
      const table = this.read();
      requireTable(table, tableId);
      const codeHash = hash(code);
      const existing = table.players.find((player) => player.codeHash === codeHash);
      if (existing?.name === name) return publicPlayer(existing);
      if (existing)
        throw new ApiError(409, 'CODE_IN_USE', 'Questo codice appartiene a un altro posto.');
      if (table.status !== 'setup' || table.players.length >= 5)
        throw new ApiError(
          409,
          'TABLE_CLOSED',
          'Gli ingressi sono chiusi. Puoi recuperare un posto esistente.',
        );
      const player = { id: randomUUID(), name, codeHash, inspiration: 0, damage: 0, fear: 0 };
      table.players.push(player);
      this.save(table);
      return publicPlayer(player);
    });
  }

  recover(tableId: string, code: string) {
    const table = this.read();
    requireTable(table, tableId);
    const player = table.players.find((item) => item.codeHash === hash(code));
    if (!player) throw new ApiError(401, 'INVALID_CODE', 'Codice personale non riconosciuto.');
    return publicPlayer(player);
  }

  update(command: Update, isHost: boolean, viewerId: string | null) {
    return this.transaction(() => {
      const table = this.read();
      requireTable(table, command.tableId);
      if (command.type === 'counter') {
        const player = table.players.find((item) => item.id === viewerId);
        if (!player)
          throw new ApiError(401, 'SEAT_REQUIRED', 'Entra per aggiornare la tua scheda.');
        requirePlaying(table);
        requireRevision(table, command.revision);
        const value = player[command.counter] + command.delta;
        if (value < 0 || value > 999)
          throw new ApiError(422, 'COUNTER_OUT_OF_RANGE', 'Il contatore deve restare tra 0 e 999.');
        player[command.counter] = value;
        return this.save(table);
      }
      if (!isHost) throw new ApiError(403, 'HOST_REQUIRED', 'Usa la vista principale sul PC.');
      requireRevision(table, command.revision);
      if (command.type === 'new-table') {
        if (table.status !== 'finished')
          throw new ApiError(
            409,
            'TABLE_IN_PROGRESS',
            'Concludi la partita per aprire un nuovo tavolo.',
          );
        return this.insertTable();
      }
      if (command.type === 'remove-seat') {
        if (table.status !== 'setup')
          throw new ApiError(409, 'TABLE_CLOSED', 'I posti sono già confermati.');
        const position = table.players.findIndex(({ id }) => id === command.playerId);
        if (position === -1) throw new ApiError(422, 'PLAYER_MISSING', 'Il posto è già libero.');
        table.players.splice(position, 1);
        return this.save(table);
      }
      if (command.type === 'start') {
        if (table.status !== 'setup' || table.players.length !== command.playerCount)
          throw new ApiError(
            409,
            'PLAYERS_MISSING',
            'Controlla che siano entrati tutti i giocatori previsti.',
          );
        table.status = 'playing';
        table.title = command.title;
        table.startedAt = new Date().toISOString();
        table.round = 1;
        return this.save(table);
      }
      requirePlaying(table);
      switch (command.type) {
        case 'turn':
          if (command.playerId !== null && !table.players.some(({ id }) => id === command.playerId))
            throw new ApiError(422, 'PLAYER_MISSING', 'Scegli un giocatore collegato al tavolo.');
          table.activePlayerId = command.playerId;
          break;
        case 'next-round':
          table.round++;
          table.activePlayerId = null;
          break;
        case 'status':
          table.threat = command.threat;
          table.note = command.note;
          break;
        case 'finish':
          table.status = 'finished';
          table.outcome = command.outcome;
          table.finishedAt = new Date().toISOString();
          table.activePlayerId = null;
          break;
      }
      return this.save(table);
    });
  }

  close() {
    this.db.close();
  }
}

function requireTable(table: SavedTable, id: string) {
  if (table.id !== id)
    throw new ApiError(
      409,
      'TABLE_CHANGED',
      'Il PC ha aperto un altro tavolo. Ricarica la pagina.',
    );
}

function requireRevision(table: SavedTable, revision: number) {
  if (table.revision !== revision)
    throw new ApiError(409, 'TABLE_UPDATED', 'Il tavolo è stato aggiornato. Controlla e riprova.');
}

function requirePlaying(table: SavedTable) {
  if (table.status !== 'playing')
    throw new ApiError(409, 'TABLE_NOT_PLAYING', 'La partita deve essere in corso.');
}
