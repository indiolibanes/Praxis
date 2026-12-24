import { maxMailFileBytes, maxMailFiles, maxMailFilesBytes } from '../src/domain/mail-attachments';
import { s, type Draft, type FilePart, type Message } from './mail-copy';
import { fileData } from './mail-file';

const addresses = (entries: Message['from']) =>
  entries.map((item) => (item.name ? item.name + ' <' + item.address + '>' : item.address)).join(', ');

// Attachments are fetched again from the same authorized message; what does not fit is named.
export async function forwardDraft(message: Message, url: (suffix: string) => string) {
  const files: FilePart[] = [],
    skipped: string[] = [];
  let total = 0;
  for (const attachment of message.attachments) {
    const name = attachment.name || s.noAttachments;
    try {
      const response = await fetch(url('/attachments/' + attachment.index), { referrerPolicy: 'same-origin' });
      if (!response.ok) throw Error();
      const blob = await response.blob();
      if (!blob.size || blob.size > maxMailFileBytes || total + blob.size > maxMailFilesBytes || files.length >= maxMailFiles)
        throw Error();
      total += blob.size;
      files.push({ name, size: blob.size, cid: undefined, imageType: null, data: await fileData(blob) });
    } catch {
      skipped.push(name);
    }
  }
  const header = [
    '',
    '',
    '---------- ' + s.forwarded + ' ----------',
    s.from + ': ' + addresses(message.from),
    s.date + ': ' + message.date,
    s.subject + ': ' + message.subject,
    s.to + ': ' + addresses(message.to),
    '',
    '',
  ].join('\n');
  const subject = /^(?:fwd?|enc):/i.test(message.subject) ? message.subject : 'Fwd: ' + message.subject;
  const draft: Draft = { to: '', subject, text: (header + message.text).slice(0, 24000), files };
  return { draft, skipped };
}
