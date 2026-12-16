import { connect as connectTls } from 'node:tls';
import nodemailer from 'nodemailer';
import type { Endpoint } from 'nodemailer';
import { publicAddress } from './workspace.mjs';

// Workers' public TCP proxy needs the hostname for these TLS destinations.
export async function workerMailHost(host: string) {
  await publicAddress(host);
  return host;
}

export function workerSmtpTransport(options: Endpoint) {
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
