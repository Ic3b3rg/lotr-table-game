import { spawn } from 'node:child_process';
import { once } from 'node:events';

export async function companionHost(directory, bind = '127.0.0.1', port = '0') {
  const proc = spawn(process.execPath, ['dist/companion.mjs'], {
    env: { ...process.env, TABLE_DATA_DIR: directory, TABLE_PORT: port, TABLE_BIND: bind },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let diagnostics = '';
  proc.stderr.on('data', (chunk) => (diagnostics += chunk));
  let timer;
  try {
    const url = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Host startup timed out: ' + diagnostics)), 8000);
      proc.on('error', reject);
      proc.on('exit', (code) => reject(new Error('Host exited ' + code + ': ' + diagnostics)));
      proc.stdout.on('data', (chunk) => {
        const match = String(chunk).match(/HOST_READY (http:\/\/[^\s]+)/);
        if (match) resolve(match[1]);
      });
    });
    async function request(path, body, cookie) {
      return fetch(url + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          connection: 'close',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(cookie ? { cookie } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    }
    return {
      url,
      request,
      async stop() {
        if (proc.exitCode !== null || proc.signalCode !== null) return;
        const exited = once(proc, 'exit');
        proc.kill();
        await exited;
      },
    };
  } catch (error) {
    proc.kill();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
