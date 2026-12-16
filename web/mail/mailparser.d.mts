export interface Attachment {
  filename?: string; content: Uint8Array<ArrayBuffer>; size: number;
  contentType: string; cid?: string; contentId?: string;
}
export function simpleParser(source: Uint8Array, options: {
  skipHtmlToText: true; skipTextToHtml: true; skipImageLinks: true;
}): Promise<{ text?: string; html: string | false; attachments: Attachment[] }>;
