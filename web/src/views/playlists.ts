import { api, errorMessage, shareUrl, type Playlist, type Song } from '../api';
import { shareThing, songMenu } from '../actions';
import { h, icon } from '../dom';
import { plural, time } from '../format';
import { go } from '../nav';
import { playList } from '../player';
import { skeletonRows, songList } from '../songlist';
import { isDemo, loadPlaylists, loadShares, loadSongs, on, songDuration, store } from '../store';
import { closeDialog, confirmDialog, customDialog, promptDialog, shareBox, toast } from '../ui';
import { backLink, busy, errorState, viewHead, type Dispose } from './common';

export function renderPlaylists(root: HTMLElement): Dispose {
  const box = h('div', {});
  const name = h('input', { class: 'field-input', name: 'name', placeholder: 'Nombre de la playlist', maxlength: 100, 'aria-label': 'Nombre de la nueva playlist' });
  const create = h('button', { class: 'btn btn--primary', type: 'submit' }, icon('plus'), 'Crear');
  const form = h(
    'form',
    {
      class: 'inline-form',
      onsubmit: async (e: Event) => {
        e.preventDefault();
        if (!name.value.trim()) {
          name.focus();
          return;
        }
        await busy(create, async () => {
          try {
            const { playlist } = await api<{ playlist: Playlist }>('POST', '/playlists', { name: name.value });
            await loadPlaylists(true);
            go(`#/playlists/${playlist.id}`);
          } catch (err) {
            toast(errorMessage(err), 'error');
          }
        });
      },
    },
    name,
    create,
  );
  const draw = () => {
    const lists = store.playlists ?? [];
    if (lists.length === 0) {
      box.replaceChildren(
        h('div', { class: 'empty' }, h('h2', { class: 'empty-title' }, 'Aún no tienes playlists'), h('p', { class: 'empty-text' }, 'Crea una arriba y añádele canciones desde la biblioteca con el botón de opciones de cada una.')),
      );
      return;
    }
    box.replaceChildren(
      h(
        'ul',
        { class: 'cards', role: 'list' },
        ...lists.map((p) => {
          const dur = p.songIds.reduce((n, id) => n + (songDuration(store.songs?.find((s) => s.id === id) ?? ({ versions: [] } as unknown as Song)) ?? 0), 0);
          return h(
            'li',
            { class: 'card-row' },
            h('a', { class: 'card-link', href: `#/playlists/${p.id}` }, h('span', { class: 'card-title' }, p.name), h('span', { class: 'card-sub' }, `${plural(p.songIds.length, 'canción', 'canciones')}${dur ? ` · ${time(dur)}` : ''}`)),
            h('span', {}),
          );
        }),
      ),
    );
  };
  root.replaceChildren(h('div', { class: 'view' }, viewHead('Playlists'), isDemo() ? null : form, box));
  box.replaceChildren(skeletonRows(3));
  const load = () =>
    Promise.all([loadPlaylists(), loadSongs()])
      .then(draw)
      .catch((err) => box.replaceChildren(errorState(err, load)));
  load();
  return on('playlists', draw);
}

