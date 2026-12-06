// Convierte una cuenta en administradora y le quita el límite de cuota.
//   npm run admin -- <usuario>             → D1 local de desarrollo
//   npm run admin -- <usuario> --remote    → D1 remota (producción)
import { sqlString, wrangler } from './lib.mjs';

const args = process.argv.slice(2);
const username = args.find((a) => !a.startsWith('--'));
if (!username || !/^[a-z0-9_.-]{3,32}$/.test(username)) {
  console.error('Uso: npm run admin -- <usuario> [--remote]');
  process.exit(1);
}
const where = args.includes('--remote') ? '--remote' : '--local';
const sql = `UPDATE users SET role = 'admin', quota_bytes = NULL WHERE username = ${sqlString(username)} AND role != 'demo';`;
const out = wrangler(['d1', 'execute', 'ripcloud-db', where, '--json', '--command', sql], { capture: true });
let changes = 0;
try {
  changes = JSON.parse(out)[0]?.meta?.changes ?? 0;
} catch {
  /* salida inesperada */
}
if (changes === 0) {
  console.error(`No se cambió nada: «${username}» no existe en la base ${where === '--local' ? 'local' : 'remota'} (o es la cuenta demo). Regístrate primero en la web.`);
  process.exit(1);
}
console.log(`Listo: «${username}» es administrador y no tiene límite de cuota (${where === '--local' ? 'local' : 'remoto'}).`);
