import { Duplex } from 'node:stream';
import { connect as connectTls } from 'node:tls';
import nodemailer from 'nodemailer';
import type { Endpoint } from 'nodemailer';
import { publicAddress } from './workspace.mjs';

// Workers' public TCP proxy needs the hostname for these TLS destinations.
export async function workerMailHost(host: string) {
  await publicAddress(host);
  return host;
}

type Dial = (address: { hostname: string; port: number }) => Promise<PlainSocket>;
type PlainSocket = SecureSocket & { startTls(): SecureSocket };
type SecureSocket = {
  readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>;
  opened: Promise<unknown>; close(): Promise<void>;
};

// Loaded on demand: the module only exists inside the Workers runtime.
const cloudflareDial: Dial = async address => {
  const { connect } = await import('cloudflare:sockets');
  return connect(address, { secureTransport:'starttls', allowHalfOpen:false });
};

function failure(message: string, code: string) {
  return Object.assign(new Error(message), { code, command:'CONN' });
}

// Reads one SMTP reply. Bytes following it are refused, so nothing sent in the clear
// can be taken for part of the encrypted session.
async function reply(reader: ReadableStreamDefaultReader<Uint8Array>, expected: string) {
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) throw failure('SMTP server closed the connection', 'ECONNECTION');
    text += new TextDecoder().decode(value);
    if (text.length > 8192) throw failure('SMTP reply is too long', 'EPROTOCOL');
    const last = /(?:^|\n)(\d{3}) [^\n]*\n/.exec(text);
    if (!last) continue;
    if (last[1] !== expected || last.index + last[0].length !== text.length) {
      throw failure('SMTP server did not accept STARTTLS', 'ETLS');
    }
    return;
  }
}

// Presents the encrypted web streams as the socket Nodemailer expects.
class SecuredSocket extends Duplex {
  #reader; #writer; #socket; #idle: ReturnType<typeof setTimeout> | undefined; #wait = 0; #reading = false;
  constructor(socket: SecureSocket) {
    super();
    this.#socket = socket;
    this.#reader = socket.readable.getReader();
    this.#writer = socket.writable.getWriter();
    // The server does not greet again after STARTTLS, but Nodemailer waits for a greeting.
    this.push(new TextEncoder().encode('220 STARTTLS ready\r\n'));
  }
  setTimeout(milliseconds: number) { this.#wait = milliseconds; this.#touch(); return this; }
  #touch() {
    clearTimeout(this.#idle);
    if (this.#wait) this.#idle = setTimeout(() => this.emit('timeout'), this.#wait);
  }
  override _read() {
    if (this.#reading) return;
    this.#reading = true;
    this.#reader.read().then(({ value, done }) => {
      this.#reading = false;
      this.#touch();
      this.push(done ? null : value);
    }, (error: Error) => this.destroy(error));
  }
  override _write(chunk: Uint8Array, _encoding: string, callback: (error?: Error | null) => void) {
    this.#touch();
    this.#writer.write(chunk).then(() => callback(), callback);
  }
  override _final(callback: () => void) { this.#writer.close().then(() => callback(), () => callback()); }
  override _destroy(error: Error | null, callback: (error: Error | null) => void) {
    clearTimeout(this.#idle);
    this.#socket.close().then(() => callback(error), () => callback(error));
  }
}

async function upgrade(dial: Dial, host: string, port: number, milliseconds: number) {
  let socket: PlainSocket | SecureSocket | undefined;
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const handshake = async () => {
    const plain = await dial({ hostname:host, port });
    socket = plain;
    if (expired) { await plain.close(); throw failure('SMTP connection timed out', 'ETIMEDOUT'); }
    const reader = plain.readable.getReader();
    const writer = plain.writable.getWriter();
    const say = (line: string) => writer.write(new TextEncoder().encode(line + '\r\n'));
    await reply(reader, '220');
    await say('EHLO [127.0.0.1]');
    await reply(reader, '250');
    await say('STARTTLS');
    await reply(reader, '220');
    reader.releaseLock();
    writer.releaseLock();
    // The runtime verifies the certificate against the hostname given to connect().
    const secure = plain.startTls();
    socket = secure;
    await secure.opened;
    return new SecuredSocket(secure);
  };
  try {
    return await Promise.race([handshake(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { expired = true; reject(failure('SMTP connection timed out', 'ETIMEDOUT')); }, milliseconds);
    })]);
  } catch (error) {
    socket?.close().catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export function workerSmtpTransport(options: Endpoint, dial: Dial = cloudflareDial) {
  if (options.secure === false) {
    return nodemailer.createTransport({
      ...options,
      // The socket arrives already upgraded, so Nodemailer must not negotiate TLS again.
      secure:true, requireTLS:false,
      getSocket({ host, port, connectionTimeout }, callback) {
        upgrade(dial, host, port!, connectionTimeout!).then(
          connection => callback(null, { connection, secured:true }),
          (error: Error) => callback(error),
        );
      },
    });
  }
  return nodemailer.createTransport({
    ...options,
    getSocket({ host, port, servername, connectionTimeout }, callback) {
      // Nodemailer's default socket resolves the host to an IP before dialing.
      // Pass it a socket only after the Worker has verified the TLS peer.
      const socket = connectTls({ host, port, servername, rejectUnauthorized: true });
      const timer = setTimeout(() => {
        socket.destroy(Object.assign(new Error('SMTP TLS connection timed out'), { code: 'ETIMEDOUT' }));
      }, connectionTimeout);

      function finish(error: Error | null) {
        clearTimeout(timer);
        socket.removeListener('error', finish);
        socket.removeListener('secureConnect', ready);
        if (error) {
          socket.destroy();
          callback(error);
        } else {
          callback(null, { connection: socket, secured: true });
        }
      }

      function ready() {
        finish(socket.authorized ? null : new Error('SMTP TLS peer was not verified'));
      }

      socket.once('error', finish);
      socket.once('secureConnect', ready);
    },
  });
}
