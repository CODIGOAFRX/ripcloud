import type { Song } from '../api';
import { songMenu } from '../actions';
import { h, icon } from '../dom';
import { bytes, plural } from '../format';
import { playList } from '../player';
import { skeletonRows, songList } from '../songlist';
import { isDemo, loadSongs, on, store } from '../store';
import { ACCEPT, enqueue } from '../uploader';
import { go } from '../nav';
import { errorState, viewHead, type Dispose } from './common';

export function renderLibrary(root: HTMLElement): Dispose {
  let query = '';
  let disposeList: Dispose = () => {};
  const listBox = h('div', {});
  const head = h('div', {});

  const search = h('input', {
    class: 'field-input search',
    type: 'search',
    placeholder: 'Buscar por título o artista',
    'aria-label': 'Buscar en la biblioteca',
    oninput: () => {
      query = search.value.trim().toLowerCase();
      draw();
    },
  });

  const draw = () => {
    disposeList();
    const songs = store.songs ?? [];
    // Lo compartido conmigo no ocupa mi espacio: no suma.
    const total = songs.filter((s) => !s.shared).reduce((n, s) => n + s.versions.reduce((m, v) => m + v.sizeBytes, 0), 0);
    head.replaceChildren(
      viewHead('Biblioteca', songs.length ? [plural(songs.length, 'canción', 'canciones'), total ? bytes(total) : null].filter(Boolean).join(' · ') : null, songs.length
        ? [
            h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': 'Reproducir toda la biblioteca', onclick: () => playList(songs, 0, { source: 'Biblioteca' }) }, icon('play')),
            h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => playList(songs, 0, { source: 'Biblioteca', shuffle: true }) }, icon('shuffle'), 'Aleatorio'),
          ]
        : []),
    );
    if (songs.length === 0) {
      listBox.replaceChildren(emptyLibrary());
      return;
    }
    const filtered = query ? songs.filter((s) => `${s.title} ${s.artist}`.toLowerCase().includes(query)) : songs;
    const list = songList(filtered, { source: query ? 'Búsqueda en la biblioteca' : 'Biblioteca', menu: (s: Song) => songMenu(s) });
    disposeList = list.dispose;
    listBox.replaceChildren(
      h('div', { class: 'toolbar' }, search),
      filtered.length ? list.el : h('p', { class: 'view-sub', role: 'status' }, `Nada coincide con «${search.value.trim()}».`),
    );
  };

  root.replaceChildren(h('div', { class: 'view' }, head, listBox));
  head.replaceChildren(viewHead('Biblioteca'));
  if (store.songs) draw();
  else {
    listBox.replaceChildren(skeletonRows());
    const load = () =>
      loadSongs()
        .then(draw)
        .catch((err) => listBox.replaceChildren(errorState(err, load)));
    load();
  }
  const off = on('songs', draw);
  return () => {
    off();
    disposeList();
  };
}

function emptyLibrary(): HTMLElement {
  const input = h('input', {
    type: 'file',
    multiple: true,
    accept: ACCEPT,
    hidden: true,
    onchange: () => {
      if (input.files?.length) {
        enqueue([...input.files]);
        go('#/subir');
      }
    },
  });
  return h(
    'div',
    { class: 'empty' },
    h('h2', { class: 'empty-title' }, 'Tu biblioteca está vacía'),
    h(
      'p',
      { class: 'empty-text' },
      isDemo()
        ? 'La cuenta demo no tiene canciones ahora mismo.'
        : 'Arrastra aquí tus canciones o elige archivos: MP3, M4A, WAV, FLAC… hasta 100 MB cada una. Se quedan en tu nube y las escuchas desde cualquier sitio.',
    ),
    isDemo() ? null : h('button', { type: 'button', class: 'btn btn--primary', onclick: () => input.click() }, icon('upload'), 'Elegir archivos'),
    input,
  );
}
