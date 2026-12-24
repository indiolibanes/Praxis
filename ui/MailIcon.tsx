// One line icon per kind of action, so buttons are told apart at a glance.
const paths = {
  compose: 'M4 20h4L19 9l-4-4L4 16z M14 6l4 4',
  accounts: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7 M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14.5c2 .8 3 2.8 3 5.5',
  reply: 'M9 7l-5 5 5 5 M4 12h9c4 0 7 2 7 6',
  replyAll: 'M8 7l-5 5 5 5 M13 7l-5 5 5 5 M8 12h7c3 0 6 2 6 6',
  forward: 'M15 7l5 5-5 5 M20 12h-9c-4 0-7 2-7 6',
  read: 'M3 10l9-6 9 6v10H3z M3 10l9 6 9-6',
  unread: 'M3 6h18v12H3z M3 7l9 7 9-7',
  archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
  inbox: 'M4 4h16l1 9v7H3v-7z M3 13h5l2 3h4l2-3h5',
  spam: 'M12 3l10 17H2z M12 10v4 M12 17v.5',
  trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13 M10 11v5 M14 11v5',
  star: 'M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4l-5.6 2.9 1.1-6.2L3 9.7l6.2-.9z',
  pin: 'M9 3h6l-1 6 4 4H6l4-4z M12 13v8',
  move: 'M3 6h6l2 2h10v11H3z M9 14h7 M13 11l3 3-3 3',
  search: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14 M15 15l6 6',
  close: 'M6 6l12 12 M18 6L6 18',
  sent: 'M21 3L3 10l7 3 3 7z M10 13l11-10',
  drafts: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 13h6 M9 17h4',
  folder: 'M3 6h6l2 2h10v11H3z',
  rename: 'M4 20h16 M6 16l10-10 3 3L9 19H6z',
};
export type IconName = keyof typeof paths;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="mail-glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} />
    </svg>
  );
}
