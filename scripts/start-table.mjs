import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Explicit data or content paths always select the operator's installation.
// Never mix saved sessions or their original content with a different pack.
const configured = [
  'DATA_DIR',
  'CONTENT_PACK',
  'PHYSICAL_PACK',
  'GENERATOR_PACK',
  'ADVENTURE_PACK',
  'SCENARIO_PACK',
  'MAP_PACK',
].some((key) => process.env['LOTR_' + key] !== undefined);
const local = resolve('.scratch', 'campaign-table');
if (!configured && existsSync(resolve(local, 'journey.json'))) {
  const sources = {
    LOTR_CONTENT_PACK: resolve(local, 'pack', 'catalog.json'),
    LOTR_PHYSICAL_PACK: resolve(local, 'pack', 'physical-content.json'),
    LOTR_GENERATOR_PACK: resolve(local, 'pack', 'map-generator.json'),
    LOTR_ADVENTURE_PACK: resolve(local, 'journey.json'),
  };
  if (!Object.values(sources).every((file) => existsSync(file))) {
    throw new Error('Pacchetto digitale incompleto. Verifica i file della campagna sul PC.');
  }
  Object.assign(process.env, sources);
  process.env.LOTR_DATA_DIR = resolve(local, 'partita');
  process.env.LOTR_RULES_DIR ??= resolve(local, '..', 'materials');
  process.env.LOTR_PORT ??= '4341';
  console.log('Campagna digitale per tre. Apri il tavolo sul PC e usa il QR dai telefoni.');
}
await import('../dist/host.mjs');
