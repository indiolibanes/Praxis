// Generated from web/mail/worker-transport.mts by scripts/mail-runtime.mjs.
import { connect as connectTls } from "node:tls";
import nodemailer from "nodemailer";
import { publicAddress } from "./workspace.mjs";
export async function workerMailHost(host) {
  await publicAddress(host);
  return host;
}
export function workerSmtpTransport(options) {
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
