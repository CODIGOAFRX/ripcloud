// Iconos propios: rejilla de 24, trazo de 1.75 con extremos redondeados.
// Los de transporte (reproducir, pausa, anterior, siguiente) van rellenos.

const stroke = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
const fill = (body: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true" focusable="false">${body}</svg>`;

export const icons = {
  play: fill('<path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6Z"/>'),
  pause: fill('<rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/>'),
  prev: fill('<rect x="5" y="5" width="2.4" height="14" rx="1"/><path d="M19 6.1v11.8a1 1 0 0 1-1.55.83L9.3 13.2a1.45 1.45 0 0 1 0-2.4l8.15-5.53A1 1 0 0 1 19 6.1Z"/>'),
  next: fill('<rect x="16.6" y="5" width="2.4" height="14" rx="1"/><path d="M5 6.1v11.8a1 1 0 0 0 1.55.83l8.15-5.53a1.45 1.45 0 0 0 0-2.4L6.55 5.27A1 1 0 0 0 5 6.1Z"/>'),
  shuffle: stroke('<path d="M3 7h3.5c2 0 3.2 1 4.3 2.7l2.4 4.6C14.3 16 15.5 17 17.5 17H21"/><path d="M3 17h3.5c1.4 0 2.4-.5 3.2-1.4M14.3 8.4c.8-.9 1.8-1.4 3.2-1.4H21"/><path d="m18.5 4.5 2.5 2.5-2.5 2.5M18.5 14.5l2.5 2.5-2.5 2.5"/>'),
  repeat: stroke('<path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20"/><path d="m17 4 3 3-3 3"/><path d="M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4"/><path d="m7 20-3-3 3-3"/>'),
  repeatOne: stroke('<path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20"/><path d="m17 4 3 3-3 3"/><path d="M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4"/><path d="m7 20-3-3 3-3"/><path d="M11.5 10.5 13 9.5v5"/>'),
  volume: stroke('<path d="M4 9.5h3l4.5-4v13L7 14.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
  mute: stroke('<path d="M4 9.5h3l4.5-4v13L7 14.5H4z"/><path d="m16 10 4 4M20 10l-4 4"/>'),
  more: fill('<circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/>'),
  plus: stroke('<path d="M12 5v14M5 12h14"/>'),
  upload: stroke('<path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4 14v3.5A2.5 2.5 0 0 0 6.5 20h11a2.5 2.5 0 0 0 2.5-2.5V14"/>'),
  library: stroke('<path d="M4 9v6M8 6v12M12 9v6M16 4v16M20 10v4"/>'),
  playlist: stroke('<path d="M4 6h11M4 11h11M4 16h6"/><path d="M18 18.5V8l3-1"/><circle cx="16" cy="18.5" r="2"/>'),
  settings: stroke('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  admin: stroke('<path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.6 7 9 4.1-1.4 7-4.8 7-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  close: stroke('<path d="M6 6l12 12M18 6 6 18"/>'),
  chevronDown: stroke('<path d="m6 9 6 6 6-6"/>'),
  chevronLeft: stroke('<path d="m15 6-6 6 6 6"/>'),
  link: stroke('<path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1"/><path d="M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"/>'),
  trash: stroke('<path d="M4.5 7h15M10 11v6M14 11v6"/><path d="M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.5 7"/><path d="M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7"/>'),
  edit: stroke('<path d="M14.5 5.5l4 4"/><path d="M4 20l1-4.5L16 4.5a1.4 1.4 0 0 1 2 0l1.5 1.5a1.4 1.4 0 0 1 0 2L8.5 19z"/>'),
  check: stroke('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  arrowUp: stroke('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  arrowDown: stroke('<path d="M12 5v14M6 13l6 6 6-6"/>'),
  queue: stroke('<path d="M4 6h16M4 11h16M4 16h9"/><path d="M17 14.5v5l4-2.5z"/>'),
  logout: stroke('<path d="M14 4h3.5A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5H14"/><path d="M10 16l-4-4 4-4M6 12h10"/>'),
  versions: stroke('<rect x="4" y="8" width="12" height="12" rx="2"/><path d="M8 4.5h9.5A2.5 2.5 0 0 1 20 7v9.5"/>'),
  share: stroke('<circle cx="9" cy="8" r="3.5"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M18 8v6M15 11h6"/>'),
  image: stroke('<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9.5" cy="9.5" r="1.75"/><path d="m20 15-4.5-4.5L6 20"/>'),
  copy: stroke('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  grip: fill('<circle cx="9" cy="6.5" r="1.5"/><circle cx="15" cy="6.5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="17.5" r="1.5"/><circle cx="15" cy="17.5" r="1.5"/>'),
} as const;

export type IconName = keyof typeof icons;
