// Narrow contracts for delivery, MIME compilation and the Worker socket hook.
export interface Endpoint {
  host: string; port: number; servername: string; secure: boolean; connectionTimeout: number;
}
type Connected = { connection: import('node:tls').Socket | import('node:stream').Duplex; secured: true };
type Callback = (...args: [Error] | [null, Connected]) => void;
export type SmtpOptions = Endpoint & {
  requireTLS: boolean; tls: {servername: string; rejectUnauthorized: true};
  auth: {user: string; pass: string}; greetingTimeout: number; socketTimeout: number;
  disableFileAccess: true; disableUrlAccess: true; logger: false;
};
type Envelope = {from: string; to: string[]};
export type Prepared = {envelope: Envelope; message: Uint8Array};
export interface Transport {
  sendMail(message: {envelope: Envelope; raw: Uint8Array}): Promise<{accepted?: unknown[]; rejected?: unknown[]}>;
  verify(): Promise<unknown>;
}
export interface Compiler {
  sendMail(message: {
    from: string | {name: string; address: string}; to: string; cc?: string; subject: string; text: string; html: string | undefined;
    inReplyTo: string | undefined; references: string | undefined;
    attachments: {filename: string; content: Uint8Array; contentType: string; cid?: string; contentDisposition?: string}[];
    disableFileAccess: true; disableUrlAccess: true;
  }): Promise<Prepared>;
}
declare const mailer: {
  createTransport(options: Endpoint & {
    requireTLS?: false;
    getSocket(endpoint: Endpoint, callback: Callback): void;
  }): Transport;
  createTransport(options: SmtpOptions): Transport;
  createTransport(options: {streamTransport: true; buffer: true; newline: 'windows'}): Compiler;
};
export default mailer;
