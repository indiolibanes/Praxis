import { useLayoutEffect, useRef, useState } from 'react';
import {
  attachmentName,
  maxMailFileBytes,
  maxMailFiles,
  maxMailFilesBytes,
  rasterImageType,
} from '../src/domain/mail-attachments';
import { escapeMailHtml, mailNodes, mailPlainText, maxMailHtml, serializeMail } from '../src/domain/mail-html';
import { s, rich, lang, api, code, explain, type Draft, type Account, type FilePart } from './mail-copy';
import { renderMailContent } from './mail-content';
import { fileData } from './mail-file';
import { Signature, storedName, storeName, withSignature } from './MailSignature';
import { markdownToHtml } from './mail-markdown';
type Props = { sender: Account; draft: Draft };
const label = (file: FilePart) =>
  file.name + ' · ' + new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(file.size / 1024) + ' KiB';
type Mode = 'plain' | 'markdown' | 'html';
export function Composer({
  sender,
  draft,
  review,
  accounts,
  from,
}: Props & { review: (d: Draft) => void; accounts: Account[]; from: (account: Account) => void }) {
  const body = useRef<HTMLTextAreaElement>(null),
    to = useRef<HTMLInputElement>(null),
    cc = useRef<HTMLInputElement>(null),
    bcc = useRef<HTMLInputElement>(null),
    fromName = useRef<HTMLInputElement>(null),
    signature = useRef<FilePart | undefined>(undefined),
    subject = useRef<HTMLInputElement>(null);
  const [format, mode] = useState<Mode>(
      draft.markdown !== undefined ? 'markdown' : draft.html !== undefined ? 'html' : 'plain',
    ),
    htmlMode = format === 'html',
    [files, change] = useState(draft.files ?? []),
    [status, error] = useState(''),
    [busy, lock] = useState(false);
  // Focus only after the HTML toolbar has taken its place above the editor.
  const pendingImage = useRef('');
  useLayoutEffect(() => {
    if (htmlMode && pendingImage.current) {
      insert(pendingImage.current);
      pendingImage.current = '';
    }
  }, [files, htmlMode]);
  function update(next: Mode) {
    const field = body.current!;
    if (next === 'html' && format !== 'html')
      field.value =
        format === 'markdown' ? markdownToHtml(field.value) : escapeMailHtml(field.value).replace(/\n/g, '<br>\n');
    else if (next !== 'html' && format === 'html') field.value = mailPlainText(mailNodes(field.value)).slice(0, 24000);
    mode(next);
  }
  function insert(before: string, after = '') {
    const field = body.current!,
      start = field.selectionStart,
      end = field.selectionEnd;
    field.setRangeText(
      before + (after ? field.value.slice(start, end) || rich.placeholder : '') + after,
      start,
      end,
      'end',
    );
    field.focus();
  }
  async function upload(input: HTMLInputElement, inline: boolean) {
    const selected = Array.from(input.files ?? []);
    input.value = '';
    if (!selected.length || busy) return;
    lock(true);
    error('');
    try {
      if (
        [...files, ...selected].reduce((n, f) => n + f.size, 0) > maxMailFilesBytes ||
        files.length + selected.length > maxMailFiles ||
        selected.some((f) => !f.size || f.size > maxMailFileBytes)
      )
        throw Error();
      const next: FilePart[] = [];
      for (const file of selected) {
        const imageType = inline ? rasterImageType(new Uint8Array(await file.slice(0, 12).arrayBuffer())) : null;
        if (inline && !imageType) throw Error();
        const cid = inline ? crypto.randomUUID() + '@praxis.invalid' : undefined;
        next.push({
          name: attachmentName(file.name),
          size: file.size,
          cid,
          imageType,
          data: await fileData(file),
        });
      }
      if (!input.isConnected) return;
      if (inline) {
        update('html');
        const file = next[0]!;
        pendingImage.current = '<img src="cid:' + file.cid + '" alt="' + escapeMailHtml(file.name) + '">';
      }
      change((prev) => [...prev, ...next]);
    } catch {
      error(rich.invalidFile);
    } finally {
      lock(false);
    }
  }
  return (
    <>
      {accounts.length > 1 ? (
        <label className="mail-field">
          {s.from}
          <select
            aria-label={s.from}
            value={sender.id}
            onChange={(e) => from(accounts.find((a) => a.id === e.target.value)!)}
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.email}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p>{s.from + ' · ' + sender.email}</p>
      )}
      <form
        className="mail-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (busy) return;
          const value = body.current!.value;
          if (htmlMode && value.length > maxMailHtml) return error(s.invalid);
          const rendered = format !== 'plain';
          const nodes = rendered
            ? mailNodes(format === 'markdown' ? markdownToHtml(value) : value, {
                outgoingCids: new Set(files.map((f) => f.cid).filter(Boolean)),
              })
            : [];
          const html = rendered ? serializeMail(nodes) : undefined,
            text = rendered ? mailPlainText(nodes).slice(0, 24000) : value;
          if ((!text.trim() && !files.length && !signature.current) || (html?.length ?? 0) > maxMailHtml || text.length > 24000)
            return error(s.invalid);
          const sign = signature.current;
          if (
            sign &&
            (files.length >= maxMailFiles || files.reduce((n, f) => n + f.size, sign.size) > maxMailFilesBytes)
          )
            return error(rich.invalidFile);
          const name = fromName.current!.value.trim();
          storeName(sender.id, name);
          review({
            to: to.current!.value,
            ...(cc.current!.value ? { cc: cc.current!.value } : {}),
            ...(bcc.current!.value ? { bcc: bcc.current!.value } : {}),
            ...(name ? { fromName: name } : {}),
            signature: sign,
            subject: subject.current!.value,
            text,
            html,
            markdown: format === 'markdown' ? value : undefined,
            files,
            inReplyTo: draft.inReplyTo,
          });
        }}
      >
        <label className="mail-field">
          {s.recipient}
          <input ref={to} type="email" multiple required maxLength={6000} defaultValue={draft.to} />
        </label>
        <details className="mail-login" open={!!(draft.cc || draft.bcc)}>
          <summary>{s.copies}</summary>
          <p>{s.recipientsHint}</p>
          <label className="mail-field">
            {s.cc}
            <input ref={cc} type="email" multiple maxLength={6000} defaultValue={draft.cc} />
          </label>
          <label className="mail-field">
            {s.bcc}
            <input ref={bcc} type="email" multiple maxLength={6000} defaultValue={draft.bcc} />
          </label>
        </details>
        <label className="mail-field">
          {s.subject}
          <input ref={subject} maxLength={200} defaultValue={draft.subject.slice(0, 200)} />
        </label>
        <label className="mail-field">
          {rich.format}
          <select
            aria-label={rich.format}
            value={format}
            onChange={(e) => update(e.target.value as Mode)}
          >
            <option value="plain">{rich.plain}</option>
            <option value="markdown">{rich.markdown}</option>
            <option value="html">{rich.html}</option>
          </select>
        </label>
        <div className="mail-actions mail-format-tools" hidden={!htmlMode}>
          {Object.entries({ strong: rich.bold, em: rich.italic, u: rich.underline }).map(([tag, text]) => (
            <button
              type="button"
              key={tag}
              className="mail-button"
              onClick={() => insert('<' + tag + '>', '</' + tag + '>')}
            >
              {text}
            </button>
          ))}
          <small>{rich.htmlHint}</small>
        </div>
        {format === 'markdown' && <small>{rich.markdownHint}</small>}
        <label className="mail-field">
          {s.body}
          <textarea
            ref={body}
            rows={9}
            defaultValue={draft.markdown ?? draft.html ?? draft.text ?? ''}
            maxLength={htmlMode ? maxMailHtml : 24000}
          />
        </label>
        <div className="mail-upload">
          <label className="mail-field">
            {rich.addFiles}
            <input type="file" multiple disabled={busy} onChange={(e) => upload(e.currentTarget, false)} />
          </label>
          <label className="mail-field">
            {rich.addImage}
            <input
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp"
              disabled={busy}
              onChange={(e) => upload(e.currentTarget, true)}
            />
          </label>
          <small>{rich.fileLimits}</small>
          <ul className="mail-file-list">
            {files.map((f, i) => (
              <li key={i}>
                <span>{label(f)}</span>
                <button
                  type="button"
                  className="mail-button"
                  aria-label={rich.remove + ' ' + f.name}
                  onClick={() => change(files.filter((_, j) => i !== j))}
                >
                  {rich.remove}
                </button>
              </li>
            ))}
          </ul>
        </div>
        <details className="mail-login">
          <summary>{s.senderName + ' · ' + s.signature}</summary>
          <label className="mail-field">
            {s.senderName}
            <input key={sender.id} ref={fromName} maxLength={80} defaultValue={draft.fromName ?? storedName(sender.id)} />
          </label>
          <Signature key={sender.id} mailbox={sender.id} change={(part) => (signature.current = part)} />
        </details>
        <p className="mail-error" role="status">
          {status}
        </p>
        <button type="submit" className="mail-button mail-primary" disabled={busy}>
          {s.review}
        </button>
      </form>
    </>
  );
}
export function Review({
  sender,
  draft,
  edit,
  close,
  notice,
  sent,
}: Props & {
  edit: () => void;
  close: () => void;
  notice: (message: string, error?: boolean) => void;
  sent: (to: string, copy: boolean, rejected: string[]) => void;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const claimed = useRef(false),
    preview = useRef<HTMLDivElement>(null);
  const [status, report] = useState(''),
    [locked, lock] = useState(false);
  const final = withSignature(draft);
  const { files = [], markdown: _source, signature: _signature, ...payload } = final;
  useLayoutEffect(() => {
    if (final.html)
      renderMailContent(preview.current!, final.html, {
        inline: (id) => {
          const file = files.find((f) => f.cid === id);
          return file ? 'data:' + file.imageType + ';base64,' + file.data : null;
        },
      });
  }, [draft]);
  async function confirm(button: HTMLButtonElement) {
    if (claimed.current || !button.isConnected) return;
    claimed.current = true;
    lock(true);
    report(s.loading);
    const attachments = files.map(({ name, data, cid }) => ({ name, data, cid }));
    try {
      const result = await api<{sentCopy: boolean; rejected?: string[]}>('accounts/' + sender.id + '/send', 'POST', {
        ...payload,
        ...(files.length ? { attachments } : {}),
        requestId,
        confirmed: true,
      });
      if (button.isConnected) close();
      notice(result.sentCopy ? s.sentStatus : s.noCopy);
      sent([draft.to, draft.cc, draft.bcc].filter(Boolean).join(', '), result.sentCopy, result.rejected ?? []);
    } catch (e) {
      if (['mail_invalid', 'mail_send_rejected', 'mail_rich_unavailable', 'rate_limited'].includes(code(e))) {
        const message = explain(e);
        if (button.isConnected && button.closest('dialog')?.open) {
          lock(false);
          report(message);
        } else {
          notice(message, true);
        }
      } else {
        report(s.sendUncertain);
        notice(s.sendUncertain, true);
      }
    }
  }
  return (
    <>
      <p>{s.from + ' · ' + (draft.fromName ? draft.fromName + ' <' + sender.email + '>' : sender.email)}</p>
      <p>{s.to + ' · ' + draft.to}</p>
      {draft.cc && <p>{s.cc + ' · ' + draft.cc}</p>}
      {draft.bcc && <p>{s.bcc + ' · ' + draft.bcc}</p>}
      <strong>{draft.subject || s.noSubject}</strong>
      <div ref={preview} className={'mail-body-text mail-review-text' + (final.html ? ' mail-rich-content' : '')}>
        {final.html ? null : final.text}
      </div>
      {!!files.length && (
        <>
          <h4>{s.attachments}</h4>
          <ul className="mail-file-list">
            {files.map((f, i) => (
              <li key={i}>{label(f)}</li>
            ))}
          </ul>
        </>
      )}
      <div className="mail-actions">
        <button type="button" className="mail-button" disabled={locked} onClick={edit}>
          {s.edit}
        </button>
        <button
          type="button"
          className="mail-button mail-primary"
          disabled={claimed.current}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          onClick={(e) => confirm(e.currentTarget)}
        >
          {s.send}
        </button>
      </div>
      <p className="mail-error" role="status">
        {status}
      </p>
    </>
  );
}
