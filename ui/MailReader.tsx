import { MailLink } from './MailLink';
import { useLayoutEffect, useState, useRef } from 'react';
import { renderMailContent } from './mail-content';
import { forwardDraft } from './mail-forward';
import { s, rich, lang, type Message, type Draft } from './mail-copy';
const dates = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
export function date(value: string) {
  const d = new Date(value);
  return value && Number.isFinite(d.getTime()) ? dates.format(d) : '';
}
// Web addresses in plain text become links that open in a new tab, built without parsing markup.
function showPlainText(parent: HTMLElement, text: string) {
  const nodes: (Node | string)[] = [];
  let last = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    const url = match[0].replace(/[.,;:!?)\]]+$/, '');
    if (!URL.canParse(url)) continue;
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.textContent = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.referrerPolicy = 'no-referrer';
    nodes.push(text.slice(last, match.index), anchor);
    last = match.index + url.length;
  }
  nodes.push(text.slice(last));
  parent.replaceChildren(...nodes.filter(Boolean));
}
const addr = (entries: Message['from']) =>
  entries.map((item) => (item.name ? item.name + ' <' + item.address + '>' : item.address)).join(', ');
export function MailReader({
  access, mailbox, message: m,
  url,
  compose,
  toggle,
}: {
  access: import('./mail-links').Access;
  mailbox: string | undefined;
  message: Message;
  url: (suffix: string) => string;
  compose: (d: Draft) => void;
  toggle: (button: HTMLButtonElement) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [formatted, format] = useState(true),
    [external, allow] = useState(false),
    [blocked, block] = useState(false);
  const reply = (m.replyTo?.[0] || m.from[0])?.address;
  const [left, leave] = useState<string[]>([]);
  const html = m.html && !m.oversized;
  useLayoutEffect(() => {
    const el = body.current!;
    if (html && formatted) {
      const ids = new Map<string, string | null>();
      for (const f of m.attachments)
        if (f.cid && f.imageType) ids.set(f.cid, ids.has(f.cid) ? null : url('/images/' + f.index));
      const display = renderMailContent(el, m.html, { inline: (id) => ids.get(id), external });
      block(display.blocked);
      if (display.rendered) return;
    }
    if (m.oversized) el.textContent = s.oversized;
    else showPlainText(el, m.text);
  }, [m, formatted, external]);
  return (
    <>
      <h3 className="mail-message-title" tabIndex={-1}>
        {m.subject || s.noSubject}
      </h3>
      <div className="mail-meta">
        <p>{s.from + ' · ' + (addr(m.from) || s.unknown)}</p>
        <p>{s.to + ' · ' + addr(m.to)}</p>
        <p>{date(m.date)}</p>
      </div>
      <div className="mail-actions mail-message-actions">
        {reply && (
          <button
            className="mail-button"
            type="button"
            onClick={() =>
              compose({
                to: reply,
                subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject,
                inReplyTo: m.messageId,
              })
            }
          >
            {s.reply}
          </button>
        )}
        {!m.oversized && (
          <button
            className="mail-button mail-forward"
            type="button"
            onClick={async (e) => {
              const button = e.currentTarget;
              button.disabled = true;
              const { draft, skipped } = await forwardDraft(m, url);
              button.disabled = false;
              if (!button.isConnected) return;
              leave(skipped);
              compose(draft);
            }}
          >
            {s.forward}
          </button>
        )}
        <button className="mail-button" type="button" onClick={(e) => toggle(e.currentTarget)}>
          {m.unread ? s.read : s.unread}
        </button>
      </div>
      {!!left.length && <p className="mail-error">{s.skipped + ' ' + left.join(', ')}</p>}
      {access && mailbox && <MailLink key={mailbox+m.messageId} reader={access==='reader'} mailbox={mailbox}
        message={m} reply={reply} compose={compose} />}
      {html && (
        <div className="mail-image-controls">
          <button className="mail-button" type="button" onClick={() => format(!formatted)}>
            {formatted ? rich.showText : rich.showHtml}
          </button>
          <div className="mail-external-images" hidden={!formatted || !blocked}>
            <p>{rich.externalHint}</p>
            <button type="button" className="mail-button" onClick={() => allow(true)}>
              {rich.showImages}
            </button>
          </div>
        </div>
      )}
      <div ref={body} className={'mail-body-text' + (html && formatted ? ' mail-rich-content' : '')} />
      {m.truncated && <p className="mail-placeholder">{s.partial}</p>}
      {!!m.attachments.length && (
        <>
          <h4>{s.attachments}</h4>
          <div className="mail-actions">
            {m.attachments.map((f) => (
              <a
                key={f.index}
                className="mail-button mail-attachment"
                href={url('/attachments/' + f.index)}
                download=""
              >
                {'↓ ' + (f.name || s.noAttachments)}
              </a>
            ))}
          </div>
        </>
      )}
    </>
  );
}
