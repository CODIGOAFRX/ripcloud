import { api, type PublicShare } from '../api';
import { bigCover } from '../art';
import { h, icon } from '../dom';
import { plural, time } from '../format';
import { playList } from '../player';
import { skeletonRows, songList } from '../songlist';
import { songDuration, store } from '../store';
import { errorState, type Dispose } from './common';

const KIND: Record<string, string> = { album: 'Álbum', singles: 'Singles' };

export function renderPublic(root: HTMLElement, token: string): Dispose {
  let disposeList: Dispose = () => {};
  const bar = h(
    'div',
    { class: 'public-bar' },
    h('a', { class: 'wordmark', href: store.user ? '#/biblioteca' : '#/acceso' }, 'RIPCLOUD'),
    h('a', { class: 'btn btn--ghost', href: store.user ? '#/biblioteca' : '#/acceso' }, store.user ? 'Mi biblioteca' : 'Entrar'),
  );
  const body = h('div', {}, skeletonRows(4));
  root.replaceChildren(h('div', { class: 'view' }, bar, body));

  const load = async () => {
    try {
      const data = await api<PublicShare>('GET', `/public/${encodeURIComponent(token)}`);
      const total = data.songs.reduce((n, s) => n + (songDuration(s) ?? 0), 0);
      const label = data.kind === 'release' ? KIND[data.releaseKind ?? 'album'] : data.kind === 'playlist' ? 'Playlist' : 'Canción';
      const list = songList(data.songs, { source: `Compartido por ${data.owner}`, token, className: '' });
      disposeList = list.dispose;
      document.title = `${data.name} · RIPCLOUD`;
      const info = h(
        'div',
        {},
        h('p', { class: 'release-kind' }, label),
        h('h1', { class: 'view-title', id: 'view-title' }, data.name),
        h('p', { class: 'release-meta' }, `Compartido por ${data.owner} · ${plural(data.songs.length, 'canción', 'canciones')}${total ? ` · ${time(total)}` : ''}`),
        data.songs.length
          ? h(
              'div',
              { class: 'view-actions' },
              h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': `Reproducir ${data.name}`, onclick: () => playList(data.songs, 0, { source: `Compartido por ${data.owner}`, token }) }, icon('play')),
            )
          : null,
      );
      body.replaceChildren(
        data.cover ? h('header', { class: 'release-hero' }, bigCover(data.cover, token, `Portada de ${data.name}`), info) : h('header', { class: 'view-head' }, info),
        data.songs.length ? list.el : h('p', { class: 'view-sub' }, 'Este enlace no tiene canciones ahora mismo.'),
        h('p', { class: 'public-foot' }, 'Se escucha en streaming: nada se descarga. ', store.user ? null : h('a', { href: '#/acceso' }, '¿Quieres tu propia nube de música? Crea una cuenta.')),
      );
    } catch (err) {
      body.replaceChildren(errorState(err, load));
    }
  };
  void load();
  return () => disposeList();
}
