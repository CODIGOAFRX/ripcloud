// Servidor de desarrollo: compila la interfaz, aplica las migraciones a la D1 local
// y arranca `wrangler dev` (D1 y R2 locales en .wrangler/) en http://127.0.0.1:8110.
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, wrangler } from './lib.mjs';

const PORT = process.env.PORT ?? '8110';

const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
const build = spawnSync(process.execPath, [vite, 'build'], { cwd: ROOT, stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);

wrangler(['d1', 'migrations', 'apply', 'ripcloud-db', '--local']);

console.log(`\nRIPCLOUD en http://127.0.0.1:${PORT}/proyecto/ripcloud/\n`);
const child = spawn(
  process.execPath,
  [join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'dev', '--port', PORT, '--ip', '127.0.0.1'],
  { cwd: ROOT, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } },
);
const stop = () => child.kill();
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
child.on('exit', (code) => process.exit(code ?? 0));
