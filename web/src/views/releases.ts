import { api, coverUrl, errorMessage, putCover, shareUrl, type Release, type ReleaseKind, type Song } from '../api';
import { bigCover, coverSlot, pickImage, prepareCover } from '../art';
import { shareThing, songMenu } from '../actions';
import { h, icon } from '../dom';
import { plural, time } from '../format';
import { go } from '../nav';
import { playList, refreshSong } from '../player';
import { skeletonRows, songList } from '../songlist';
import { emit, isDemo, loadReleases, loadShares, loadSongs, on, refreshUser, songDuration, store } from '../store';
import { confirmDialog, promptDialog, shareBox, toast } from '../ui';
import { ACCEPT, enqueue } from '../uploader';
import { pickSongs } from './playlists';
import { backLink, busy, errorState, viewHead, type Dispose } from './common';

const KIND_LABEL: Record<ReleaseKind, string> = { album: 'Álbum', singles: 'Singles' };

function songsOf(r: Release): Song[] {
  return r.songIds.map((id) => store.songs?.find((s) => s.id === id)).filter((s): s is Song => !!s);
}

/**
 * Portada de la tarjeta: la del lanzamiento. Sin ella, un mosaico con las portadas de los
 * primeros singles: 1 → a tamaño completo, 2 → dos mitades, 3 → una grande y dos apiladas, 4 → 2×2.
 */
function releaseCover(r: Release): HTMLElement {
  if (r.cover) return bigCover(r.cover);
  const covers = songsOf(r)
    .map((s) => s.cover)
    .filter((c): c is string => !!c)
    .slice(0, 4);
  if (covers.length === 0) return h('div', { class: 'cover cover--empty', 'aria-hidden': 'true' }, icon('library'));
  return h(
    'div',
    { class: `cover-mosaic cover-mosaic--${covers.length}`, 'aria-hidden': 'true' },
    ...covers.map((c) => h('img', { src: coverUrl(c), alt: '', loading: 'lazy' })),
  );
}

function songArtSmall(s: Song): HTMLElement {
  return coverSlot(s).el;
}

/** Pide una imagen, la recorta/reduce y la sube. Devuelve true si se guardó. */
async function chooseAndUpload(path: string): Promise<boolean> {
  const file = await pickImage();
  if (!file) return false;
  try {
    const blob = await prepareCover(file);
    await putCover(path, blob);
    await Promise.all([loadSongs(true), loadReleases(true), refreshUser()]);
    store.songs?.forEach(refreshSong);
    toast('Portada guardada.');
    return true;
  } catch (err) {
    toast(errorMessage(err), 'error');
    return false;
  }
}

export function renderReleases(root: HTMLElement): Dispose {
  const box = h('div', {});
  const formBox = h('div', {});
  const newBtn = h(
    'button',
    {
      type: 'button',
      class: 'btn btn--primary',
      'aria-expanded': 'false',
      onclick: () => {
        const open = formBox.childElementCount === 0;
        newBtn.setAttribute('aria-expanded', String(open));
        formBox.replaceChildren(...(open ? [createForm(() => formBox.replaceChildren())] : []));
        if (open) formBox.querySelector<HTMLInputElement>('input')?.focus();
      },
    },
    icon('plus'),
    'Nuevo lanzamiento',
  );
  const draw = () => {
    const list = store.releases ?? [];
    if (list.length === 0) {
      box.replaceChildren(
        h(
          'div',
          { class: 'empty' },
          h('h2', { class: 'empty-title' }, 'Aún no hay lanzamientos'),
          h('p', { class: 'empty-text' }, 'Agrupa canciones como álbum (una portada para todas) o como singles (cada una con la suya) y compártelas con un enlace.'),
        ),
      );
      return;
    }
    box.replaceChildren(
      h(
        'ul',
        { class: 'release-grid', role: 'list' },
        ...list.map((r) =>
          h(
            'li',
            { class: 'release-card' },
            releaseCover(r),
            h(
              'div',
              {},
              h('a', { href: `#/lanzamientos/${r.id}` }, h('span', { class: 'release-card-title' }, r.title)),
              h('p', { class: 'release-card-sub' }, `${KIND_LABEL[r.kind]} · ${plural(r.songIds.length, 'canción', 'canciones')}`),
            ),
          ),
        ),
      ),
    );
  };
  root.replaceChildren(h('div', { class: 'view' }, viewHead('Lanzamientos', null, isDemo() ? [] : [newBtn]), formBox, box));
  box.replaceChildren(skeletonRows(3));
  const load = () =>
    Promise.all([loadReleases(), loadSongs()])
      .then(draw)
      .catch((err) => box.replaceChildren(errorState(err, load)));
  load();
  const offs = [on('releases', draw), on('songs', draw)];
  return () => offs.forEach((f) => f());
}

