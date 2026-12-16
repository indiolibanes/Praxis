// Only the SMTP socket hook used by the Worker. No Node globals in the domain project.
export interface Endpoint {
  host: string; port: number; servername: string; secure: boolean; connectionTimeout: number;
}
type Connected = { connection: import('node:tls').Socket; secured: true };
type Callback = (...args: [Error] | [null, Connected]) => void;
declare const mailer: {
  createTransport(options: Endpoint & {
    getSocket(endpoint: Endpoint, callback: Callback): void;
  }): { sendMail(message: object): Promise<unknown>; verify(): Promise<unknown> };
};
export default mailer;
