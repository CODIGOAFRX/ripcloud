import { MAX_FILE_BYTES, PART_SIZE, type Env, type UserRow } from './env';
import { HttpError, json, newId, now, readJson, requireUser, str, type Ctx } from './http';
import { ownSong, songsWithVersions, type SongRow } from './library';

const EXTENSIONS: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
};

interface UploadRow {
  id: string;
  user_id: string;
  r2_upload_id: string;
  r2_key: string;
  size_bytes: number;
  filename: string;
  mime: string;
  song_id: string | null;
  created_at: number;
}

const tooBig = () =>
  new HttpError(413, 'El archivo pesa más de 100 MB, el máximo por canción. Exporta una versión más ligera (por ejemplo MP3 o M4A) y vuelve a subirla.');

function noRoom(user: UserRow, size: number, pending: number) {
  const free = Math.max(0, (user.quota_bytes ?? 0) - user.used_bytes - pending);
  return new HttpError(
    507,
    `No te queda espacio: este archivo ocupa ${mb(size)} y te quedan ${mb(free)} de tu cuota. Borra alguna canción o versión para hacer sitio.`,
  );
}

function mb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
}

function extension(filename: string): string {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i + 1).toLowerCase() : '';
}

async function pendingBytes(env: Env, userId: string, exceptId?: string): Promise<number> {
  const row = await env.DB.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS n FROM uploads WHERE user_id = ? AND id != ?')
    .bind(userId, exceptId ?? '')
    .first<{ n: number }>();
  return row?.n ?? 0;
}

async function ownUpload(ctx: Ctx): Promise<UploadRow> {
  const user = requireUser(ctx);
  const up = await ctx.env.DB.prepare('SELECT * FROM uploads WHERE id = ? AND user_id = ?')
    .bind(ctx.params.id, user.id)
    .first<UploadRow>();
  if (!up) throw new HttpError(404, 'Esa subida ya no existe. Vuelve a intentarlo desde el principio.');
  return up;
}

export async function startUpload(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const body = await readJson<{ filename?: unknown; size?: unknown; mime?: unknown; songId?: unknown }>(ctx.request);
  const filename = str(body.filename, 'nombre de archivo', { min: 1, max: 255 });
  const size = Number(body.size);
  if (!Number.isFinite(size) || size <= 0 || !Number.isInteger(size)) {
    throw new HttpError(400, 'El tamaño del archivo no es válido.');
  }
  if (size > MAX_FILE_BYTES) throw tooBig();

  const ext = extension(filename);
  let mime = typeof body.mime === 'string' ? body.mime.toLowerCase().slice(0, 100) : '';
  if (!/^audio\/[a-z0-9.+-]+$/.test(mime)) {
    // Algunos navegadores no informan del tipo (o dicen octet-stream): se deduce de la extensión.
    const fromExt = EXTENSIONS[ext];
    if (!fromExt) {
      throw new HttpError(415, 'Ese archivo no es de audio. Sube MP3, M4A, AAC, WAV, FLAC, OGG, Opus o AIFF.');
    }
    mime = fromExt;
  }

  let songId: string | null = null;
  if (body.songId !== undefined && body.songId !== null && body.songId !== '') {
    songId = (await ownSong(ctx, String(body.songId))).id;
  }

  if (user.quota_bytes !== null) {
    const pending = await pendingBytes(ctx.env, user.id);
    if (user.used_bytes + pending + size > user.quota_bytes) throw noRoom(user, size, pending);
  }

  const id = newId();
  const key = `u/${user.id}/${id}${ext ? `.${ext}` : ''}`;
  const mp = await ctx.env.AUDIO.createMultipartUpload(key, { httpMetadata: { contentType: mime } });
  await ctx.env.DB.prepare(
    'INSERT INTO uploads (id, user_id, r2_upload_id, r2_key, size_bytes, filename, mime, song_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, user.id, mp.uploadId, key, size, filename, mime, songId, now())
    .run();
  return json({ uploadId: id, partSize: PART_SIZE, partCount: Math.max(1, Math.ceil(size / PART_SIZE)) }, 201);
}

export async function uploadPart(ctx: Ctx): Promise<Response> {
  const up = await ownUpload(ctx);
  const n = Number(ctx.params.n);
  const partCount = Math.max(1, Math.ceil(up.size_bytes / PART_SIZE));
  if (!Number.isInteger(n) || n < 1 || n > partCount) {
    throw new HttpError(400, `El número de parte debe estar entre 1 y ${partCount}.`);
  }
  const declared = Number(ctx.request.headers.get('content-length') ?? '0');
  if (declared > PART_SIZE) throw new HttpError(413, 'Cada parte puede pesar como mucho 8 MB.');
  const data = await ctx.request.arrayBuffer();
  if (data.byteLength === 0) throw new HttpError(400, 'La parte llegó vacía. Reintenta la subida.');
  if (data.byteLength > PART_SIZE) throw new HttpError(413, 'Cada parte puede pesar como mucho 8 MB.');
  const mp = ctx.env.AUDIO.resumeMultipartUpload(up.r2_key, up.r2_upload_id);
  const part = await mp.uploadPart(n, data);
  return json({ partNumber: part.partNumber, etag: part.etag });
}

export async function abortUpload(ctx: Ctx): Promise<Response> {
  const up = await ownUpload(ctx);
  try {
    await ctx.env.AUDIO.resumeMultipartUpload(up.r2_key, up.r2_upload_id).abort();
  } catch {
    // Ya abortada o completada: lo importante es limpiar la fila.
  }
  await ctx.env.DB.prepare('DELETE FROM uploads WHERE id = ?').bind(up.id).run();
  return json({ ok: true });
}

function cleanPeaks(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1000) return null;
  const out: number[] = [];
  for (const p of value) {
    const n = Number(p);
    if (!Number.isFinite(n)) return null;
    out.push(Math.round(Math.min(1, Math.max(0, n)) * 1000) / 1000);
  }
  return JSON.stringify(out);
}

