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
  numbered?: boolean;
  className?: string;
}

/** Devuelve la lista y una función para soltar los escuchadores al salir de la vista. */
export function songList(songs: Song[], opts: SongListOptions): { el: HTMLElement; dispose: () => void } {
  const rows = new Map<string, { li: HTMLLIElement; waves: MiniWave[] }>();
  const head = h(
    'div',
    { class: 'songs-head', 'aria-hidden': 'true' },
    h('span', { style: 'text-align:right' }, '#'),
    h('span', {}, ''),
    h('span', {}, 'Título'),
    h('span', {}, 'Versiones'),
    h('span', { style: 'text-align:right' }, 'Duración'),
    h('span', {}, ''),
  );
  const list = h('ol', { class: 'songs', role: 'list' });

  songs.forEach((song, i) => {
    const custom = opts.art?.(song) ?? null;
    const art = custom ? { el: custom, waves: [] as MiniWave[] } : songArt(song, opts.token, 'row');
    const versions = song.versions.length;
    const dur = songDuration(song);
    const label = `${song.title}${song.artist ? `, de ${song.artist}` : ''}${versions > 1 ? `, ${versions} versiones` : ''}${dur ? `, ${time(dur)}` : ''}`;
    const li = h(
      'li',
      { class: 'row', 'data-song': song.id },
      h(
        'button',
        {
          type: 'button',
          class: 'row-main',
          'aria-label': `Reproducir ${label}`,
          onclick: () => {
            if (player.current?.song.id === song.id) togglePlay();
            else playList(songs, i, { source: opts.source, token: opts.token });
          },
        },
      ),
      h('span', { class: 'row-idx' }, h('span', { class: 'num' }, i + 1), icon('play')),
      h('span', { class: 'row-art' }, art.el),
      h(
        'span',
        { class: 'row-text' },
        h('span', { class: 'row-title' }, song.title),
        h('span', { class: 'row-artist' }, song.artist || 'Artista desconocido'),
      ),
      h('span', { class: 'row-ver' }, versions > 1 ? plural(versions, 'versión', 'versiones') : ''),
      h('span', { class: 'row-dur' }, time(dur)),
      opts.menu
        ? iconButton('more', `Más opciones para ${song.title}`, {
            'aria-haspopup': 'menu',
            'aria-expanded': 'false',
            onclick: (e: Event) => openMenu(e.currentTarget as HTMLElement, opts.menu!(song, i), `Opciones de ${song.title}`),
          })
        : h('span', {}),
    );
    rows.set(song.id, { li, waves: art.waves });
    list.append(li);
  });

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

  const el = h('div', { class: `songs-wrap ${opts.className ?? ''}` }, head, list);
  if (opts.className?.includes('songs--release')) head.remove();
  return { el, dispose: () => offs.forEach((off) => off()) };
}

export function skeletonRows(n = 6): HTMLElement {
  return h('div', { 'aria-hidden': 'true' }, ...Array.from({ length: n }, () => h('div', { class: 'skeleton' })));
}
