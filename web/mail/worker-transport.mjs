// Generated from web/mail/worker-transport.mts by scripts/mail-runtime.mjs.
import { Duplex } from "node:stream";
import { connect as connectTls } from "node:tls";
import nodemailer from "nodemailer";
import { publicAddress } from "./workspace.mjs";
export async function workerMailHost(host) {
  await publicAddress(host);
  return host;
}
const cloudflareDial = async (address) => {
  const { connect } = await import("cloudflare:sockets");
  return connect(address, { secureTransport: "starttls", allowHalfOpen: false });
};
function failure(message, code) {
  return Object.assign(new Error(message), { code, command: "CONN" });
}
async function reply(reader, expected) {
  let text = "";
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) throw failure("SMTP server closed the connection", "ECONNECTION");
    text += new TextDecoder().decode(value);
    if (text.length > 8192) throw failure("SMTP reply is too long", "EPROTOCOL");
    const last = /(?:^|\n)(\d{3}) [^\n]*\n/.exec(text);
    if (!last) continue;
    if (last[1] !== expected || last.index + last[0].length !== text.length) {
      throw failure("SMTP server did not accept STARTTLS", "ETLS");
    }
    return;
  }
}
class SecuredSocket extends Duplex {
  #reader;
  #writer;
  #socket;
  #idle;
  #wait = 0;
  #reading = false;
  constructor(socket) {
    super();
    this.#socket = socket;
    this.#reader = socket.readable.getReader();
    this.#writer = socket.writable.getWriter();
    this.push(new TextEncoder().encode("220 STARTTLS ready\r\n"));
  }
  setTimeout(milliseconds) {
    this.#wait = milliseconds;
    this.#touch();
    return this;
  }
  #touch() {
    clearTimeout(this.#idle);
    if (this.#wait) this.#idle = setTimeout(() => this.emit("timeout"), this.#wait);
  }
  _read() {
    if (this.#reading) return;
    this.#reading = true;
    this.#reader.read().then(({ value, done }) => {
      this.#reading = false;
      this.#touch();
      this.push(done ? null : value);
    }, (error) => this.destroy(error));
  }
  _write(chunk, _encoding, callback) {
    this.#touch();
    this.#writer.write(chunk).then(() => callback(), callback);
  }
  _final(callback) {
    this.#writer.close().then(() => callback(), () => callback());
  }
  _destroy(error, callback) {
    clearTimeout(this.#idle);
    this.#socket.close().then(() => callback(error), () => callback(error));
  }
}
async function upgrade(dial, host, port, milliseconds) {
  let socket;
  let expired = false;
  let timer;
  const handshake = async () => {
    const plain = await dial({ hostname: host, port });
    socket = plain;
    if (expired) {
      await plain.close();
      throw failure("SMTP connection timed out", "ETIMEDOUT");
    }
    const reader = plain.readable.getReader();
    const writer = plain.writable.getWriter();
    const say = (line) => writer.write(new TextEncoder().encode(line + "\r\n"));
    await reply(reader, "220");
    await say("EHLO [127.0.0.1]");
    await reply(reader, "250");
    await say("STARTTLS");
    await reply(reader, "220");
    reader.releaseLock();
    writer.releaseLock();
    const secure = plain.startTls();
    socket = secure;
    await secure.opened;
    return new SecuredSocket(secure);
  };
  try {
    return await Promise.race([handshake(), new Promise((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(failure("SMTP connection timed out", "ETIMEDOUT"));
      }, milliseconds);
    })]);
  } catch (error) {
    socket?.close().catch(() => {
    });
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
export function workerSmtpTransport(options, dial = cloudflareDial) {
  if (options.secure === false) {
    return nodemailer.createTransport({
      ...options,
      // The socket arrives already upgraded, so Nodemailer must not negotiate TLS again.
      secure: true,
      requireTLS: false,
      getSocket({ host, port, connectionTimeout }, callback) {
        upgrade(dial, host, port, connectionTimeout).then(
          (connection) => callback(null, { connection, secured: true }),
          (error) => callback(error)
        );
      }
    });
  }
  return nodemailer.createTransport({
    ...options,
    getSocket({ host, port, servername, connectionTimeout }, callback) {
      const socket = connectTls({ host, port, servername, rejectUnauthorized: true });
      const timer = setTimeout(() => {
        socket.destroy(Object.assign(new Error("SMTP TLS connection timed out"), { code: "ETIMEDOUT" }));
      }, connectionTimeout);
      function finish(error) {
        clearTimeout(timer);
        socket.removeListener("error", finish);
        socket.removeListener("secureConnect", ready);
        if (error) {
          socket.destroy();
          callback(error);
        } else {
          callback(null, { connection: socket, secured: true });
        }
      }
      function ready() {
        finish(socket.authorized ? null : new Error("SMTP TLS peer was not verified"));
      }
      socket.once("error", finish);
      socket.once("secureConnect", ready);
    }
  });
}