function titleFromFilename(filename: string): string {
  return filename.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 200) || 'Sin título';
}

export async function completeUpload(ctx: Ctx): Promise<Response> {
  const user = requireUser(ctx);
  const up = await ownUpload(ctx);
  const body = await readJson<{
    parts?: unknown;
    title?: unknown;
    artist?: unknown;
    label?: unknown;
    durationS?: unknown;
    peaks?: unknown;
  }>(ctx.request);
  if (!Array.isArray(body.parts) || body.parts.length === 0) throw new HttpError(400, 'Faltan las partes de la subida.');
  const parts = body.parts.map((p: { partNumber?: unknown; etag?: unknown }) => ({
    partNumber: Number(p.partNumber),
    etag: String(p.etag ?? ''),
  }));

  const mp = ctx.env.AUDIO.resumeMultipartUpload(up.r2_key, up.r2_upload_id);
  let object: R2Object;
  try {
    object = await mp.complete(parts);
  } catch {
    throw new HttpError(400, 'No se pudo unir el archivo: falta alguna parte. Vuelve a subirlo.');
  }

  const discard = async (err: HttpError) => {
    await ctx.env.AUDIO.delete(up.r2_key);
    await ctx.env.DB.prepare('DELETE FROM uploads WHERE id = ?').bind(up.id).run();
    return err;
  };

  // Segunda comprobación con el tamaño real del objeto en R2.
  const realSize = object.size;
  if (realSize > MAX_FILE_BYTES) throw await discard(tooBig());
  const fresh = await ctx.env.DB.prepare('SELECT quota_bytes, used_bytes FROM users WHERE id = ?')
    .bind(user.id)
    .first<{ quota_bytes: number | null; used_bytes: number }>();
  if (fresh && fresh.quota_bytes !== null && fresh.used_bytes + realSize > fresh.quota_bytes) {
    throw await discard(noRoom({ ...user, ...fresh }, realSize, 0));
  }

  const durationS = Number(body.durationS);
  const peaks = cleanPeaks(body.peaks);
  const versionId = newId();
  const t = now();
  let song: SongRow;
  const stmts: D1PreparedStatement[] = [];

  if (up.song_id) {
    const existing = await ctx.env.DB.prepare('SELECT * FROM songs WHERE id = ? AND user_id = ?')
      .bind(up.song_id, user.id)
      .first<SongRow>();
    if (!existing) throw await discard(new HttpError(404, 'La canción a la que ibas a añadir la versión ya no existe.'));
    const countRow = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM versions WHERE song_id = ?').bind(existing.id).first<{ n: number }>();
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 60) : `Versión ${(countRow?.n ?? 0) + 1}`;
    song = { ...existing, active_version_id: versionId };
    stmts.push(
      ctx.env.DB.prepare(
        'INSERT INTO versions (id, song_id, user_id, label, r2_key, size_bytes, mime, duration_s, peaks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(versionId, existing.id, user.id, label, up.r2_key, realSize, up.mime, Number.isFinite(durationS) ? durationS : null, peaks, t),
      ctx.env.DB.prepare('UPDATE songs SET active_version_id = ? WHERE id = ?').bind(versionId, existing.id),
    );
  } else {
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : titleFromFilename(up.filename);
    const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 200) : '';
    const label = typeof body.label === 'string' && body.label.trim() ? body.label.trim().slice(0, 60) : 'Original';
    song = { id: newId(), user_id: user.id, title, artist, active_version_id: versionId, cover_key: null, cover_bytes: 0, created_at: t };
    stmts.push(
      ctx.env.DB.prepare('INSERT INTO songs (id, user_id, title, artist, active_version_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(
        song.id,
        user.id,
        title,
        artist,
        versionId,
        t,
      ),
      ctx.env.DB.prepare(
        'INSERT INTO versions (id, song_id, user_id, label, r2_key, size_bytes, mime, duration_s, peaks, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).bind(versionId, song.id, user.id, label, up.r2_key, realSize, up.mime, Number.isFinite(durationS) ? durationS : null, peaks, t),
    );
  }
  stmts.push(
    ctx.env.DB.prepare('UPDATE users SET used_bytes = used_bytes + ? WHERE id = ?').bind(realSize, user.id),
    ctx.env.DB.prepare('DELETE FROM uploads WHERE id = ?').bind(up.id),
  );
  await ctx.env.DB.batch(stmts);
  const [dto] = await songsWithVersions(ctx.env, [song]);
  return json({ song: dto, versionId }, 201);
}

/** Subidas abandonadas hace más de un día: se abortan para no dejar partes huérfanas en R2. */
export async function sweepStaleUploads(env: Env): Promise<void> {
  const { results } = await env.DB.prepare('SELECT * FROM uploads WHERE created_at < ? LIMIT 20')
    .bind(now() - 24 * 3600 * 1000)
    .all<UploadRow>();
  for (const up of results) {
    try {
      await env.AUDIO.resumeMultipartUpload(up.r2_key, up.r2_upload_id).abort();
    } catch {
      /* nada que abortar */
    }
    await env.DB.prepare('DELETE FROM uploads WHERE id = ?').bind(up.id).run();
  }
}
