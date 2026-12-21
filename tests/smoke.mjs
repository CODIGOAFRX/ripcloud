// Prueba de humo de la API de RIPCLOUD contra un servidor local (`npm run dev`).
// Uso: RIPCLOUD_URL=http://127.0.0.1:8110/proyecto/ripcloud node tests/smoke.mjs
// Deja en la base dos usuarios de prueba (smoke_* y amigo_*): bórralos si la apuntas a producción.
import { deflateSync, crc32 } from 'node:zlib';

const BASE = (process.env.RIPCLOUD_URL ?? 'http://localhost:8110/proyecto/ripcloud').replace(/\/$/, '');
const API = `${BASE}/api`;
let failures = 0;

function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${name}${!ok && detail ? ` — ${detail}` : ''}`);
  return ok;
}

function client() {
  let cookie = '';
  return async (method, path, { json, body, headers = {} } = {}) => {
    const h = { ...headers };
    if (cookie) h.cookie = cookie;
    if (json !== undefined) { h['content-type'] = 'application/json'; body = JSON.stringify(json); }
    const res = await fetch(`${API}${path}`, { method, headers: h, body });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    let data = null;
    const ct = res.headers.get('content-type') ?? '';
    if (ct.includes('json')) data = await res.json().catch(() => null);
    else await res.arrayBuffer();
    return { status: res.status, headers: res.headers, data };
  };
}

function makeWav(seconds = 0.5, rate = 8000) {
  const n = Math.floor(seconds * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), 44 + i * 2);
  return buf;
}

function makePng() {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.from([0, 200, 30, 30, 200, 30, 30, 0, 200, 30, 30, 200, 30, 30]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function main() {
  const api = client();
  const username = `smoke_${Math.random().toString(36).slice(2, 10)}`;
  const password = 'smoke-pass-123';

  let r = await api('POST', '/auth/register', { json: { username, password } });
  check('registro de usuario', r.status === 201, `HTTP ${r.status}`);
  r = await api('POST', '/auth/login', { json: { username, password } });
  check('login', r.status === 200, `HTTP ${r.status}`);
  r = await api('GET', '/library');
  const used0 = r.data?.user?.usedBytes;
  check('/library con cuota de 100 MB', r.status === 200 && r.data?.user?.quotaBytes === 104857600, JSON.stringify(r.data));

  const wav = makeWav();
  r = await api('POST', '/uploads', { json: { filename: 'smoke.wav', size: wav.length, mime: 'audio/wav' } });
  const uploadId = r.data?.uploadId;
  let songId, versionId;
  if (check('iniciar subida', r.status === 201 && uploadId, `HTTP ${r.status} ${JSON.stringify(r.data)}`)) {
    const p = await api('PUT', `/uploads/${uploadId}/parts/1`, { body: wav, headers: { 'content-type': 'application/octet-stream' } });
    const c = await api('POST', `/uploads/${uploadId}/complete`, {
      json: { parts: [{ partNumber: p.data?.partNumber ?? 1, etag: p.data?.etag }], title: 'Humo', artist: 'Tester', durationS: 0.5, peaks: [0.5, 0.5] },
    });
    songId = c.data?.songId; versionId = c.data?.versionId;
    check('completar subida multiparte', c.status === 201 && songId && versionId, `HTTP ${c.status} ${JSON.stringify(c.data)}`);
  }
  r = await api('GET', '/library');
  check('la canción aparece en la biblioteca', r.status === 200 && (r.data?.songs ?? []).some((s) => s.id === songId), `HTTP ${r.status}`);

  r = await api('GET', `/versions/${versionId}/stream`, { headers: { range: 'bytes=0-99' } });
  check('stream con Range → 206 y Content-Range', r.status === 206 && r.headers.get('content-range') === `bytes 0-99/${wav.length}`,
    `HTTP ${r.status} Content-Range=${r.headers.get('content-range')}`);

  r = await api('POST', '/uploads', { json: { filename: 'big.wav', size: 101 * 1024 * 1024, mime: 'audio/wav' } });
  check('subida de 101 MB → 413', r.status === 413, `HTTP ${r.status}`);

  r = await api('POST', '/releases', { json: { title: 'Álbum de humo', kind: 'album' } });
  const releaseId = r.data?.id;
  check('crear lanzamiento tipo álbum', (r.status === 201 || r.status === 200) && releaseId, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await api('PUT', `/releases/${releaseId}/cover`, { body: makePng(), headers: { 'content-type': 'image/png' } });
  const cover = r.data?.cover;
  check('subir portada PNG', r.status === 200 && cover, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await api('GET', `/covers/${cover}`);
  check('GET portada → 200 imagen', r.status === 200 && (r.headers.get('content-type') ?? '').startsWith('image/'),
    `HTTP ${r.status} ${r.headers.get('content-type')}`);

  // ── Compartir el lanzamiento con otro usuario registrado ──
  r = await api('PUT', `/releases/${releaseId}/items`, { json: { songIds: [songId] } });
  check('añadir la canción al lanzamiento', r.status === 200, `HTTP ${r.status}`);
  r = await api('POST', '/uploads', { json: { filename: 'dentro.wav', size: wav.length, mime: 'audio/wav' } });
  const inner = r.data?.uploadId;
  const ip = await api('PUT', `/uploads/${inner}/parts/1`, { body: wav, headers: { 'content-type': 'application/octet-stream' } });
  const ic = await api('POST', `/uploads/${inner}/complete`, { json: { parts: [{ partNumber: 1, etag: ip.data?.etag }], releaseId } });
  r = await api('GET', '/library');
  const rel = (r.data?.releases ?? []).find((x) => x.id === releaseId);
  check('subir dentro del lanzamiento la añade al final', ic.status === 201 && rel?.songIds?.join() === [songId, ic.data?.songId].join(), JSON.stringify(rel?.songIds));
  await api('DELETE', `/songs/${ic.data?.songId}`);
  const friend = client();
  const friendName = `amigo_${Math.random().toString(36).slice(2, 10)}`;
  r = await friend('POST', '/auth/register', { json: { username: friendName, password } });
  const friendId = r.data?.user?.id;
  check('registro del segundo usuario', r.status === 201 && friendId, `HTTP ${r.status}`);
  r = await api('POST', `/releases/${releaseId}/members`, { json: { username: 'no_existe_nadie_asi' } });
  check('compartir con usuario inexistente → 404', r.status === 404, `HTTP ${r.status}`);
  r = await api('POST', `/releases/${releaseId}/members`, { json: { username: friendName.toUpperCase() } });
  check('el dueño comparte el lanzamiento (sin distinguir mayúsculas)', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  r = await friend('GET', '/library');
  const seen = (r.data?.releases ?? []).find((x) => x.id === releaseId);
  check('el miembro lo ve en sus lanzamientos con shared:true y owner', seen?.shared === true && seen?.owner === username, JSON.stringify(seen));
  r = await friend('GET', '/library');
  check('la canción compartida sale en su biblioteca', (r.data?.songs ?? []).some((x) => x.id === songId && x.shared === true), `HTTP ${r.status}`);
  r = await friend('GET', `/versions/${versionId}/stream`, { headers: { range: 'bytes=0-99' } });
  check('el miembro hace stream → 206', r.status === 206, `HTTP ${r.status}`);
  r = await friend('GET', `/covers/${cover}`);
  check('el miembro ve la portada', r.status === 200, `HTTP ${r.status}`);
  r = await friend('GET', '/library');
  check('lo compartido no cuenta en su cuota', r.data?.user?.usedBytes === 0, JSON.stringify(r.data));
  r = await friend('PATCH', `/releases/${releaseId}`, { json: { title: 'Mío' } });
  check('el miembro recibe 403 al renombrar', r.status === 403, `HTTP ${r.status}`);
  r = await friend('DELETE', `/releases/${releaseId}`);
  check('el miembro recibe 403 al borrar', r.status === 403, `HTTP ${r.status}`);
  r = await api('DELETE', `/releases/${releaseId}/members/${friendId}`);
  check('el dueño lo quita', r.status === 200, `HTTP ${r.status}`);
  r = await friend('GET', '/library');
  check('el miembro deja de verlo', !(r.data?.releases ?? []).some((x) => x.id === releaseId), JSON.stringify(r.data));
  r = await friend('GET', `/versions/${versionId}/stream`, { headers: { range: 'bytes=0-99' } });
  check('y su stream da 403/404', r.status === 403 || r.status === 404, `HTTP ${r.status}`);

  r = await api('POST', '/shares', { json: { kind: 'song', targetId: songId } });
  const token = r.data?.token ?? r.data?.share?.token;
  check('compartir canción', (r.status === 201 || r.status === 200) && token, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  const pub = await fetch(`${API}/public/${token}/stream/${versionId}`, { headers: { range: 'bytes=0-99' } });
  await pub.arrayBuffer();
  check('stream público sin cookie', pub.status === 206 || pub.status === 200, `HTTP ${pub.status}`);

  // ── Enlaces legibles con metadatos Open Graph / Twitter Card ──
  const metaContent = (html, attr, key) => {
    const m = html.match(new RegExp(`<meta\\s+[^>]*${attr}="${key}"[^>]*content="([^"]*)"`, 'i'));
    return m ? m[1] : null;
  };
  const songShareRes = await fetch(`${BASE}/s/humo/${token}`);
  const songShareHtml = await songShareRes.text();
  const songOgUrl = metaContent(songShareHtml, 'property', 'og:url');
  const songOgDesc = metaContent(songShareHtml, 'property', 'og:description');
  check(
    'página compartida canción → 200 HTML con metadatos OG',
    songShareRes.status === 200 &&
      (songShareRes.headers.get('content-type') ?? '').includes('text/html') &&
      songShareHtml.includes('<title>Humo — Tester · RIPCLOUD</title>') &&
      metaContent(songShareHtml, 'property', 'og:title') === 'Humo — Tester · RIPCLOUD' &&
      metaContent(songShareHtml, 'property', 'og:type') === 'music.song' &&
      !!songOgDesc && songOgDesc.includes('Canción') && songOgDesc.includes(username) &&
      !!songOgUrl && songOgUrl.endsWith(`/s/humo/${token}`) &&
      !!metaContent(songShareHtml, 'property', 'og:image') &&
      metaContent(songShareHtml, 'name', 'twitter:card') === 'summary',
    `HTTP ${songShareRes.status} og:url=${songOgUrl} og:desc=${songOgDesc}`,
  );
  const songShareHead = await fetch(`${BASE}/s/humo/${token}`, { method: 'HEAD' });
  const songShareHeadBody = await songShareHead.text();
  check(
    'HEAD página compartida canción → 200 sin cuerpo',
    songShareHead.status === 200 &&
      (songShareHead.headers.get('content-type') ?? '').includes('text/html') &&
      songShareHeadBody === '',
    `HTTP ${songShareHead.status} len=${songShareHeadBody.length}`,
  );
  const staleSlugRes = await fetch(`${BASE}/s/titulo-antiguo/${token}`);
  const staleSlugHtml = await staleSlugRes.text();
  const staleOgUrl = metaContent(staleSlugHtml, 'property', 'og:url');
  check(
    'slug antiguo sigue abriendo y canonical apunta al actual',
    staleSlugRes.status === 200 && !!staleOgUrl && staleOgUrl.endsWith(`/s/humo/${token}`),
    `HTTP ${staleSlugRes.status} og:url=${staleOgUrl}`,
  );
  const tokenOnlyRes = await fetch(`${BASE}/s/${token}`);
  const tokenOnlyHtml = await tokenOnlyRes.text();
  check(
    'ruta corta /s/<token> sirve mismos metadatos',
    tokenOnlyRes.status === 200 && tokenOnlyHtml.includes('<title>Humo — Tester · RIPCLOUD</title>'),
    `HTTP ${tokenOnlyRes.status}`,
  );
  const missingShareRes = await fetch(`${BASE}/s/no-existe/token-que-no-existe`);
  const missingShareHtml = await missingShareRes.text();
  check(
    'enlace inexistente → 404 con noindex',
    missingShareRes.status === 404 &&
      metaContent(missingShareHtml, 'name', 'robots') === 'noindex' &&
      missingShareHtml.includes('Enlace no disponible'),
    `HTTP ${missingShareRes.status}`,
  );

  // Enlace público de lanzamiento con portada
  r = await api('POST', '/shares', { json: { kind: 'release', targetId: releaseId } });
  const relToken = r.data?.token;
  check('compartir lanzamiento', (r.status === 201 || r.status === 200) && relToken, `HTTP ${r.status} ${JSON.stringify(r.data)}`);
  const relShareRes = await fetch(`${BASE}/s/album-de-humo/${relToken}`);
  const relShareHtml = await relShareRes.text();
  const relOgImage = metaContent(relShareHtml, 'property', 'og:image');
  check(
    'página compartida lanzamiento → music.album y portada pública',
    relShareRes.status === 200 &&
      metaContent(relShareHtml, 'property', 'og:type') === 'music.album' &&
      (metaContent(relShareHtml, 'property', 'og:title') ?? '').includes('Álbum de humo') &&
      !!relOgImage && relOgImage.includes(`/api/public/${relToken}/covers/`),
    `HTTP ${relShareRes.status} og:image=${relOgImage}`,
  );
  if (relOgImage) {
    // wrangler dev reescribe request.url al dominio de `routes`; probamos la ruta contra BASE.
    const localImgUrl = `${new URL(BASE).origin}${new URL(relOgImage).pathname}`;
    const imgHead = await fetch(localImgUrl, { method: 'HEAD' });
    const imgGet = await fetch(localImgUrl);
    await imgGet.arrayBuffer();
    check(
      'portada pública responde 200 a HEAD y GET con cache-control public',
      imgHead.status === 200 &&
        (imgHead.headers.get('cache-control') ?? '').includes('public') &&
        imgGet.status === 200 &&
        (imgGet.headers.get('cache-control') ?? '').includes('public'),
      `HEAD ${imgHead.status} (${imgHead.headers.get('cache-control')}) GET ${imgGet.status} (${imgGet.headers.get('cache-control')})`,
    );
  }

  // Escapado HTML en metadatos
  await api('PATCH', `/songs/${songId}`, { json: { title: 'Humo <&> "test"' } });
  const escRes = await fetch(`${BASE}/s/humo-test/${token}`);
  const escHtml = await escRes.text();
  const escOgTitle = metaContent(escHtml, 'property', 'og:title');
  check(
    'metadatos OG escapan caracteres HTML',
    escRes.status === 200 &&
      escHtml.includes('&lt;&amp;&gt; &quot;test&quot;') &&
      !escHtml.includes('<title>Humo <&>') &&
      escOgTitle === 'Humo &lt;&amp;&gt; &quot;test&quot; — Tester · RIPCLOUD',
    `HTTP ${escRes.status} og:title=${escOgTitle}`,
  );
  await api('PATCH', `/songs/${songId}`, { json: { title: 'Humo' } });

  const demo = client();
  r = await demo('POST', '/auth/login', { json: { username: 'demo', password: 'demo' } });
  check('login demo', r.status === 200, `HTTP ${r.status}`);
  r = await demo('GET', '/library');
  const demoSongs = r.data?.songs ?? [];
  check('demo lista canciones', r.status === 200 && demoSongs.length > 0, `HTTP ${r.status}, ${demoSongs.length} canciones`);
  r = await demo('DELETE', `/songs/${demoSongs[0]?.id ?? 'x'}`);
  check('demo recibe 403 al borrar', r.status === 403, `HTTP ${r.status}`);

  r = await client()('GET', '/library');
  check('/library sin sesión → 200 con user null', r.status === 200 && r.data?.user === null, `HTTP ${r.status} ${JSON.stringify(r.data)}`);

  r = await api('GET', '/library');
  const usedBefore = r.data?.user?.usedBytes;
  r = await api('DELETE', `/songs/${songId}`);
  check('borrar canción propia', r.status === 200 || r.status === 204, `HTTP ${r.status}`);
  r = await api('GET', '/library');
  const usedAfter = r.data?.user?.usedBytes;
  check('borrar libera cuota (used_bytes baja)', usedAfter < usedBefore, `antes ${usedBefore}, después ${usedAfter} (inicio ${used0})`);
}

main()
  .catch((err) => { failures++; console.log(`FALLO excepción: ${err.message}`); })
  .finally(() => {
    console.log(failures ? `\n${failures} comprobación(es) fallida(s)` : '\nTodo OK');
    process.exit(failures ? 1 : 0);
  });
