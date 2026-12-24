import { MailLink } from './MailLink';
import { useLayoutEffect, useState, useRef } from 'react';
import { renderMailContent } from './mail-content';
import { forwardDraft } from './mail-forward';
import { s, rich, lang, type Message, type Draft } from './mail-copy';
import { a } from './mail-actions-copy';
import { Icon } from './MailIcon';
const times = new Intl.DateTimeFormat(lang, { timeStyle: 'short' });
const moments = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' });
const full = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
const parsed = (value: string) => {
  const d = new Date(value);
  return value && Number.isFinite(d.getTime()) ? d : null;
};
// Lists show the arrival time: alone for today, with the day otherwise.
export function arrival(value: string) {
  const d = parsed(value);
  if (!d) return '';
  return (d.toDateString() === new Date().toDateString() ? times : moments).format(d);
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
  own,
  filing,
  junk,
}: {
  junk: boolean;
  own: string;
  filing: import('react').ReactNode;
  access: import('./mail-links').Access;
  mailbox: string | undefined;
  message: Message;
  url: (suffix: string) => string;
  compose: (d: Draft) => void;
  toggle: (button: HTMLButtonElement) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [formatted, format] = useState(true),
    [external, allow] = useState(!junk),
    [original, keep] = useState(false),
    [blocked, block] = useState(false);
  const reply = (m.replyTo?.[0] || m.from[0])?.address;
  // Everyone on the conversation except this mailbox, each once.
  const everyone = [...new Set([reply, ...[...m.to, ...(m.cc ?? [])].map((entry) => entry.address)]
    .filter((address): address is string => !!address && address.toLowerCase() !== own.toLowerCase()))];
  const answer = (to: string, cc?: string) =>
    compose({ to, ...(cc ? { cc } : {}), subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject, inReplyTo: m.messageId });
  const [left, leave] = useState<string[]>([]);
  const html = m.html && !m.oversized;
  useLayoutEffect(() => {
    const el = body.current!;
    if (html && formatted) {
      const ids = new Map<string, string | null>();
      for (const f of m.attachments)
        if (f.cid && f.imageType) ids.set(f.cid, ids.has(f.cid) ? null : url('/images/' + f.index));
      const display = renderMailContent(el, m.html, { inline: (id) => ids.get(id), external, original });
      block(display.blocked);
      if (display.rendered) return;
    }
    if (m.oversized) el.textContent = s.oversized;
    else showPlainText(el, m.text);
  }, [m, formatted, external, original]);
  return (
    <>
      <h3 className="mail-message-title" tabIndex={-1}>
        {m.subject || s.noSubject}
      </h3>
      <div className="mail-meta">
        <p>{s.from + ' · ' + (addr(m.from) || s.unknown)}</p>
        <p>{s.to + ' · ' + addr(m.to)}</p>
        <p>{parsed(m.date) ? full.format(parsed(m.date)!) : ''}</p>
      </div>
      <div className="mail-actions mail-message-actions">
        {reply && (
          <button
            className="mail-button mail-reply"
            type="button"
            onClick={() => answer(reply)}
          >
            <Icon name="reply" />
            {s.reply}
          </button>
        )}
        {everyone.length > 1 && (
          <button className="mail-button mail-reply-all" type="button" onClick={() => answer(everyone[0]!, everyone.slice(1).join(', '))}>
            <Icon name="replyAll" />
            {a.replyAll}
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
            <Icon name="forward" />
            {s.forward}
          </button>
        )}
        <button className={'mail-button mail-toggle'} type="button" onClick={(e) => toggle(e.currentTarget)}>
          <Icon name={m.unread ? 'read' : 'unread'} />
          {m.unread ? s.read : s.unread}
        </button>
      </div>
      {filing}
      {!!left.length && <p className="mail-error">{s.skipped + ' ' + left.join(', ')}</p>}
      {access && mailbox && <MailLink key={mailbox+m.messageId} reader={access==='reader'} mailbox={mailbox}
        message={m} reply={reply} compose={compose} />}
      {html && (
        <div className="mail-image-controls">
          <button className="mail-button" type="button" onClick={() => format(!formatted)}>
            {formatted ? rich.showText : rich.showHtml}
          </button>
          {formatted && (
            <button className="mail-button" type="button" aria-pressed={original} onClick={() => keep(!original)}>
              {original ? rich.themeColors : rich.originalColors}
            </button>
          )}
          <div className="mail-external-images" hidden={!formatted || !blocked}>
            <p>{rich.externalHint}</p>
            <button type="button" className="mail-button" onClick={() => allow(true)}>
              {rich.showImages}
            </button>
          </div>
        </div>
      )}
      <div ref={body} className={'mail-body-text' + (html && formatted ? ' mail-rich-content' + (original ? ' mail-original' : '') : '')} />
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
