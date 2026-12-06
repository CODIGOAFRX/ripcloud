# RIPCLOUD · especificación técnica

Nube personal de música inspirada en Samply. Producto en `PRODUCT.md`; dirección visual en `.impeccable/surfaces/`.

## Despliegue

- Cloudflare Worker `ripcloud` con rutas `pedrogomez.dev/proyecto/ripcloud*` y `www.pedrogomez.dev/proyecto/ripcloud*` (zona `pedrogomez.dev`), igual que `../poda/wrangler.jsonc`. `workers_dev: true`.
- Bindings: D1 `DB` (base `ripcloud-db`), R2 `AUDIO` (bucket `ripcloud-audio`), assets `ASSETS` desde `./dist`.
- La interfaz se compila con Vite (`base: '/proyecto/ripcloud/'`) a `dist/proyecto/ripcloud/`, porque el Worker recibe la ruta completa.
- `run_worker_first` para `/proyecto/ripcloud/api/*`; el resto lo sirven los assets. Enrutado del cliente con hash (`#/biblioteca`, `#/s/<token>`) para no depender de fallback SPA.
- Todo el código del Worker vive bajo el prefijo `/proyecto/ripcloud`; nada fuera de él.

## Datos (D1, migraciones en `migrations/`)

- `users(id, username UNIQUE, pass_hash, pass_salt, role 'user'|'admin'|'demo', quota_bytes NULL = sin límite, used_bytes, created_at)`
- `sessions(token_hash PK, user_id, expires_at)`; cookie `rc_session` HttpOnly, Secure, SameSite=Lax, Path=/proyecto/ripcloud, 30 días.
- `songs(id, user_id, title, artist, active_version_id, created_at)` — una canción agrupa versiones.
- `versions(id, song_id, user_id, label, r2_key, size_bytes, mime, duration_s, peaks JSON, created_at)`
- `playlists(id, user_id, name, created_at)`, `playlist_items(playlist_id, song_id, position)`
- `shares(token PK, user_id, kind 'song'|'playlist', target_id, created_at)` — enlace público, revocable.
- `uploads(id, user_id, r2_upload_id, r2_key, size_bytes, filename, mime, song_id NULL, created_at)` — subidas multiparte en curso.

## Reglas

- Cuota por defecto 100 MB (104 857 600 bytes). `quota_bytes NULL` = sin límite.
- Ningún archivo > 100 MB: se rechaza al iniciar la subida y otra vez al completarla con el tamaño real del objeto en R2.
- La cuota se comprueba al iniciar (usado + tamaño ≤ cuota) y al completar; si no cabe, se borra el objeto.
- Solo tipos `audio/*` (y extensiones mp3, m4a, aac, wav, flac, ogg, opus, aif, aiff).
- Contraseñas: PBKDF2-SHA256, 100 000 iteraciones (máximo en Workers), sal de 16 bytes, comparación en tiempo constante. Usuario 3–32 caracteres `[a-z0-9_.-]`, contraseña ≥ 8.
- Admin: `npm run admin -- <usuario>` ejecuta `wrangler d1 execute --remote` para poner `role='admin', quota_bytes=NULL`. El panel de admin permite crear cuentas (con o sin límite), cambiar la cuota de cualquiera y borrar cuentas.
- Cuenta `demo` (contraseña pública `demo`, botón "Entrar como demo" en el acceso): solo lectura en servidor (no sube, no borra, no cambia nada, sí reproduce y ve playlists y enlaces). Su contenido se siembra con `npm run seed:demo`: pistas sintetizadas por un script propio (sin derechos de terceros), codificadas con ffmpeg.
- Límite simple de intentos de acceso/registro por IP (p. ej. 10/min) en D1.

## API (`/proyecto/ripcloud/api`)

- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /me` (usuario, rol, cuota, usado)
- `GET /songs`, `PATCH /songs/:id` (título, artista, versión activa), `DELETE /songs/:id` (borra versiones y objetos R2, descuenta cuota)
- `DELETE /versions/:id`, `PATCH /versions/:id` (etiqueta)
- `GET /versions/:id/stream` — R2 con soporte de `Range` (206, `Content-Range`, `Accept-Ranges: bytes`), imprescindible en Safari/iOS.
- Subida multiparte: `POST /uploads` {filename, size, mime, songId?} → {uploadId, partSize}; `PUT /uploads/:id/parts/:n` (cuerpo binario, partes de 8 MB); `POST /uploads/:id/complete` {parts, title, artist, durationS, peaks}; `DELETE /uploads/:id` aborta. `songId` presente = nueva versión de esa canción.
- `GET/POST /playlists`, `PATCH/DELETE /playlists/:id`, `PUT /playlists/:id/items` (orden completo)
- `POST /shares` {kind, targetId} → token, `DELETE /shares/:token`, `GET /shares` (mías)
- Público: `GET /public/:token` (metadatos), `GET /public/:token/stream/:versionId`
- Admin: `GET /admin/users`, `POST /admin/users` {username, password, unlimited}, `PATCH /admin/users/:id` {quotaBytes|null}, `DELETE /admin/users/:id`

Errores JSON `{error: "mensaje en español"}` con el código HTTP adecuado (413 para tamaño, 507 o 403 para cuota).

## Lanzamientos y portadas

Pedido por Pedro: crear "álbumes" en dos modos.

- **Álbum**: una sola portada para todas sus canciones.
- **Singles**: colección estilo playlist de los singles que va a sacar; cada canción lleva su propia portada.
- Tablas: `releases(id, user_id, title, kind 'album'|'singles', cover_key, cover_bytes, release_date, created_at)`, `release_items(release_id, song_id, position)`, y `songs.cover_key`, `songs.cover_bytes`.
- Portada efectiva de una canción: álbum → la del lanzamiento; singles → la propia; sin ninguna → miniatura de onda.
- Portadas en R2 (`covers/<user>/<uuid>`), JPEG/PNG/WebP, máx. 5 MB, cuentan en la cuota. El cliente recorta a cuadrado y reescala a 1200 px antes de subir.
- API: `GET/POST /releases`, `GET/PATCH/DELETE /releases/:id`, `PUT /releases/:id/items`, `PUT/DELETE /releases/:id/cover`, `PUT/DELETE /songs/:id/cover`, `GET /covers/:key`. Compartir admite `kind 'release'`.
- Las portadas salen en listas, mini reproductor, vista reproduciendo y `artwork` de Media Session (pantalla de bloqueo).

## Cliente

- TypeScript sin framework. Vistas: acceso/registro, biblioteca (canciones), playlists, detalle de playlist, canción (versiones), subir (arrastrar y soltar + selector, progreso por archivo, varias a la vez), ajustes (cuota, cerrar sesión), admin, vista pública de enlace.
- Reproductor persistente abajo (mini) y vista "reproduciendo" a pantalla completa en móvil: cola, anterior/siguiente, aleatorio, repetir, volumen en escritorio, cambio de versión sin perder la posición.
- Forma de onda: al subir, el cliente decodifica con Web Audio y calcula ~200 picos (si falla por memoria, sigue sin ellos). Se guarda en `versions.peaks` y es la firma visual: scrubber en la vista reproduciendo y miniatura en listas.
- Media Session API (pantalla de bloqueo del iPhone), atajos de teclado (espacio, flechas).
- Instalable en el iPhone desde Safari: `manifest.webmanifest`, `apple-touch-icon` 180 px, `apple-mobile-web-app-capable`, barra de estado `black-translucent`, `viewport-fit=cover` y márgenes `env(safe-area-inset-*)`. Sin service worker de audio: nada se descarga.