export function renderPlaylist(root: HTMLElement, id: string): Dispose {
  let disposeList: Dispose = () => {};
  const draw = () => {
    disposeList();
    const p = store.playlists?.find((x) => x.id === id);
    if (!p) {
      root.replaceChildren(h('div', { class: 'view' }, backLink('#/playlists', 'Playlists'), h('div', { class: 'empty' }, h('h1', { class: 'empty-title' }, 'Esta playlist ya no existe'))));
      return;
    }
    const songs = p.songIds.map((sid) => store.songs?.find((s) => s.id === sid)).filter((s): s is Song => !!s);
    const demo = isDemo();
    const share = store.shares?.find((s) => s.kind === 'playlist' && s.targetId === p.id);
    const save = async (ids: string[]) => {
      try {
        await api('PUT', `/playlists/${p.id}/items`, { songIds: ids });
        await loadPlaylists(true);
      } catch (err) {
        toast(errorMessage(err), 'error');
      }
    };
    const move = (i: number, d: number) => {
      const ids = [...p.songIds];
      const j = i + d;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      void save(ids);
    };
    const list = songList(songs, {
      source: p.name,
      menu: (s, i) =>
        songMenu(s, [
          ...(i > 0 ? [{ label: 'Subir en la lista', icon: 'arrowUp' as const, action: () => move(i, -1) }] : []),
          ...(i < songs.length - 1 ? [{ label: 'Bajar en la lista', icon: 'arrowDown' as const, action: () => move(i, 1) }] : []),
          { label: 'Quitar de la playlist', icon: 'close', action: () => void save(p.songIds.filter((x) => x !== s.id)) },
        ]),
    });
    disposeList = list.dispose;
    root.replaceChildren(
      h(
        'div',
        { class: 'view' },
        backLink('#/playlists', 'Playlists'),
        viewHead(p.name, plural(songs.length, 'canción', 'canciones'), [
          songs.length ? h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': `Reproducir ${p.name}`, onclick: () => playList(songs, 0, { source: p.name }) }, icon('play')) : null,
          demo ? null : h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => addSongs(p) }, icon('plus'), 'Añadir canciones'),
          demo || share ? null : h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => void shareThing('playlist', p.id) }, icon('link'), 'Compartir'),
          demo ? null : h(
            'button',
            {
              type: 'button',
              class: 'btn btn--ghost',
              onclick: async () => {
                const name = await promptDialog({ title: 'Renombrar playlist', label: 'Nombre', value: p.name, confirm: 'Guardar' });
                if (!name) return;
                try {
                  await api('PATCH', `/playlists/${p.id}`, { name });
                  await loadPlaylists(true);
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              },
            },
            icon('edit'),
            'Renombrar',
          ),
        ].filter((x): x is HTMLButtonElement => !!x)),
        share ? h('div', { class: 'section', style: 'margin-top:0;margin-bottom:24px' }, h('p', { class: 'field-label', style: 'margin-bottom:6px' }, 'Enlace público'), shareBox(shareUrl(share.token))) : null,
        songs.length ? list.el : h('div', { class: 'empty' }, h('h2', { class: 'empty-title' }, 'Playlist vacía'), demo ? null : h('p', { class: 'empty-text' }, 'Añade canciones de tu biblioteca.'), demo ? null : h('button', { type: 'button', class: 'btn btn--primary', onclick: () => addSongs(p) }, icon('plus'), 'Añadir canciones')),
        demo ? null : h(
          'section',
          { class: 'section' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--danger',
              onclick: async () => {
                if (!(await confirmDialog({ title: `¿Borrar «${p.name}»?`, body: 'Solo se borra la lista; las canciones siguen en tu biblioteca.', confirm: 'Borrar playlist', danger: true }))) return;
                try {
                  await api('DELETE', `/playlists/${p.id}`);
                  await loadPlaylists(true);
                  go('#/playlists');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              },
            },
            icon('trash'),
            'Borrar playlist',
          ),
        ),
      ),
    );
  };
  root.replaceChildren(h('div', { class: 'view' }, skeletonRows()));
  const load = () =>
    Promise.all([loadPlaylists(), loadSongs(), loadShares()])
      .then(draw)
      .catch((err) => root.replaceChildren(errorState(err, load)));
  load();
  const offs = [on('playlists', draw), on('songs', draw), on('shares', draw)];
  return () => {
    offs.forEach((f) => f());
    disposeList();
  };
}

/** Diálogo con casillas para elegir canciones de la biblioteca. */
export function pickSongs(title: string, selected: string[], confirm: string, onSave: (ids: string[]) => Promise<void>): void {
  const songs = store.songs ?? [];
  const chosen = new Set(selected);
  if (songs.length === 0) {
    customDialog(title, h('p', { class: 'dlg-text' }, 'Tu biblioteca está vacía: sube canciones primero.'));
    return;
  }
  const saveBtn = h('button', { type: 'button', class: 'btn btn--primary' }, confirm);
  saveBtn.onclick = () =>
    busy(saveBtn, async () => {
      const ordered = [...selected.filter((id) => chosen.has(id)), ...songs.map((s) => s.id).filter((id) => chosen.has(id) && !selected.includes(id))];
      await onSave(ordered);
      closeDialog();
    });
  customDialog(
    title,
    h(
      'div',
      { class: 'field' },
      h(
        'ul',
        { class: 'pick-list', role: 'list' },
        ...songs.map((s) =>
          h(
            'li',
            {},
            h(
              'label',
              { class: 'pick-item check' },
              h('input', {
                type: 'checkbox',
                checked: chosen.has(s.id),
                onchange: (e: Event) => ((e.target as HTMLInputElement).checked ? chosen.add(s.id) : chosen.delete(s.id)),
              }),
              h('span', { style: 'display:grid;min-width:0' }, h('span', { class: 'row-title' }, s.title), h('span', { class: 'row-artist' }, s.artist || 'Artista desconocido')),
            ),
          ),
        ),
      ),
      h('div', { class: 'dlg-actions' }, saveBtn),
    ),
  );
}

function addSongs(p: Playlist) {
  pickSongs(`Canciones de «${p.name}»`, p.songIds, 'Guardar', async (ids) => {
    try {
      await api('PUT', `/playlists/${p.id}/items`, { songIds: ids });
      await loadPlaylists(true);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  });
}
