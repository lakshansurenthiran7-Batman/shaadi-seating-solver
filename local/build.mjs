// Bundles the real Lambda handlers from amplify/functions into local/build/ for SAM CLI.
import { build } from 'esbuild';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'build');
rmSync(out, { recursive: true, force: true });
const fns = ['score-hall', 'solve-plan', 'repair-plan', 'check-rules', 'start-reseat', 'get-reseat'];
for (const fn of fns) {
  await build({
    entryPoints: [join(root, 'amplify/functions', fn, 'handler.ts')],
    bundle: true, platform: 'node', target: 'node20', format: 'cjs',
    outfile: join(out, fn, 'index.js'), logLevel: 'error',
  });
}
await build({ entryPoints: [join(root, 'amplify/functions/shared/solver.ts')], bundle: true, platform: 'node', target: 'node20', format: 'cjs', outfile: join(out, 'solver', 'index.js'), logLevel: 'error' });
// The repo is an ES module package; these bundles are CommonJS, as Lambda expects.
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'package.json'), '{ "type": "commonjs" }\n');
for (const fn of fns) writeFileSync(join(out, fn, 'package.json'), '{ "type": "commonjs" }\n');
console.log('Built Lambda functions:', fns.join(', '));
