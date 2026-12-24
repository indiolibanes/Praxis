import { useLayoutEffect, useState } from 'react';
import { attachmentName, rasterImageType } from '../src/domain/mail-attachments';
import { escapeMailHtml } from '../src/domain/mail-html';
import { s, rich, type Draft, type FilePart } from './mail-copy';
import { fileData } from './mail-file';

// The signature and sender name are per-browser preferences for one mailbox; the server does not keep them.
const maxBytes = 200 * 1024,
  maxWidth = 480;
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* The preference is optional. */
  }
};
export const storedName = (mailbox: string) => read('praxis.mail.name.' + mailbox) ?? '';
export const storeName = (mailbox: string, name: string) => write('praxis.mail.name.' + mailbox, name || null);
const key = (mailbox: string) => 'praxis.mail.signature.' + mailbox;
function stored(mailbox: string): FilePart | undefined {
  try {
    const part = JSON.parse(read(key(mailbox)) ?? 'null') as FilePart | null;
    return part && typeof part.data === 'string' && part.cid && part.imageType ? part : undefined;
  } catch {
    return undefined;
  }
}
async function prepare(file: File): Promise<FilePart> {
  if (!rasterImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) throw Error();
  let blob: Blob = file;
  const bitmap = await createImageBitmap(file);
  if (bitmap.width > maxWidth) {
    const canvas = document.createElement('canvas');
    canvas.width = maxWidth;
    canvas.height = Math.max(1, Math.round((bitmap.height * maxWidth) / bitmap.width));
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((result) => (result ? resolve(result) : reject(Error())), 'image/png'),
    );
  }
  bitmap.close();
  const imageType = rasterImageType(new Uint8Array(await blob.slice(0, 12).arrayBuffer()));
  if (!imageType || blob.size > maxBytes) throw Error();
  return {
    name: attachmentName(file.name),
    size: blob.size,
    cid: crypto.randomUUID() + '@praxis.invalid',
    imageType,
    data: await fileData(blob),
  };
}
export function withSignature(draft: Draft): Draft {
  const sign = draft.signature;
  if (!sign) return draft;
  const body = draft.html ?? escapeMailHtml(draft.text ?? '').replace(/\n/g, '<br>\n');
  return {
    ...draft,
    html: body + '<br><br><img src="cid:' + sign.cid + '" alt="">',
    files: [...(draft.files ?? []), sign],
  };
}
export function Signature({ mailbox, change }: { mailbox: string; change: (part: FilePart | undefined) => void }) {
  const [part, set] = useState(() => stored(mailbox)),
    [use, toggle] = useState(true),
    [status, error] = useState('');
  useLayoutEffect(() => {
    change(use ? part : undefined);
  }, [part, use]);
  return (
    <fieldset className="mail-form mail-signature">
      <legend>{s.signature}</legend>
      <small>{s.signatureHint}</small>
      <label className="mail-field">
        {s.signatureAdd}
        <input
          type="file"
          data-signature
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={async (e) => {
            const input = e.currentTarget,
              file = input.files?.[0];
            input.value = '';
            if (!file) return;
            error('');
            try {
              const next = await prepare(file);
              write(key(mailbox), JSON.stringify(next));
              set(next);
              toggle(true);
            } catch {
              error(s.signatureBad);
            }
          }}
        />
      </label>
      {part && (
        <>
          <img src={'data:' + part.imageType + ';base64,' + part.data} alt={part.name} />
          <label className="mail-check">
            <input type="checkbox" checked={use} onChange={(e) => toggle(e.target.checked)} />
            {' ' + s.signatureUse}
          </label>
          <button
            type="button"
            className="mail-button"
            onClick={() => {
              write(key(mailbox), null);
              set(undefined);
            }}
          >
            {rich.remove}
          </button>
        </>
      )}
      {status && (
        <p className="mail-error" role="status">
          {status}
        </p>
      )}
    </fieldset>
  );
}
