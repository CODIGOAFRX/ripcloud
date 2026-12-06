// Utilidades compartidas por los scripts de Node (sin dependencias).
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WRANGLER = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

/** Ejecuta wrangler con el Node actual (evita depender de npx o del shell). */
export function wrangler(args, { capture = false } = {}) {
  const res = spawnSync(process.execPath, [WRANGLER, ...args], {
    cwd: ROOT,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
  });
  if (res.status !== 0) {
    if (capture) process.stderr.write(res.stdout + res.stderr);
    throw new Error(`wrangler ${args.slice(0, 3).join(' ')} terminó con código ${res.status}`);
  }
  return res.stdout;
}

export function sqlString(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return String(value);
  return `'${String(value).replace(/'/g, "''")}'`;
}
