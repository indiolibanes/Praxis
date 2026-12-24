import { useState } from 'react';
import type { MessageOperation } from '../src/domain/webmail-contract';
import type { Folder } from './mail-copy';
import { a } from './mail-actions-copy';

export type FolderRole = 'inbox' | 'archive' | 'junk' | 'trash' | 'other';
export function folderRole(path: string, folders: Folder[]): FolderRole {
  const use = folders.find((folder) => folder.path === path)?.specialUse;
  const name = (use?.slice(1) || path).toLowerCase();
  if (name === 'inbox') return 'inbox';
  if (name === 'archive' || name === 'all') return 'archive';
  if (name === 'junk' || name === 'spam') return 'junk';
  return name === 'trash' ? 'trash' : 'other';
}
export type Act = (operation: MessageOperation, destination?: string) => void;

// Filing actions shared by the selection bar and the open message.
export function MailActions({ role, folder, folders, starred, pinned, disabled, act }: {
  role: FolderRole; folder: string; folders: Folder[]; starred: boolean; pinned: boolean; disabled: boolean; act: Act;
}) {
  const [erasing, erase] = useState(false);
  const button = (label: string, run: () => void, extra = '') => (
    <button type="button" className={'mail-button' + extra} disabled={disabled} onClick={run}>
      {label}
    </button>
  );
  const discarded = role === 'trash' || role === 'junk';
  return (
    <div className="mail-actions mail-filing" role="group" aria-label={a.actions}>
      {role !== 'archive' && !discarded && button(a.archive, () => act('archive'), ' mail-do-archive')}
      {role === 'junk' ? button(a.notSpam, () => act('inbox'), ' mail-do-inbox')
        : role !== 'trash' && button(a.spam, () => act('spam'), ' mail-do-spam')}
      {role === 'trash' && button(a.restore, () => act('inbox'), ' mail-do-inbox')}
      {!discarded ? (
        button(a.trash, () => act('trash'), ' mail-do-trash')
      ) : erasing ? (
        <>
          {button(a.eraseConfirm, () => { erase(false); act('delete'); }, ' mail-do-delete mail-danger')}
          {button(a.cancel, () => erase(false))}
        </>
      ) : (
        button(a.erase, () => erase(true), ' mail-do-erase')
      )}
      {button(starred ? a.unstar : a.star, () => act(starred ? 'unstar' : 'star'), ' mail-do-star')}
      {button(pinned ? a.unpin : a.pin, () => act(pinned ? 'unpin' : 'pin'), ' mail-do-pin')}
      {folders.length > 1 && (
        <select
          className="mail-button mail-do-move"
          aria-label={a.move}
          disabled={disabled}
          value=""
          onChange={(event) => act('move', event.target.value)}
        >
          <option value="" disabled>
            {a.move}
          </option>
          {folders.filter((item) => item.path !== folder).map((item) => (
            <option key={item.path} value={item.path}>
              {item.name || item.path}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
