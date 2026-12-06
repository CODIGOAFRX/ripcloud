---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: []
---

# Surface: aplicación RIPCLOUD (toda la interfaz web)

Mode: Operate. Build path: code-led (pantalla de app).
Audiencia y tarea: Pedro y amigos escuchan y ordenan su propia música desde el iPhone (web en pantalla de inicio) y el ordenador; reclutadores la prueban con la cuenta demo.
Restricciones: dirección fijada por el usuario (minimalista que recuerde a Spotify sin clonarlo, negro + rosa claro, nunca el verde de Spotify). Textos en español.

## Direction contract

THESIS: Tu música suena en un toque y cada pista se reconoce por la portada que su autor eligió (de álbum o de single) o, si no tiene, por su propia forma de onda. Rechaza el reparto por defecto del género: rejilla de carátulas cuadradas, estantes "para ti" y degradados de color extraídos.

OWN-WORLD: Negro casi puro (#0A0A0A) con superficies apenas elevadas (#121212, #1A1A1A) y un único acento rosa claro (#F5B8CB) que solo marca lo que suena, la acción principal y el progreso. Las portadas subidas por el usuario son la única otra fuente de color. Texto blanco cálido y gris neutro. Hanken Grotesk en todo, wordmark RIPCLOUD en mayúsculas apretadas. Esquinas 8 px, sin sombras ni brillos; separación por tono, no por bordes.

STORY: Ve su biblioteca, toca una canción y suena; cambia de versión sin perder el segundo; sube arrastrando y ve la cuota que le queda; comparte un enlace que suena sin cuenta.

FIRST VIEWPORT: Escritorio: barra lateral estrecha (wordmark, Biblioteca, Playlists, Subir, cuota abajo) y lista de canciones densa con miniatura de onda, título, artista, versiones y duración; reproductor fijo abajo a todo el ancho. Móvil: lista a pantalla completa, mini reproductor sobre la barra inferior de pestañas; "Subir" es la acción principal en rosa.

FORM: Reproductor de biblioteca personal con la forma de onda como identidad; dirección fijada por el usuario, 1.ª de 1.
seed: none (dirección fijada por el usuario, sin sorteo)

SIGNATURE INTERACTION: La onda de la canción es el scrubber: se rellena en rosa al avanzar, se arrastra para buscar y, al cambiar de versión, se transforma de una forma a otra conservando la posición.

MOTION: Transiciones cortas (150–220 ms, ease-out), sin rebotes; la vista "reproduciendo" sube desde el mini reproductor. Respeta prefers-reduced-motion.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
