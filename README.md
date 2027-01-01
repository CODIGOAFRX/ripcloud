# RIPCLOUD

Nube personal de música. Subes tus canciones una vez y las escuchas en streaming desde el iPhone o el ordenador sin ocupar espacio en el dispositivo. Está inspirada en Samply y pensada para un grupo pequeño de amigos que hacen o coleccionan música: maquetas, mezclas con varias versiones, lanzamientos con portada y enlaces para compartir que se escuchan sin cuenta.

Vive en [pedrogomez.dev/proyecto/ripcloud](https://pedrogomez.dev/proyecto/ripcloud). Para probarla sin registrarte hay una cuenta demo de solo lectura (botón «Entrar como demo»). Sus pistas las sintetiza un script propio, así que no tienen derechos de terceros.

## Capturas

| Escritorio | Móvil |
| --- | --- |
| ![Biblioteca en escritorio](docs/desktop.webp) | ![Biblioteca en el móvil](docs/mobile.webp) |
| ![Lanzamientos con portada](docs/desktop-releases.webp) | ![Vista reproduciendo con cambio de versión](docs/mobile-now.webp) |

## Qué hace

- **Biblioteca** con búsqueda. Cada pista se reconoce por su forma de onda en miniatura, que se va rellenando de rosa mientras suena.
- **Versiones**: una canción agrupa varias mezclas. En la vista «reproduciendo» se cambia de versión sin perder el segundo exacto, y la onda pasa de una forma a la otra.
- **La onda es el scrubber**: se arrastra con ratón o dedo y, para el lector de pantalla, es un `slider` con `aria-valuenow`. Las flechas mueven ±5 s y RePág/AvPág ±30 s.
- **Lanzamientos**: en modo *Álbum* todas las canciones comparten una portada. En modo *Singles* cada canción lleva la suya. Las portadas se recortan a cuadrado y se reducen a 1200 px en el navegador antes de subirlas.
- **Compartir**: un lanzamiento con otro usuario de la app (le aparece en sus lanzamientos, lo escucha pero no lo cambia y no le gasta espacio) o por **enlace público** revocable, que suena sin cuenta. Un **panel de administración** crea cuentas y cambia cuotas.
- **Subida** arrastrando archivos (varios a la vez), con progreso por archivo y la cuota siempre a la vista.
- **App en el iPhone**: se añade a la pantalla de inicio y funciona en modo standalone, con controles en la pantalla de bloqueo (Media Session) y márgenes de *safe area*. Entrar en un lanzamiento lo desliza desde la derecha; se vuelve con el botón o arrastrando desde el borde, y la lista sigue donde estaba.

## Cómo funciona por dentro

**Una sola lectura y arranque instantáneo.** `GET /library` devuelve el usuario, sus canciones, sus lanzamientos y sus enlaces en una única ida a D1 (un lote de consultas). La app guarda esa instantánea en el dispositivo: al abrirla pinta la biblioteca al momento y la revalida detrás. Cambiar de pantalla no hace peticiones, y cada cambio (renombrar, borrar, subir…) es la petición más una relectura. Un service worker guarda el esqueleto de la app (HTML, JS, CSS, fuentes) para que abra sin red desde la pantalla de inicio; la API y el audio nunca se guardan.

**Contrato compartido.** `shared/contract.ts` lo importan el Worker y la interfaz: límites, extensiones de audio y la forma de los datos. Un límite se cambia en un sitio y los dos compiladores lo ven.

**Streaming con `Range`.** El audio está en R2 y el Worker lo sirve leyendo solo el trozo que pide el navegador. Responde `206 Partial Content` con `Content-Range` y `Accept-Ranges: bytes`, y `416` si el rango no es válido. Safari en iOS no reproduce nada sin esto: siempre empieza pidiendo `bytes=0-1`. El navegador nunca descarga el archivo entero por adelantado.

**Subida multiparte.** El cliente pide una subida (`POST /uploads` con nombre, tamaño y tipo) y manda el archivo en partes de 8 MB con `XMLHttpRequest`, que sí da progreso real. Cada parte se reintenta hasta tres veces si se corta la conexión. La forma de onda se calcula mientras sube, así que el primer byte sale en seguida. Si la canción se sube dentro de un lanzamiento, el servidor la coloca al final al completar. Al completar, el Worker une las partes con la API multiparte de R2. Las subidas que quedan abandonadas más de un día se abortan solas para no dejar partes huérfanas.

**Límites en el servidor.** Ningún archivo puede pasar de 100 MB. Se comprueba dos veces: al iniciar, con el tamaño declarado (`413`), y al completar, con el tamaño real del objeto en R2. Si entonces no cabe, el objeto se borra. La cuota por defecto es de 100 MB por cuenta y tiene en cuenta también las subidas en curso (`507` si no cabe). `quota_bytes = NULL` significa sin límite. Las portadas, de 5 MB como máximo y solo JPEG, PNG o WebP (se comprueban los primeros bytes del archivo), también cuentan en la cuota.

**Contraseñas y sesiones.** Las contraseñas se guardan con PBKDF2-SHA256 de 100 000 iteraciones, el máximo que admite Workers, y una sal aleatoria de 16 bytes. La comparación se hace en tiempo constante, y en un acceso fallido se calcula el hash aunque el usuario no exista, para que el tiempo de respuesta no lo delate. La sesión es un token aleatorio de 32 bytes del que D1 solo guarda el SHA-256. Viaja en la cookie `rc_session` (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/proyecto/ripcloud`, 30 días). Las escrituras rechazan peticiones de otro origen, y el acceso y el registro tienen un límite de 10 intentos por minuto y por IP.

**Cuenta demo.** El rol `demo` es de solo lectura y lo comprueba el servidor: cualquier petición que no sea GET devuelve `403`, salvo entrar y salir. Sus pistas las genera `scripts/seed-demo.mjs` muestra a muestra en Node, con osciladores, filtros, reverberación y percusión sintetizada. Las escribe como WAV, las codifica a MP3 con ffmpeg y calcula los picos de onda con el mismo método que usa el cliente.

**Forma de onda.** Al subir, el navegador decodifica el archivo con Web Audio y guarda unos 200 picos normalizados. Si el archivo es enorme o el navegador se queda sin memoria, la canción se guarda sin onda y no falla nada.

## Stack

- **Cloudflare Worker** en TypeScript, sin framework: un enrutador propio de unas 50 líneas.
- **D1** (SQLite) para usuarios, sesiones, canciones, versiones, lanzamientos y enlaces, con claves foráneas en cascada. **R2** para el audio y las portadas.
- **Interfaz** en TypeScript sin framework, compilada con **Vite**. Usa `<dialog>` nativo, la API Popover, View Transitions, un service worker y Media Session. La fuente es Hanken Grotesk autoalojada (`@fontsource-variable`).
- Los iconos y el icono de la app son SVG propios; `sharp` los rasteriza a PNG.

## Arrancarla en local

Requisitos: Node 22 o superior y `ffmpeg` en el PATH (solo para sembrar la demo).

```sh
npm install
npm run seed:demo      # migra la D1 local y crea la cuenta demo con sus pistas
npm run dev            # compila y abre http://127.0.0.1:8110/proyecto/ripcloud/
```

D1 y R2 funcionan en local dentro de `.wrangler/`. Para tener un administrador, regístrate en la web y ejecuta:

```sh
npm run admin -- <usuario>             # en la base local
npm run admin -- <usuario> --remote    # en producción
```

Otros scripts: `npm run build` (comprobación de tipos y compilación), `npm run db:migrate:local`, `npm run icons` (vuelve a rasterizar los iconos).

### Prueba de humo

`npm run test:smoke` recorre la API contra el servidor local: registro, acceso, `/library` (con y sin sesión), subida multiparte, streaming con `Range` (206), rechazo de archivos de más de 100 MB (413), lanzamiento con portada, subida dentro de un lanzamiento, compartir con otro usuario y sus permisos, enlace público que suena sin cookie, la cuenta demo de solo lectura (403) y que borrar una canción libera cuota. Necesita el servidor arrancado y la cuenta demo creada. En una base limpia, el orden es:

```sh
npm run seed:demo      # primero: migra y crea la cuenta demo
npm run dev            # en otra terminal
npm run test:smoke     # con RIPCLOUD_URL puedes apuntar a otra dirección
```

## Despliegue

1. Crea los recursos: `npx wrangler d1 create ripcloud-db` y `npx wrangler r2 bucket create ripcloud-audio`.
2. Copia el `database_id` en `wrangler.jsonc` (sustituye `REPLACE_WITH_D1_ID`).
3. `npm run db:migrate:remote`, luego `npm run seed:demo -- --remote` y `npm run deploy`.

El Worker responde en `pedrogomez.dev/proyecto/ripcloud*`. Los archivos estáticos se sirven desde `dist/` y el Worker solo se ejecuta antes que ellos en `/proyecto/ripcloud/api/*`.

## Estructura

```
ripcloud/
├── shared/contract.ts         límites y tipos que usan el Worker y la interfaz
├── migrations/                esquema de D1 (0001) y sus cambios
├── worker/                    API (Cloudflare Worker)
│   ├── index.ts               rutas, defensa CSRF y regla de la demo
│   ├── http.ts                enrutador, errores y utilidades
│   ├── auth.ts                PBKDF2, sesiones y límite de intentos
│   ├── library.ts             GET /library, canciones y versiones
│   ├── access.ts              quién puede ver qué (lanzamientos compartidos)
│   ├── storage.ts             cuota y borrado de objetos de R2
│   ├── uploads.ts             subida multiparte y cuotas
│   ├── stream.ts              streaming con Range
│   ├── covers.ts              portadas (validación, cuota y servido)
│   ├── releases.ts            lanzamientos y miembros
│   ├── shares.ts              enlaces públicos
│   └── admin.ts
├── web/                       interfaz (Vite)
│   ├── index.html
│   ├── public/                manifiesto, iconos y service worker
│   └── src/
│       ├── main.ts            arranque, rutas con hash y atajos
│       ├── store.ts           instantánea de /library guardada en el dispositivo
│       ├── nav.ts             transiciones de entrada y salida, scroll y gesto de volver
│       ├── player.ts          cola, versiones y Media Session
│       ├── playerui.ts        barra del reproductor y vista «reproduciendo»
│       ├── waveform.ts        scrubber de onda y análisis con Web Audio
│       ├── uploader.ts        gestor de subidas
│       ├── views/             una vista por pantalla
│       └── styles.css
├── scripts/
│   ├── dev.mjs                compila, migra y arranca wrangler dev
│   ├── seed-demo.mjs          sintetiza y siembra la cuenta demo
│   ├── admin.mjs              convierte una cuenta en administradora
│   └── icons.mjs              rasteriza el icono
└── wrangler.jsonc
```

## Licencia

MIT © 2027 Pedro Gómez
