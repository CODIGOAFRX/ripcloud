---
name: RIPCLOUD
description: Reproductor de biblioteca personal en negro, con un único rosa claro y la forma de onda como identidad.
colors:
  bg: "#0a0a0a"
  surface-1: "#121212"
  surface-2: "#1a1a1a"
  surface-3: "#242424"
  surface-4: "#2e2e2e"
  text: "#f4f1ee"
  muted: "#a8a6a3"
  faint: "#8c8a87"
  accent: "#f5b8cb"
  accent-hover: "#f9cbd9"
  accent-ink: "#0a0a0a"
  danger: "#ff9a8f"
  wave-idle: "#666666"
  wave-played: "{colors.accent}"
typography:
  family: "'Hanken Grotesk Variable', 'Hanken Grotesk', system-ui, sans-serif (autoalojada con @fontsource)"
  wordmark: "RIPCLOUD en mayúsculas, peso 800, tracking negativo"
  numbers: "tabular-nums en tiempos y cuotas"
rounded:
  base: "8px"
  pill: "999px"
layout:
  sidebar: "240px (escritorio)"
  player: "88px fijo abajo en escritorio; mini reproductor de 60px sobre pestañas de 56px en móvil"
  safe-area: "env(safe-area-inset-*) en todos los bordes (iPhone en pantalla de inicio)"
motion:
  ease-out: "cubic-bezier(0.23, 1, 0.32, 1)"
  ease-drawer: "cubic-bezier(0.32, 0.72, 0, 1)"
  duration: "150–220 ms; la vista reproduciendo sube desde el mini reproductor; prefers-reduced-motion la desactiva"
---

## Overview

Un reproductor de tu propia música, no un catálogo. Negro casi puro, superficies que se separan solo por tono
(sin bordes, sombras ni brillos) y un único acento rosa claro que marca lo que suena, la acción principal y el
progreso. Las portadas que sube el usuario son la única otra fuente de color; nunca se extraen degradados de ellas.

## Firma

La forma de onda de cada versión (≈200 picos calculados al subir) es el scrubber de la vista reproduciendo y del
reproductor de escritorio: se rellena en rosa al avanzar, se arrastra para buscar y funciona como slider accesible.
Sin portada, la casilla de miniatura dibuja una mini onda de la propia canción.

## Componentes

- Botón principal: píldora rosa con texto negro (Reproducir, Subir). Secundarios: píldora `surface-3`.
- Control segmentado de versiones (Mezcla 1 | Mezcla 2): pista `bg`, opción activa rosa.
- Filas de canción: número o indicador de reproducción, miniatura 40 px, título/artista, versiones, duración, menú.
- Lanzamientos: portada cuadrada 8 px; en Singles sin portada propia, mosaico de las portadas de sus singles.
- Cuenta demo: sin controles de edición; «Subir» abre un aviso que invita a crear cuenta.

## Accesibilidad

Contraste AA sobre negro, foco visible en rosa, objetivos táctiles ≥ 44 px, atajos de teclado (espacio, flechas)
y Media Session para la pantalla de bloqueo.
