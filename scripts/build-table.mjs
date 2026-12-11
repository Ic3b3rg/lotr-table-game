import { build } from 'esbuild';
import { cp, mkdir } from 'node:fs/promises';

await mkdir('dist/companion-public', { recursive: true });
await build({
  entryPoints: ['src/companion/main.ts'],
  bundle: true,
  packages: 'external',
  platform: 'node',
  format: 'esm',
  target: 'node24',
  outfile: 'dist/companion.mjs',
});
await build({
  entryPoints: ['src/client/companion/app.ts'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: ['safari15', 'chrome100'],
  minify: true,
  outfile: 'dist/companion-public/app.js',
});
await cp('src/client/companion/index.html', 'dist/companion-public/index.html');
await cp('src/client/companion/style.css', 'dist/companion-public/style.css');