function kindControl(name: string, value: ReleaseKind, onChange: (k: ReleaseKind) => void): HTMLElement {
  return h(
    'fieldset',
    { class: 'versions-seg kind-seg' },
    h('legend', { class: 'sr-only' }, 'Tipo de lanzamiento'),
    ...(['album', 'singles'] as const).map((k) =>
      h('label', { class: 'seg' }, h('input', { type: 'radio', name, value: k, checked: k === value, onchange: () => onChange(k) }), h('span', {}, KIND_LABEL[k])),
    ),
  );
}

function createForm(onClose: () => void): HTMLElement {
  let kind: ReleaseKind = 'album';
  let cover: Blob | null = null;
  const chosen = new Set<string>();
  const title = h('input', { class: 'field-input', name: 'title', required: true, maxlength: 120, placeholder: 'Por ejemplo, «Mareas bajas»' });
  const error = h('p', { class: 'form-error', role: 'alert' });
  const preview = h('div', { class: 'cover cover--empty', 'aria-hidden': 'true' }, icon('plus'));
  const kindHint = h('p', { class: 'field-hint' }, 'Una portada para todas las canciones.');
  const setCover = async (file: File) => {
    try {
      cover = await prepareCover(file);
      const img = h('img', { class: 'cover', src: URL.createObjectURL(cover), alt: 'Vista previa de la portada' });
      preview.replaceWith(img);
      picker.querySelector('.cover')?.replaceWith(img);
    } catch (err) {
      error.textContent = errorMessage(err);
    }
  };
  const picker = h(
    'div',
    {
      class: 'cover-picker',
      ondragover: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        picker.classList.add('is-over');
      },
      ondragleave: () => picker.classList.remove('is-over'),
      ondrop: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        picker.classList.remove('is-over');
        const f = (e as DragEvent).dataTransfer?.files?.[0];
        if (f) void setCover(f);
      },
    },
    preview,
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Portada'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn--ghost',
          style: 'justify-self:start',
          onclick: async () => {
            const f = await pickImage();
            if (f) void setCover(f);
          },
        },
        'Elegir imagen',
      ),
      h('p', { class: 'field-hint' }, 'Arrástrala aquí o elígela. Se recorta a cuadrado y se reduce a 1200 px.'),
    ),
  );
  const songs = store.songs ?? [];
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Crear lanzamiento');
  return h(
    'form',
    {
      class: 'create-release',
      'aria-label': 'Nuevo lanzamiento',
      novalidate: true,
      onsubmit: async (e: Event) => {
        e.preventDefault();
        error.textContent = '';
        if (!title.value.trim()) {
          error.textContent = 'Ponle un título al lanzamiento.';
          title.focus();
          return;
        }
        await busy(submit, async () => {
          try {
            const { release } = await api<{ release: Release }>('POST', '/releases', { title: title.value, kind });
            if (cover) await putCover(`/releases/${release.id}/cover`, cover);
            const ids = songs.map((s) => s.id).filter((id) => chosen.has(id));
            if (ids.length) await api('PUT', `/releases/${release.id}/items`, { songIds: ids });
            await Promise.all([loadReleases(true), loadSongs(true), refreshUser()]);
            onClose();
            go(`#/lanzamientos/${release.id}`);
          } catch (err) {
            error.textContent = errorMessage(err);
          }
        });
      },
    },
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Título'), title),
    h(
      'div',
      { class: 'field' },
      h('span', { class: 'field-label' }, 'Tipo'),
      kindControl('new-kind', kind, (k) => {
        kind = k;
        kindHint.textContent = k === 'album' ? 'Una portada para todas las canciones.' : 'Cada canción lleva su propia portada; la del lanzamiento es opcional.';
      }),
      kindHint,
    ),
    picker,
    songs.length
      ? h(
          'fieldset',
          { class: 'field', style: 'border:0;padding:0;margin:0' },
          h('legend', { class: 'field-label', style: 'margin-bottom:6px' }, 'Canciones de tu biblioteca'),
          h(
            'ul',
            { class: 'pick-list', role: 'list', style: 'max-height:240px' },
            ...songs.map((s) =>
              h(
                'li',
                {},
                h(
                  'label',
                  { class: 'pick-item check' },
                  h('input', { type: 'checkbox', onchange: (ev: Event) => ((ev.target as HTMLInputElement).checked ? chosen.add(s.id) : chosen.delete(s.id)) }),
                  h('span', { style: 'display:grid;min-width:0' }, h('span', { class: 'row-title' }, s.title), h('span', { class: 'row-artist' }, s.artist || 'Artista desconocido')),
                ),
              ),
            ),
          ),
          h('p', { class: 'field-hint' }, 'También podrás subir canciones nuevas directamente dentro del lanzamiento.'),
        )
      : null,
    error,
    h('div', { class: 'view-actions' }, submit, h('button', { type: 'button', class: 'btn btn--plain', onclick: onClose }, 'Cancelar')),
  );
}

