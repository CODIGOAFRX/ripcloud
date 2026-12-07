# RIPCLOUD · especificación técnica

Nube personal de música inspirada en Samply. Producto en `PRODUCT.md`; sistema visual en `DESIGN.md` y `.impeccable/surfaces/`.

## Despliegue

- Cloudflare Worker `ripcloud` con rutas `pedrogomez.dev/proyecto/ripcloud*` y `www.pedrogomez.dev/proyecto/ripcloud*` (zona `pedrogomez.dev`). `workers_dev: true`.
- Bindings: D1 `DB` (base `ripcloud-db`), R2 `AUDIO` (bucket `ripcloud-audio`, audio y portadas), assets `ASSETS` desde `./dist`.
- La interfaz se compila con Vite a `dist/proyecto/ripcloud/`, porque el Worker recibe la ruta completa. `run_worker_first` para `/proyecto/ripcloud/api/*`; el resto lo sirven los assets. Enrutado del cliente con hash.
- Migraciones en `migrations/` (`npm run db:migrate:remote` antes de desplegar código que las necesite).

## Contrato compartido

`shared/contract.ts` lo importan el Worker y la interfaz: ruta base, límites (100 MB por archivo, 100 MB de cuota por defecto, portadas de 5 MB), extensiones de audio y la forma de todos los datos de la API (`Library`, `Song`, `Release`, `Share`…). Cambiar un límite o un campo se hace ahí.

## Datos (D1)

- `users(id, username UNIQUE, pass_hash, pass_salt, role 'user'|'admin'|'demo', quota_bytes NULL = sin límite, used_bytes, created_at)`
- `sessions(token_hash, user_id, expires_at)`; cookie `rc_session` HttpOnly, Secure, SameSite=Lax, Path=/proyecto/ripcloud, 30 días.
- `songs(id, user_id, title, artist, active_version_id, cover_key, cover_bytes, created_at)` — una canción agrupa versiones.
- `versions(id, song_id, user_id, label, r2_key, size_bytes, mime, duration_s, peaks JSON, created_at)`
- `releases(id, user_id, title, kind 'album'|'singles', cover_key, cover_bytes, release_date, created_at)`, `release_items(release_id, song_id UNIQUE, position)`, `release_members(release_id, user_id, added_by, created_at)`.
- `shares(token, user_id, kind 'song'|'release', target_id, created_at)` — enlace público revocable.
- `uploads(...)` — subidas multiparte en curso; `rate_limits` — intentos de acceso por IP.
- Las tablas hijas usan `ON DELETE CASCADE` (D1 aplica las claves foráneas): borrar una canción, un lanzamiento o un usuario se lleva lo que cuelga de ellos. Solo `shares` (polimórfica) y los objetos de R2 se borran a mano.

## Reglas

- `used_bytes` suma audio y portadas; todo cambio de espacio va por `worker/storage.ts` (`assertRoom`, `usage`), en el mismo lote que el cambio. Las subidas a medias reservan espacio.
- Ningún archivo > 100 MB: se rechaza al iniciar la subida y otra vez al completarla con el tamaño real del objeto en R2.
- Contraseñas: PBKDF2-SHA256, 100 000 iteraciones (máximo en Workers), sal de 16 bytes, comparación en tiempo constante. Usuario 3–32 caracteres `[a-z0-9_.-]`, siempre en minúsculas.
- Visibilidad (`worker/access.ts`): un usuario ve lo suyo y lo de los lanzamientos que otro le ha compartido; cambiar algo es solo del dueño.
- Admin: `npm run admin -- <usuario> --remote` pone `role='admin', quota_bytes=NULL`. El panel de admin crea cuentas (con o sin límite), cambia cuotas y borra cuentas.
- Cuenta `demo` (contraseña `demo`): solo lectura en servidor. Se siembra con `npm run seed:demo` (pistas sintetizadas, sin derechos de terceros).
- Límite de 10 intentos de acceso o registro por minuto e IP.

## API (`/proyecto/ripcloud/api`)

- `GET /library` — usuario, canciones, lanzamientos y enlaces de la sesión en una sola respuesta (`user: null` sin sesión). La app la lee al arrancar y después de cada cambio.
- `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`
- `PATCH /songs/:id` (título, artista, versión activa), `DELETE /songs/:id`, `PUT|DELETE /songs/:id/cover`
- `PATCH /versions/:id` (etiqueta), `DELETE /versions/:id`, `GET /versions/:id/stream` (Range: 206 + `Content-Range`, imprescindible en Safari/iOS)
- Subida multiparte: `POST /uploads` {filename, size, mime, songId?} → {uploadId, partSize, partCount}; `PUT /uploads/:id/parts/:n` (binario, 8 MB); `POST /uploads/:id/complete` {parts, title, artist, durationS, peaks, releaseId?} → {songId, versionId}; `DELETE /uploads/:id`. `songId` = nueva versión de esa canción; `releaseId` = la canción nueva va al final de ese lanzamiento.
- `POST /releases` → {id}, `PATCH|DELETE /releases/:id`, `PUT /releases/:id/items` (orden completo), `PUT|DELETE /releases/:id/cover`
- `GET|POST /releases/:id/members`, `DELETE /releases/:id/members/:userId` (el dueño quita a alguien o el miembro se quita)
- `GET /covers/:user/:file` (portadas visibles para la sesión, caché inmutable)
- `POST /shares` {kind, targetId} → {token}, `DELETE /shares/:token`
- Público: `GET /public/:token`, `GET /public/:token/stream/:versionId`, `GET /public/:token/covers/:user/:file`
- Admin: `GET|POST /admin/users`, `PATCH|DELETE /admin/users/:id`

Errores JSON `{error: "mensaje en español"}` con el código adecuado (413 tamaño, 415 tipo, 507 cuota, 403 permisos).

## Cliente

- TypeScript sin framework. Vistas: acceso/registro, biblioteca, lanzamientos y su detalle, canción (versiones), subir, ajustes, admin y vista pública de un enlace.
- Estado (`web/src/store.ts`): la instantánea de `/library`. Se guarda en el dispositivo y al abrir se pinta al momento, sin esperar a la red; después se revalida. Las vistas leen del store y se repintan al cambiar; los cambios pasan por `act()` (petición + relectura). La cola del reproductor se sincroniza con el store en un solo sitio.
- Service worker (`web/public/sw.js`): guarda HTML, JS, CSS, fuentes e iconos para abrir al instante desde la pantalla de inicio. Nunca guarda la API ni el audio.
- Navegación (`web/src/nav.ts`): entrar en un detalle desliza la vista desde la derecha y volver la saca por la derecha (View Transitions con tipo), con la lista en el scroll donde se dejó. En la app de pantalla de inicio se vuelve también arrastrando desde el borde izquierdo. Cambiar de pestaña no anima.
- Subidas: empiezan en seguida; la forma de onda (~200 picos con Web Audio) se calcula a la vez y viaja al completar. Es la firma visual: scrubber del reproductor y miniatura en listas.
- Media Session (pantalla de bloqueo), atajos de teclado, instalable en el iPhone (manifest, `apple-touch-icon`, `viewport-fit=cover`, márgenes `env(safe-area-inset-*)`).

## Pruebas

`npm run test:smoke` recorre la API contra un servidor (`RIPCLOUD_URL`, por defecto el local). En una base limpia: `npm run seed:demo` antes.
