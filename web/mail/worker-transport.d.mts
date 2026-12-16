export function workerMailHost(host: string): Promise<string>;
export function workerSmtpTransport(options: {
  host: string; port: number; servername: string; secure: boolean; connectionTimeout: number;
}): { sendMail(message: object): Promise<unknown>; verify(): Promise<unknown> };