export function renderRelease(root: HTMLElement, id: string): Dispose {
  let disposeList: Dispose = () => {};
  const draw = () => {
    disposeList();
    const r = store.releases?.find((x) => x.id === id);
    if (!r) {
      root.replaceChildren(h('div', { class: 'view' }, backLink('#/lanzamientos', 'Lanzamientos'), h('div', { class: 'empty' }, h('h1', { class: 'empty-title' }, 'Este lanzamiento ya no existe'))));
      return;
    }
    const songs = songsOf(r);
    const demo = isDemo();
    const total = songs.reduce((n, s) => n + (songDuration(s) ?? 0), 0);
    const share = store.shares?.find((s) => s.kind === 'release' && s.targetId === r.id);
    const save = async (ids: string[]) => {
      try {
        await api('PUT', `/releases/${r.id}/items`, { songIds: ids });
        await Promise.all([loadReleases(true), loadSongs(true)]);
        store.songs?.forEach(refreshSong);
      } catch (err) {
        toast(errorMessage(err), 'error');
      }
    };
    const move = (i: number, d: number) => {
      const ids = [...r.songIds];
      const j = i + d;
      if (j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      void save(ids);
    };
    const fileInput = h('input', {
      type: 'file',
      multiple: true,
      accept: ACCEPT,
      hidden: true,
      onchange: () => {
        if (!fileInput.files?.length) return;
        enqueue([...fileInput.files], { releaseId: r.id });
        toast('Subiendo. Las canciones aparecerán aquí al terminar; el progreso está en Subir.');
      },
    });

    const list = songList(songs, {
      source: `${KIND_LABEL[r.kind]} · ${r.title}`,
      className: `songs--release${r.kind === 'album' ? ' songs--album' : ''}`,
      art: (s) =>
        r.kind === 'album'
          ? h('span', {})
          : isDemo()
            ? songArtSmall(s)
            : h(
              'button',
              {
                type: 'button',
                class: 'single-cover',
                'aria-label': s.cover ? `Cambiar la portada de ${s.title}` : `Poner portada a ${s.title}`,
                title: s.cover ? 'Cambiar portada' : 'Poner portada',
                onclick: () => void chooseAndUpload(`/songs/${s.id}/cover`),
              },
              s.cover ? h('img', { src: coverUrl(s.cover), alt: '' }) : icon('plus'),
            ),
      menu: (s, i) =>
        songMenu(s, [
          ...(i > 0 ? [{ label: 'Subir en la lista', icon: 'arrowUp' as const, action: () => move(i, -1) }] : []),
          ...(i < songs.length - 1 ? [{ label: 'Bajar en la lista', icon: 'arrowDown' as const, action: () => move(i, 1) }] : []),
          ...(r.kind === 'singles' && s.cover
            ? [
                {
                  label: 'Quitar portada',
                  icon: 'close' as const,
                  action: async () => {
                    try {
                      await api('DELETE', `/songs/${s.id}/cover`);
                      await Promise.all([loadSongs(true), loadReleases(true), refreshUser()]);
                      store.songs?.forEach(refreshSong);
                    } catch (err) {
                      toast(errorMessage(err), 'error');
                    }
                  },
                },
              ]
            : []),
          { label: 'Quitar del lanzamiento', icon: 'close', action: () => void save(r.songIds.filter((x) => x !== s.id)) },
        ]),
    });
    disposeList = list.dispose;

    const coverEl = r.cover ? bigCover(r.cover, undefined, `Portada de ${r.title}`) : releaseCover(r);
    const heroCover = isDemo()
      ? coverEl
      : h(
          'button',
          {
            type: 'button',
            class: 'cover-btn',
            'aria-label': r.cover ? 'Cambiar la portada del lanzamiento' : 'Poner portada al lanzamiento',
            onclick: () => void chooseAndUpload(`/releases/${r.id}/cover`),
          },
          coverEl,
          h('span', { class: 'cover-btn-label', 'aria-hidden': 'true' }, icon('edit'), r.cover ? 'Cambiar portada' : 'Poner portada'),
        );
    const dateText = r.releaseDate ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${r.releaseDate}T12:00:00`)) : null;

    root.replaceChildren(
      h(
        'div',
        { class: 'view' },
        backLink('#/lanzamientos', 'Lanzamientos'),
        h(
          'header',
          { class: 'release-hero' },
          heroCover,
          h(
            'div',
            {},
            h('p', { class: 'release-kind' }, KIND_LABEL[r.kind]),
            h('h1', { class: 'view-title', id: 'view-title' }, r.title),
            h('p', { class: 'release-meta' }, [plural(songs.length, 'canción', 'canciones'), total ? time(total) : null, dateText].filter(Boolean).join(' · ')),
            h(
              'div',
              { class: 'view-actions' },
              songs.length ? h('button', { type: 'button', class: 'play-btn play-btn--accent', 'aria-label': `Reproducir ${r.title}`, onclick: () => playList(songs, 0, { source: `${KIND_LABEL[r.kind]} · ${r.title}` }) }, icon('play')) : null,
              demo
                ? null
                : h(
                'button',
                {
                  type: 'button',
                  class: 'btn btn--ghost',
                  onclick: () =>
                    pickSongs(`Canciones de «${r.title}»`, r.songIds, 'Guardar', async (ids) => {
                      await save(ids);
                    }),
                },
                icon('plus'),
                'Añadir canciones',
              ),
              demo ? null : h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => fileInput.click() }, icon('upload'), 'Subir aquí'),
              demo || share ? null : h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => void shareThing('release', r.id) }, icon('link'), 'Compartir'),
              fileInput,
            ),
          ),
        ),
        share ? h('div', { style: 'margin-bottom:24px' }, h('p', { class: 'field-label', style: 'margin-bottom:6px' }, 'Enlace público'), shareBox(shareUrl(share.token))) : null,
        r.kind === 'singles' && songs.length && !isDemo() ? h('p', { class: 'view-sub', style: 'margin:-8px 0 16px' }, 'Toca la miniatura de cada single para elegir su portada.') : null,
        songs.length
          ? list.el
          : h('div', { class: 'empty' }, h('h2', { class: 'empty-title' }, 'Sin canciones todavía'), demo ? null : h('p', { class: 'empty-text' }, 'Añade canciones de tu biblioteca o sube nuevas directamente aquí.')),
        demo
          ? null
          : h(
          'section',
          { class: 'section view-actions' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--ghost',
              onclick: async () => {
                const t = await promptDialog({ title: 'Renombrar lanzamiento', label: 'Título', value: r.title, confirm: 'Guardar', maxLength: 120 });
                if (!t) return;
                try {
                  await api('PATCH', `/releases/${r.id}`, { title: t });
                  await loadReleases(true);
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              },
            },
            icon('edit'),
            'Renombrar',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--ghost',
              onclick: async () => {
                try {
                  await api('PATCH', `/releases/${r.id}`, { kind: r.kind === 'album' ? 'singles' : 'album' });
                  await Promise.all([loadReleases(true), loadSongs(true)]);
                  store.songs?.forEach(refreshSong);
                  emit('songs');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              },
            },
            r.kind === 'album' ? 'Convertir en singles' : 'Convertir en álbum',
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn--danger',
              onclick: async () => {
                if (!(await confirmDialog({ title: `¿Borrar «${r.title}»?`, body: 'Se borra el lanzamiento y su portada; las canciones siguen en tu biblioteca.', confirm: 'Borrar lanzamiento', danger: true }))) return;
                try {
                  await api('DELETE', `/releases/${r.id}`);
                  await Promise.all([loadReleases(true), loadSongs(true), refreshUser()]);
                  go('#/lanzamientos');
                } catch (err) {
                  toast(errorMessage(err), 'error');
                }
              },
            },
            icon('trash'),
            'Borrar lanzamiento',
          ),
        ),
      ),
    );
  };
  root.replaceChildren(h('div', { class: 'view' }, skeletonRows()));
  const load = () =>
    Promise.all([loadReleases(), loadSongs(), loadShares()])
      .then(draw)
      .catch((err) => root.replaceChildren(errorState(err, load)));
  load();
  const offs = [on('releases', draw), on('songs', draw), on('shares', draw)];
  return () => {
    offs.forEach((f) => f());
    disposeList();
  };
}
