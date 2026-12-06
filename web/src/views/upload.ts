import { h, icon, iconButton } from '../dom';
import { bytes } from '../format';
import { isDemo, on, songById, store } from '../store';
import { quotaMeter } from '../ui';
import { ACCEPT, cancel, clearFinished, enqueue, jobs, onJobs, type Job } from '../uploader';
import { viewHead, type Dispose } from './common';

export function renderUpload(root: HTMLElement): Dispose {
  const demo = isDemo();
  const input = h('input', {
    type: 'file',
    multiple: true,
    accept: ACCEPT,
    hidden: true,
    onchange: () => {
      if (input.files?.length) enqueue([...input.files]);
      input.value = '';
    },
  });
  const zone = h(
    'div',
    {
      class: 'dropzone',
      'aria-disabled': demo ? 'true' : null,
      ondragover: (e: Event) => {
        if (demo) return;
        e.preventDefault();
        e.stopPropagation();
        zone.classList.add('is-over');
      },
      ondragleave: () => zone.classList.remove('is-over'),
      ondrop: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        zone.classList.remove('is-over');
        if (demo) return;
        const files = (e as DragEvent).dataTransfer?.files;
        if (files?.length) enqueue([...files]);
      },
    },
    icon('upload'),
    h('h2', { class: 'dropzone-title' }, 'Arrastra tus canciones aquí'),
    h('p', { class: 'dropzone-text' }, 'MP3, M4A, AAC, WAV, FLAC, OGG, Opus o AIFF. Hasta 100 MB por archivo; puedes soltar varias a la vez. Si el nombre es «Artista - Título», se rellena solo.'),
    h('button', { type: 'button', class: 'btn btn--primary', disabled: demo, onclick: () => input.click() }, 'Elegir archivos'),
    input,
  );
  const quotaBox = h('div', { class: 'quota--wide', style: 'margin-bottom:24px' });
  const list = h('ul', { class: 'uploads', role: 'list', 'aria-label': 'Subidas' });
  const clearBtn = h('button', { type: 'button', class: 'btn btn--plain', onclick: clearFinished }, 'Limpiar terminadas');
  const rows = new Map<number, HTMLElement>();

  const row = (job: Job): HTMLElement => {
    const target = job.songId ? songById(job.songId)?.title : null;
    const status = h('span', { class: 'upload-status' });
    const bar = h('div', { class: 'progress-bar' });
    const act = h('div', { class: 'row-actions' });
    const li = h(
      'li',
      { class: 'upload' },
      h('div', { style: 'min-width:0;display:grid;gap:2px' }, h('span', { class: 'upload-name' }, job.file.name), status),
      act,
      h('div', { class: 'progress', 'aria-hidden': 'true' }, bar),
    );
    const update = () => {
      li.dataset.status = job.status;
      const pct = Math.round(job.progress * 100);
      status.textContent = `${target ? `Nueva versión de «${target}» · ` : ''}${bytes(job.file.size)} · ${job.message}${job.status === 'uploading' ? ` ${pct} %` : ''}`;
      bar.style.setProperty('--p', String(job.status === 'done' ? 1 : job.progress));
      const live = ['queued', 'analyzing', 'uploading', 'finishing'].includes(job.status);
      act.replaceChildren(
        live ? iconButton('close', `Cancelar ${job.file.name}`, { onclick: () => cancel(job) }) : job.status === 'done' && job.song ? h('a', { class: 'btn btn--plain', href: `#/cancion/${job.song.id}` }, 'Ver') : h('span', {}),
      );
    };
    (li as HTMLElement & { update?: () => void }).update = update;
    update();
    return li;
  };

  const drawAll = () => {
    rows.clear();
    list.replaceChildren(
      ...jobs.map((j) => {
        const r = row(j);
        rows.set(j.id, r);
        return r;
      }),
    );
    clearBtn.hidden = !jobs.some((j) => ['done', 'error', 'cancelled'].includes(j.status));
  };
  const drawQuota = () => quotaBox.replaceChildren(store.user ? quotaMeter(store.user) : '');

  root.replaceChildren(
    h(
      'div',
      { class: 'view' },
      viewHead('Subir', null, [clearBtn]),
      demo ? h('p', { class: 'notice' }, h('strong', {}, 'Cuenta demo: '), 'aquí no se puede subir nada. Crea tu propia cuenta (100 MB gratis) para probarlo.') : null,
      quotaBox,
      zone,
      list,
    ),
  );
  drawAll();
  drawQuota();
  const offs = [
    onJobs((job) => {
      if (job && rows.has(job.id)) {
        (rows.get(job.id) as HTMLElement & { update: () => void }).update();
        clearBtn.hidden = !jobs.some((j) => ['done', 'error', 'cancelled'].includes(j.status));
      } else drawAll();
    }),
    on('user', drawQuota),
  ];
  return () => offs.forEach((f) => f());
}
