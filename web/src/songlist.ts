// Lista de canciones reutilizable: biblioteca, playlists, lanzamientos y enlaces públicos.
import type { Song } from './api';
import { songArt } from './art';
import { h, icon, iconButton } from './dom';
import { plural, time } from './format';
import { onPlayer, player, playList, togglePlay } from './player';
import { songDuration } from './store';
import { openMenu, type MenuItem } from './ui';
import type { MiniWave } from './waveform';

export interface SongListOptions {
  source: string;
  token?: string;
  /** Acciones del menú "Más" para cada canción; sin ellas no hay menú. */
  menu?: (song: Song, index: number) => MenuItem[];
  /** Sustituye la miniatura (p. ej. botón de portada en singles). */
  art?: (song: Song) => HTMLElement | null;
  /** Permite reordenar arrastrando (tirador táctil/ratón y fila en escritorio). */
  onReorder?: (songIds: string[]) => void;
  numbered?: boolean;
  className?: string;
}

/** Devuelve la lista y una función para soltar los escuchadores al salir de la vista. */
export function songList(songs: Song[], opts: SongListOptions): { el: HTMLElement; dispose: () => void } {
  const canReorder = Boolean(opts.onReorder && songs.length > 1);
  const currentSongs = [...songs];
  const rows = new Map<string, { li: HTMLLIElement; waves: MiniWave[] }>();
  const head = h(
    'div',
    { class: 'songs-head', 'aria-hidden': 'true' },
    ...(canReorder ? [h('span', {}, '')] : []),
    h('span', { style: 'text-align:right' }, '#'),
    h('span', {}, ''),
    h('span', {}, 'Título'),
    h('span', {}, 'Versiones'),
    h('span', { style: 'text-align:right' }, 'Duración'),
    h('span', {}, ''),
  );
  const list = h('ol', { class: 'songs', role: 'list' });

  const refreshIndexes = () => {
    const ordered: Song[] = [];
    const byId = new Map(currentSongs.map((s) => [s.id, s]));
    [...list.children].forEach((child, idx) => {
      const li = child as HTMLLIElement;
      const num = li.querySelector('.row-idx .num');
      if (num) num.textContent = String(idx + 1);
      const s = byId.get(li.dataset.song ?? '');
      if (s) ordered.push(s);
    });
    currentSongs.splice(0, currentSongs.length, ...ordered);
  };

  const commitOrder = () => {
    const ids = [...list.children].map((c) => (c as HTMLElement).dataset.song!).filter(Boolean);
    refreshIndexes();
    opts.onReorder?.(ids);
  };

  const moveByKey = (li: HTMLLIElement, delta: -1 | 1) => {
    const sibling = delta < 0 ? li.previousElementSibling : li.nextElementSibling;
    if (!sibling) return;
    if (delta < 0) list.insertBefore(li, sibling);
    else list.insertBefore(sibling, li);
    commitOrder();
    li.querySelector<HTMLButtonElement>('.row-drag')?.focus();
  };

  songs.forEach((song, i) => {
    const custom = opts.art?.(song) ?? null;
    const art = custom ? { el: custom, waves: [] as MiniWave[] } : songArt(song, opts.token, 'row');
    const versions = song.versions.length;
    const dur = songDuration(song);
    const label = `${song.title}${song.artist ? `, de ${song.artist}` : ''}${versions > 1 ? `, ${versions} versiones` : ''}${dur ? `, ${time(dur)}` : ''}`;
    const li = h(
      'li',
      { class: 'row', 'data-song': song.id },
      h('button', {
        type: 'button',
        class: 'row-main',
        'aria-label': `Reproducir ${label}`,
        onclick: () => {
          const idx = currentSongs.findIndex((s) => s.id === song.id);
          if (player.current?.song.id === song.id) togglePlay();
          else playList(currentSongs, idx >= 0 ? idx : i, { source: opts.source, token: opts.token });
        },
      }),
      ...(canReorder
        ? [
            h(
              'button',
              {
                type: 'button',
                class: 'row-drag',
                'aria-label': `Reordenar ${song.title}. Arrastra o usa las flechas arriba y abajo.`,
                title: 'Arrastra para reordenar',
                onkeydown: (e: Event) => {
                  const ke = e as KeyboardEvent;
                  if (ke.key === 'ArrowUp') {
                    ke.preventDefault();
                    moveByKey(li, -1);
                  } else if (ke.key === 'ArrowDown') {
                    ke.preventDefault();
                    moveByKey(li, 1);
                  }
                },
              },
              icon('grip'),
            ),
          ]
        : []),
      h('span', { class: 'row-idx' }, h('span', { class: 'num' }, i + 1), icon('play')),
      h('span', { class: 'row-art' }, art.el),
      h(
        'span',
        { class: 'row-text' },
        h('span', { class: 'row-title' }, song.title),
        h('span', { class: 'row-artist' }, artistLine(song)),
      ),
      h('span', { class: 'row-ver' }, versions > 1 ? plural(versions, 'versión', 'versiones') : ''),
      h('span', { class: 'row-dur' }, time(dur)),
      opts.menu
        ? iconButton('more', `Más opciones para ${song.title}`, {
            'aria-haspopup': 'menu',
            'aria-expanded': 'false',
            onclick: (e: Event) => {
              const idx = currentSongs.findIndex((s) => s.id === song.id);
              openMenu(e.currentTarget as HTMLElement, opts.menu!(song, idx >= 0 ? idx : i), `Opciones de ${song.title}`);
            },
          })
        : h('span', {}),
    );
    rows.set(song.id, { li, waves: art.waves });
    list.append(li);
  });

  const disposeDrag = canReorder ? attachDragReorder(list, commitOrder) : () => {};

  const sync = () => {
    const cur = player.current?.song.id;
    for (const [id, r] of rows) {
      const isCur = id === cur;
      r.li.dataset.current = String(isCur);
      const idx = r.li.querySelector('.row-idx')!;
      const want = isCur && player.playing ? 'pause' : 'play';
      if (idx.getAttribute('data-icon') !== want) {
        idx.setAttribute('data-icon', want);
        idx.querySelector('svg')?.replaceWith(icon(want));
      }
      const btn = r.li.querySelector('.row-main')!;
      const base = btn.getAttribute('aria-label')!.replace(/^(Reproducir|Pausar) /, '');
      btn.setAttribute('aria-label', `${isCur && player.playing ? 'Pausar' : 'Reproducir'} ${base}`);
      if (!isCur) r.waves.forEach((w) => w.setProgress(0));
    }
  };
  const tick = () => {
    const cur = player.current?.song.id;
    const r = cur ? rows.get(cur) : undefined;
    if (r && player.duration) r.waves.forEach((w) => w.setProgress(player.time / player.duration));
  };
  const offs = [onPlayer('track', sync), onPlayer('state', sync), onPlayer('time', tick)];
  sync();

  const classes = ['songs-wrap', opts.className ?? '', canReorder ? 'songs--reorder' : ''].filter(Boolean).join(' ');
  const el = h('div', { class: classes }, head, list);
  if (opts.className?.includes('songs--release')) head.remove();
  return {
    el,
    dispose: () => {
      offs.forEach((off) => off());
      disposeDrag();
    },
  };
}

