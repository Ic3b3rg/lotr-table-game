import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import QRCode from 'qrcode';
import { z } from 'zod';
import { ApiError } from '../server/errors';
import { headers, input, json } from '../server/http';
import { addresses } from '../server/network';
import { Join, Recover, Update, type SavedTable } from './protocol';
import { TableStore, publicTable } from './store';

function dataDirectory() {
  if (process.env.TABLE_DATA_DIR) return resolve(process.env.TABLE_DATA_DIR);
  if (process.platform === 'darwin')
    return join(homedir(), 'Library', 'Application Support', 'TavoloCompagnia');
  if (process.platform === 'win32')
    return join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'TavoloCompagnia');
  return join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), 'tavolo-compagnia');
}

const { bind, port: configuredPort } = z
  .object({
    bind: z.enum(['0.0.0.0', '127.0.0.1']),
    port: z.coerce.number().int().min(0).max(65535),
  })
  .parse({ bind: process.env.TABLE_BIND ?? '0.0.0.0', port: process.env.TABLE_PORT ?? 4318 });
process.umask(0o077);
const store = new TableStore(dataDirectory());
let port = configuredPort;

function sign(tableId: string, playerId: string) {
  return createHmac('sha256', store.secret).update(`${tableId}:${playerId}`).digest('base64url');
}

function setSeat(res: ServerResponse, tableId: string, playerId: string) {
  res.setHeader(
    'set-cookie',
    `table-seat=${playerId}.${sign(tableId, playerId)}; Path=/api; Max-Age=31536000; HttpOnly; SameSite=Strict`,
  );
}

function viewer(req: IncomingMessage, table: SavedTable) {
  const seat = req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('table-seat='))
    ?.slice('table-seat='.length);
  if (!seat) return null;
  const [id, signature, extra] = seat.split('.');
  if (!id || !signature || extra !== undefined || !table.players.some((player) => player.id === id))
    return null;
  const supplied = Buffer.from(signature);
  const expected = Buffer.from(sign(table.id, id));
  return supplied.length === expected.length && timingSafeEqual(supplied, expected) ? id : null;
}

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/join', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
]);

const attempts = new Map<string, { count: number; endsAt: number }>();
function limitSeatAttempts(address: string) {
  const now = Date.now();
  for (const [key, bucket] of attempts) if (bucket.endsAt <= now) attempts.delete(key);
  const bucket = attempts.get(address) ?? { count: 0, endsAt: now + 60_000 };
  if (bucket.count >= 30 || (!attempts.has(address) && attempts.size >= 256))
    throw new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Attendi un minuto prima di riprovare.');
  bucket.count++;
  attempts.set(address, bucket);
}

const server = createServer(async (req, res) => {
  headers(res);
  try {
    const host = req.headers.host ?? '';
    const table = store.read();
    const invites = addresses(port, table.id, bind);
    const allowed = ['127.0.0.1', 'localhost', ...invites.map(({ address }) => address)];
    const hostAddress = allowed.find(
      (address) => host === `${address}:${port}` || (port === 80 && host === address),
    );
    if (!hostAddress) throw new ApiError(403, 'HOST_DENIED', 'Apri l’indirizzo indicato dal PC.');
    const origin = new URL(`http://${hostAddress}:${port}`).origin;
    if (req.headers.origin && req.headers.origin !== origin)
      throw new ApiError(403, 'ORIGIN_DENIED', 'Apri direttamente il tavolo.');
    const { pathname, searchParams } = new URL(req.url ?? '/', origin);
    const isHost =
      req.socket.remoteAddress === '127.0.0.1' && req.socket.localAddress === '127.0.0.1';
    const viewerId = viewer(req, table);

    if (req.method === 'GET') {
      if (pathname === '/api/table')
        return json(res, {
          table: publicTable(table),
          viewerId,
          isHost,
          history: isHost ? store.history() : [],
          invites: isHost ? invites : [],
        });
      if (pathname === '/api/qr') {
        const invite =
          isHost &&
          searchParams.get('session') === table.id &&
          invites.find(({ address }) => address === searchParams.get('address'));
        if (!invite) throw new ApiError(404, 'INVITE_MISSING', 'Indirizzo Wi-Fi non disponibile.');
        const image = await QRCode.toString(invite.joinUrl, { type: 'svg', width: 224, margin: 4 });
        res.writeHead(200, { 'content-type': 'image/svg+xml' });
        return res.end(image);
      }
      const file = files.get(pathname);
      if (file) {
        const [filename, mime] = file;
        const content = await readFile(new URL(`./companion-public/${filename}`, import.meta.url));
        res.writeHead(200, { 'content-type': `${mime}; charset=utf-8` });
        return res.end(content);
      }
    }

    if (req.method === 'POST') {
      if (pathname === '/api/join' || pathname === '/api/recover') {
        limitSeatAttempts(req.socket.remoteAddress ?? 'unknown');
        if (pathname === '/api/join') {
          const { tableId, name, code } = await input(req, Join, 4096);
          const player = store.join(tableId, name, code);
          setSeat(res, tableId, player.id);
          return json(res, { player }, 201);
        }
        const { tableId, code } = await input(req, Recover, 4096);
        const player = store.recover(tableId, code);
        setSeat(res, tableId, player.id);
        return json(res, { player });
      }
      if (pathname === '/api/update') {
        const command = await input(req, Update, 4096);
        const updated = store.update(command, isHost, viewerId);
        return json(res, { table: publicTable(updated) });
      }
    }
    throw new ApiError(404, 'NOT_FOUND', 'Questa pagina non esiste.');
  } catch (error) {
    if (error instanceof ApiError)
      return json(res, { error: { code: error.code, message: error.message } }, error.status);
    console.error(
      'Richiesta non completata:',
      error instanceof Error ? error.message : 'errore sconosciuto',
    );
    return json(
      res,
      { error: { code: 'INTERNAL_ERROR', message: 'Il PC non ha completato la richiesta.' } },
      500,
    );
  }
});
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.on('error', (error) => {
  console.error('Impossibile avviare il tavolo:', error.message);
  store.close();
  process.exitCode = 1;
});
server.listen(configuredPort, bind, () => {
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Indirizzo del tavolo non disponibile.');
  port = address.port;
  console.log(`HOST_READY http://127.0.0.1:${port}`);
  console.log('Per fermare il tavolo premi Ctrl+C.');
});
function stop() {
  server.close(() => store.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
