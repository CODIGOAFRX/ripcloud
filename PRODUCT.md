# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Delegated: Cloudflare Worker en TypeScript (API) + D1 (usuarios, canciones, lanzamientos) + R2 (audio), interfaz en TypeScript sin framework con Vite. Se eligió porque el resto de piezas de pedrogomez.dev ya despliegan como Workers en `pedrogomez.dev/proyecto/<nombre>`, y R2 permite streaming con Range sin coste de salida.

## Users

- Pedro y un grupo pequeño de amigos que hacen o coleccionan música: suben sus canciones (maquetas, mezclas, archivos que ya no quieren guardar en el móvil) y las escuchan desde el iPhone o el ordenador sin ocupar espacio local.
- Reclutadores que llegan desde el portfolio de Pedro: entran en la cuenta demo, escuchan, curiosean y leen el código en GitHub.

## Product Purpose

RIPCLOUD es una nube personal de música, inspirada en Samply: subes tus archivos de audio una vez y los escuchas en streaming desde cualquier dispositivo. Éxito = Pedro deja de pasarse canciones entre dispositivos y escucha su biblioteca desde el móvil como si fuera una app.

## Positioning

No es una plataforma pública ni un catálogo: es tu propia música, en tu dominio, sin anuncios ni algoritmo. Lo que suena es lo que tú subiste, con sus versiones.

## Operating Context

- En el iPhone se usa como web añadida a la pantalla de inicio (modo standalone): tiene que sentirse app, con controles en la pantalla de bloqueo (Media Session) y sin descargar las canciones.
- En el ordenador, en el navegador, sobre todo para subir archivos arrastrándolos.
- Las canciones se reproducen en streaming con peticiones Range; nada se guarda en el dispositivo.

## Capabilities and Constraints

- Cuentas con usuario y contraseña. Registro abierto: cada cuenta nueva tiene 100 MB de cuota.
- Pedro es administrador: puede crear cuentas sin límite y quitar el límite a cuentas existentes.
- Ningún archivo puede pesar más de 100 MB; el servidor lo rechaza aunque el cliente lo deje pasar.
- Formatos de audio comunes (MP3, M4A/AAC, WAV, FLAC, OGG, AIFF si el navegador lo reproduce).
- Biblioteca, versiones de una misma canción (apilar mezclas y cambiar entre ellas) y compartir una canción o un lanzamiento por enlace público que se escucha sin cuenta. Un lanzamiento también se comparte con otro usuario de la app.
- Sin playlists: Pedro las quitó el 2026-12-07 para dejar la app en biblioteca y lanzamientos.
- Lanzamientos: "Álbum" (una portada para todas sus canciones) o "Singles" (colección de singles, cada uno con su portada). Las portadas cuentan en la cuota.
- Cuenta demo con canciones generadas para la demo (sin derechos de terceros), protegida para que nadie la borre.
- Descartado por ahora: comentarios con marca de tiempo, estadísticas de escucha, apps nativas, descarga offline.

## Brand Commitments

- Nombre: RIPCLOUD (elegido por Pedro).
- Pedro pidió algo minimalista que recuerde a Spotify sin parecer un clon: fondo negro y acento rosa claro, nunca el verde de Spotify.
- Textos de la interfaz en español.

## Evidence on Hand

Ninguna todavía: sin usuarios, testimonios ni métricas. No inventarlos.

## Product Principles

1. Escuchar primero: abrir la app y que suene algo en un toque.
2. Tu música, no un catálogo: nada de recomendaciones, rankings ni ruido social.
3. Igual de cómoda en el iPhone (pantalla de inicio) que en el escritorio.
4. Límites claros y honestos: cuota visible, errores que dicen qué pasó y qué hacer.

## Accessibility & Inclusion

Reproductor y controles usables con teclado y lector de pantalla; objetivos táctiles de al menos 44 px en móvil; contraste AA del texto sobre negro.
