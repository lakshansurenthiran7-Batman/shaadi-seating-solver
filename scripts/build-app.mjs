// Bundles the booking portal (web/app) into public/app/ for both the AWS site and the Claude artifact.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
rmSync('public/app', { recursive: true, force: true });
await build({
  entryPoints: ['web/app/entry.ts'], bundle: true, splitting: true, format: 'esm', outdir: 'public/app',
  target: 'es2022', minify: true, sourcemap: false, chunkNames: 'chunk-[hash]', logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
});