/**
 * Reordenación con Pointer Events: funciona en táctil (iPhone/Android desde el tirador)
 * y en escritorio (desde el tirador o arrastrando directamente cualquier fila con ratón).
 */
function attachDragReorder(list: HTMLOListElement, onCommit: () => void): () => void {
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let activeCleanup: (() => void) | null = null;
  let suppressClick = false;

  const flipSibling = (el: HTMLElement, oldTop: number) => {
    if (reducedMotion()) return;
    const delta = oldTop - el.getBoundingClientRect().top;
    if (Math.abs(delta) < 1) return;
    el.style.transition = 'none';
    el.style.transform = `translateY(${delta}px)`;
    // Fuerza el estilo inicial antes de animar hacia su posición final.
    void el.offsetHeight;
    el.style.transition = 'transform 160ms var(--ease-out)';
    el.style.transform = '';
    const clear = () => {
      el.style.transition = '';
      el.removeEventListener('transitionend', clear);
    };
    el.addEventListener('transitionend', clear, { once: true });
  };

  const onClickCapture = (e: MouseEvent) => {
    if (!suppressClick) return;
    suppressClick = false;
    e.preventDefault();
    e.stopPropagation();
  };
  list.addEventListener('click', onClickCapture, true);

  const onPointerDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const handle = target.closest<HTMLElement>('.row-drag');
    const rowMain = target.closest<HTMLElement>('.row-main');
    // En táctil solo se arrastra desde el tirador para no romper el scroll vertical.
    if (!handle && !(rowMain && e.pointerType === 'mouse')) return;
    const li = target.closest<HTMLLIElement>('.row');
    if (!li || li.parentElement !== list) return;

    activeCleanup?.();

    const pointerId = e.pointerId;
    const startY = e.clientY;
    const initialIds = [...list.children].map((c) => (c as HTMLElement).dataset.song);
    let dragging = false;
    let pointerY = e.clientY;
    let grabOffsetY = e.clientY - li.getBoundingClientRect().top;
    let rafId = 0;

    const updatePosition = () => {
      const listRect = list.getBoundingClientRect();
      const desiredTop = pointerY - grabOffsetY;
      const visualCenter = desiredTop + li.offsetHeight / 2;

      // Mueve el elemento en el DOM mientras el centro visual cruce la mitad de sus vecinos.
      while (true) {
        const prev = li.previousElementSibling as HTMLElement | null;
        if (prev && visualCenter < listRect.top + prev.offsetTop + prev.offsetHeight / 2) {
          const prevRectTop = prev.getBoundingClientRect().top;
          list.insertBefore(li, prev);
          flipSibling(prev, prevRectTop);
          continue;
        }
        const next = li.nextElementSibling as HTMLElement | null;
        if (next && visualCenter > listRect.top + next.offsetTop + next.offsetHeight / 2) {
          const nextRectTop = next.getBoundingClientRect().top;
          list.insertBefore(next, li);
          flipSibling(next, nextRectTop);
          continue;
        }
        break;
      }

      const layoutTop = list.getBoundingClientRect().top + li.offsetTop;
      const minTop = listRect.top - 16;
      const maxTop = listRect.bottom - li.offsetHeight + 16;
      const clampedTop = Math.max(minTop, Math.min(maxTop, desiredTop));
      li.style.transform = `translateY(${clampedTop - layoutTop}px)`;
    };

    const autoScroll = () => {
      if (!dragging) return;
      const edgeTop = 76;
      const edgeBottom = window.innerHeight - 116;
      let delta = 0;
      if (pointerY < edgeTop) delta = -Math.ceil(((edgeTop - pointerY) / edgeTop) * 14);
      else if (pointerY > edgeBottom) delta = Math.ceil(((pointerY - edgeBottom) / 116) * 14);
      if (delta !== 0) {
        window.scrollBy(0, delta);
        updatePosition();
      }
      rafId = requestAnimationFrame(autoScroll);
    };

    const beginDrag = () => {
      dragging = true;
      grabOffsetY = pointerY - li.getBoundingClientRect().top;
      list.classList.add('is-reordering');
      li.classList.add('is-dragging');
      document.body.classList.add('is-dragging-row');
      try {
        (handle ?? li).setPointerCapture(pointerId);
      } catch {
        /* algunos navegadores no capturan si el puntero ya cambió */
      }
      updatePosition();
      rafId = requestAnimationFrame(autoScroll);
    };

    if (handle) {
      e.preventDefault();
      beginDrag();
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      pointerY = ev.clientY;
      if (!dragging) {
        if (Math.abs(ev.clientY - startY) < 6) return;
        beginDrag();
      }
      ev.preventDefault();
      updatePosition();
    };

    const finish = (commit: boolean) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      cancelAnimationFrame(rafId);
      activeCleanup = null;
      if (!dragging) return;
      dragging = false;
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
      li.classList.remove('is-dragging');
      li.style.transform = '';
      list.classList.remove('is-reordering');
      document.body.classList.remove('is-dragging-row');
      try {
        (handle ?? li).releasePointerCapture(pointerId);
      } catch {
        /* ya liberado */
      }
      if (!commit) {
        // Restaura orden inicial si se canceló el gesto.
        const map = new Map([...list.children].map((c) => [(c as HTMLElement).dataset.song, c]));
        initialIds.forEach((id) => {
          const node = map.get(id);
          if (node) list.append(node);
        });
        return;
      }
      const nextIds = [...list.children].map((c) => (c as HTMLElement).dataset.song);
      if (nextIds.some((id, idx) => id !== initialIds[idx])) onCommit();
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(true);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(false);
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    activeCleanup = () => finish(false);
  };

  list.addEventListener('pointerdown', onPointerDown);
  return () => {
    activeCleanup?.();
    list.removeEventListener('pointerdown', onPointerDown);
    list.removeEventListener('click', onClickCapture, true);
  };
}

/** Artista; en canciones compartidas conmigo, también de quién son. */
export function artistLine(song: Song): string {
  if (song.shared && song.owner) return song.artist ? `${song.artist} · de ${song.owner}` : `de ${song.owner}`;
  return song.artist || 'Artista desconocido';
}

export function skeletonRows(n = 6): HTMLElement {
  return h('div', { 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('div', { class: 'skeleton' })));
}
