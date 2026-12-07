import { api, type Song, type Version } from '../api';
import { act, songActions } from '../actions';
import { h, icon, iconButton } from '../dom';
import { artistLine, bytes, date, plural, time } from '../format';
import { go } from '../nav';
import { onPlayer, player, playList, switchVersion } from '../player';
import { activeVersion, canEdit, onLibrary, songById } from '../store';
import { confirmDialog, promptDialog, toast } from '../ui';
import { ACCEPT, enqueue } from '../uploader';
import { WaveScrubber } from '../waveform';
import { backLink, busy, topbar, type Dispose } from './common';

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
  draw();
  offs.push(onLibrary(draw));
  return () => offs.forEach((f) => f());

  function view(song: Song): HTMLElement {
    const editable = canEdit(song);
    const active = activeVersion(song);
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

    const menuItems = () => songActions(song);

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
          { class: 'view-head view-head--section' },
          h('h2', { class: 'section-title', id: 'ver-title' }, 'Versiones'),
          editable
            ? h('button', { type: 'button', class: 'btn btn--ghost btn--compact', 'aria-label': 'Subir una nueva versión', onclick: () => fileInput.click() }, icon('upload'), 'Subir versión')
            : null,
        ),
        fileInput,
        h('ul', { class: 'cards', role: 'list' }, ...song.versions.slice().reverse().map((v) => versionRow(song, v))),
      ),
      !editable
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
              await busy(save, () => act(() => api('PATCH', `/songs/${song.id}`, { title: title.value, artist: artist.value }), 'Cambios guardados.'));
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
    const editable = canEdit(song);
    return h(
      'li',
      { class: 'card-row version-row', 'data-active': String(isActive) },
      h(
        'div',
        { class: 'card-text' },
        h('span', { class: 'card-title' }, v.label),
        h('span', { class: 'card-sub' }, `${time(v.durationS)} · ${bytes(v.sizeBytes)} · ${date(v.createdAt)}${v.peaks ? '' : ' · sin forma de onda'}`),
      ),
      h(
        'div',
        { class: 'row-actions' },
        iconButton('play', `Reproducir ${v.label}`, {
          onclick: () => {
            if (player.current?.song.id === song.id) switchVersion(v.id);
            else playList([{ ...song, activeVersionId: v.id }], 0, { source: song.title });
          },
        }),
        editable && !isActive
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn--plain',
                onclick: () => void act(() => api('PATCH', `/songs/${song.id}`, { activeVersionId: v.id }), `«${v.label}» es ahora la versión activa.`),
              },
              'Hacer activa',
            )
          : null,
        editable
          ? iconButton('edit', `Renombrar ${v.label}`, {
              onclick: async () => {
                const label = await promptDialog({ title: 'Renombrar versión', label: 'Nombre de la versión', value: v.label, confirm: 'Guardar', maxLength: 60 });
                if (label) await act(() => api('PATCH', `/versions/${v.id}`, { label }));
              },
            })
          : null,
        editable
          ? iconButton('trash', `Borrar ${v.label}`, {
              onclick: async () => {
                const ok = await confirmDialog({ title: `¿Borrar «${v.label}»?`, body: 'Se borrará este archivo; las demás versiones se quedan. No se puede deshacer.', confirm: 'Borrar versión', danger: true });
                if (ok) await act(() => api('DELETE', `/versions/${v.id}`), 'Versión borrada.');
              },
            })
          : null,
      ),
    );
  }
}
