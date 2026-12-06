import { api, errorMessage, type Song, type Version } from '../api';
import { addToPlaylistFlow, deleteSongFlow, publicLinkItems, replaceSong } from '../actions';
import { h, icon, iconButton } from '../dom';
import { bytes, date, plural, time } from '../format';
import { go } from '../nav';
import { onPlayer, player, playList, switchVersion } from '../player';
import { isDemo, loadSongs, on, songById, store } from '../store';
import { confirmDialog, promptDialog, toast, type MenuItem } from '../ui';
import { ACCEPT, enqueue } from '../uploader';
import { WaveScrubber } from '../waveform';
import { backLink, busy, errorState, topbar, type Dispose } from './common';
import { artistLine } from '../songlist';

export function renderSong(root: HTMLElement, id: string): Dispose {
  const offs: Dispose[] = [];
  const draw = () => {
    const song = songById(id);
    if (!song) {
      root.replaceChildren(
        h('div', { class: 'view' }, backLink('#/biblioteca', 'Biblioteca'), h('div', { class: 'empty' }, h('h1', { class: 'empty-title' }, 'Esta canción ya no existe'), h('p', { class: 'empty-text' }, 'Puede que se haya borrado. Vuelve a la biblioteca.'))),
      );
      return;
    }
    root.replaceChildren(view(song));
  };
  if (store.songs) draw();
  else
    loadSongs()
      .then(draw)
      .catch((err) => root.replaceChildren(errorState(err, draw)));
  offs.push(on('songs', draw));
  return () => offs.forEach((f) => f());

  function view(song: Song): HTMLElement {
    // La demo y las canciones compartidas conmigo son de solo lectura.
    const demo = isDemo() || !!song.shared;
    const active = song.versions.find((v) => v.id === song.activeVersionId) ?? song.versions[0];
    const preview = new WaveScrubber({ label: 'Forma de onda de la versión activa', onSeek: () => {} });
    preview.el.removeAttribute('role');
    preview.el.removeAttribute('tabindex');
    preview.el.setAttribute('aria-hidden', 'true');
    preview.setPeaks(active?.peaks ?? null);
    preview.setDuration(active?.durationS ?? 0);
    const sync = () => {
      if (player.current?.song.id === song.id && player.version?.id === active?.id) preview.setTime(player.time);
      else preview.setTime(0);
    };
    offs.push(onPlayer('time', sync));

    const title = h('input', { class: 'field-input', name: 'title', value: song.title, required: true, maxlength: 200 });
    const artist = h('input', { class: 'field-input', name: 'artist', value: song.artist, maxlength: 200, placeholder: 'Sin artista' });
    const save = h('button', { class: 'btn btn--ghost', type: 'submit' }, 'Guardar');
    const fileInput = h('input', {
      type: 'file',
      accept: ACCEPT,
      hidden: true,
      onchange: () => {
        const f = fileInput.files?.[0];
        if (!f) return;
        enqueue([f], { songId: song.id });
        toast('Subiendo la nueva versión. Puedes seguir el progreso en Subir.');
        go('#/subir');
      },
    });

    const menuItems = (): MenuItem[] => {
      if (song.shared) return [{ label: 'Añadir a una playlist', icon: 'playlist', action: () => void addToPlaylistFlow(song) }];
      if (isDemo()) return publicLinkItems('song', song.id);
      return [
        { label: 'Añadir a una playlist', icon: 'playlist', action: () => void addToPlaylistFlow(song) },
        ...publicLinkItems('song', song.id),
        {
          label: 'Borrar canción',
          icon: 'trash',
          danger: true,
          action: async () => {
            if (await deleteSongFlow(song)) go('#/biblioteca');
          },
        },
      ];
    };

    return h(
      'div',
      { class: 'view' },
      topbar('#/biblioteca', 'Biblioteca', menuItems().length ? menuItems : null, `Opciones de ${song.title}`),
      h(
        'header',
        { class: 'detail-head' },
        h('h1', { class: 'view-title', id: 'view-title' }, song.title),
        h('p', { class: 'view-sub' }, `${artistLine(song)} · ${plural(song.versions.length, 'versión', 'versiones')}`),
        h(
          'div',
          { class: 'action-row' },
          h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': `Reproducir ${song.title}`, onclick: () => playList([song], 0, { source: song.title }) }, icon('play')),
        ),
      ),
      h('div', { class: 'song-hero' }, preview.el),
      h(
        'section',
        { class: 'section', 'aria-labelledby': 'ver-title' },
        h(
          'div',
          { class: 'view-head', style: 'margin-bottom:12px' },
          h('h2', { class: 'section-title', id: 'ver-title', style: 'margin:0' }, 'Versiones'),
          demo ? null : h('button', { type: 'button', class: 'btn btn--ghost btn--compact', 'aria-label': 'Subir una nueva versión', onclick: () => fileInput.click() }, icon('upload'), 'Subir versión'),
        ),
        fileInput,
        h('ul', { class: 'cards', role: 'list' }, ...song.versions.slice().reverse().map((v) => versionRow(song, v))),
      ),
      demo
        ? null
        : h(
        'section',
        { class: 'section', 'aria-labelledby': 'data-title' },
        h('h2', { class: 'section-title', id: 'data-title' }, 'Datos'),
        h(
          'form',
          {
            class: 'form-row',
            onsubmit: async (e: Event) => {
              e.preventDefault();
              if (!title.value.trim()) {
                title.setAttribute('aria-invalid', 'true');
                toast('El título no puede quedar vacío.', 'error');
                title.focus();
                return;
              }
              await busy(save, async () => {
                try {
                  const { song: updated } = await api<{ song: Song }>('PATCH', `/songs/${song.id}`, { title: title.value, artist: artist.value });
                  replaceSong(updated);
                  toast('Cambios guardados.');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              });
            },
          },
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Título'), title),
          h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Artista'), artist),
          save,
        ),
      ),
    );
  }

  function versionRow(song: Song, v: Version): HTMLElement {
    const isActive = v.id === song.activeVersionId;
    return h(
      'li',
      { class: 'card-row version-row', 'data-active': String(isActive) },
      h(
        'div',
        { style: 'min-width:0;display:grid' },
        h('span', { class: 'card-title' }, v.label),
        h('span', { class: 'card-sub' }, `${time(v.durationS)} · ${bytes(v.sizeBytes)} · ${date(v.createdAt)}${v.peaks ? '' : ' · sin forma de onda'}`),
      ),
      h(
        'div',
        { class: 'row-actions' },
        iconButton('play', `Reproducir ${v.label}`, {
          onclick: () => {
            if (player.current?.song.id === song.id) switchVersion(v.id);
            else {
              playList([{ ...song, activeVersionId: v.id }], 0, { source: song.title });
            }
          },
        }),
        isActive || (isDemo() || !!song.shared)
          ? null
          : h(
              'button',
              {
                type: 'button',
                class: 'btn btn--plain',
                onclick: async () => {
                  try {
                    const { song: updated } = await api<{ song: Song }>('PATCH', `/songs/${song.id}`, { activeVersionId: v.id });
                    replaceSong(updated);
                    toast(`«${v.label}» es ahora la versión activa.`);
                  } catch (err) {
                    toast(errorMessage(err), 'error');
                  }
                },
              },
              'Hacer activa',
            ),
        (isDemo() || !!song.shared)
          ? null
          : iconButton('edit', `Renombrar ${v.label}`, {
          onclick: async () => {
            const label = await promptDialog({ title: 'Renombrar versión', label: 'Nombre de la versión', value: v.label, confirm: 'Guardar', maxLength: 60 });
            if (!label) return;
            try {
              await api('PATCH', `/versions/${v.id}`, { label });
              await loadSongs(true);
              const s = songById(song.id);
              if (s) replaceSong(s);
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          },
        }),
        (isDemo() || !!song.shared)
          ? null
          : iconButton('trash', `Borrar ${v.label}`, {
          onclick: async () => {
            const ok = await confirmDialog({ title: `¿Borrar «${v.label}»?`, body: 'Se borrará este archivo; las demás versiones se quedan. No se puede deshacer.', confirm: 'Borrar versión', danger: true });
            if (!ok) return;
            try {
              await api('DELETE', `/versions/${v.id}`);
              await loadSongs(true);
              const s = songById(song.id);
              if (s) replaceSong(s);
              toast('Versión borrada.');
            } catch (err) {
              toast(errorMessage(err), 'error');
            }
          },
        }),
      ),
    );
  }
}
