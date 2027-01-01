// Only the Node compatibility API consumed by the gateway.
declare module 'node:crypto' {
  export function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean;
}

declare module 'node:http' {
  export interface IncomingMessage {
    method: string;
    url: string;
    headers: Record<string, string | string[] | undefined>;
  }
  export interface ServerResponse {
    headersSent: boolean;
    writeHead(status: number, headers: Record<string, string>): this;
    end(): void;
  }
  export function createServer(
    options: { requestTimeout: number; headersTimeout: number },
    handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
  ): { listen(port: number, host: string): void };
}

declare module 'node:stream' {
  export class Duplex {
    push(chunk: Uint8Array | null): boolean;
    emit(event: 'timeout'): boolean;
    destroy(error?: Error): this;
    _read(): void;
    _write(chunk: Uint8Array, encoding: string, callback: (error?: Error | null) => void): void;
    _final(callback: () => void): void;
    _destroy(error: Error | null, callback: (error: Error | null) => void): void;
  }
  export class Readable {
    static toWeb(input: import('node:http').IncomingMessage): ReadableStream<Uint8Array>;
    static fromWeb(body: ReadableStream<Uint8Array>): Readable;
  }
}

declare module 'node:stream/promises' {
  export function pipeline(input: import('node:stream').Readable, output: import('node:http').ServerResponse): Promise<void>;
}

declare module 'node:url' {
  export function pathToFileURL(path: string): URL;
}

declare module 'cloudflare:sockets' {
  export function connect(address: { hostname: string; port: number }, options: {
    secureTransport: 'starttls'; allowHalfOpen: false;
  }): Socket;
  type Socket = {
    readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>;
    opened: Promise<unknown>; close(): Promise<void>; startTls(): Socket;
  };
}

declare module 'node:tls' {
  export interface Socket {
    readonly authorized: boolean;
    destroy(error?: Error): void;
    once(event: 'error', listener: (error: Error) => void): void;
    once(event: 'secureConnect', listener: () => void): void;
    removeListener(event: 'error', listener: (error: Error) => void): void;
    removeListener(event: 'secureConnect', listener: () => void): void;
  }
  export function connect(options: {
    host: string; port: number; servername: string; rejectUnauthorized: true;
  }): Socket;
}

declare module 'html-to-text' {
  export function convert(input: string, options: {
    wordwrap: false; limits: { maxInputLength: number; maxDepth?: number };
    selectors: { selector: string; format?: 'skip'; options?: { ignoreHref?: true; hideLinkHrefIfSameAsText?: true } }[];
  }): string;
}

declare module 'node:dns/promises' {
  export function lookup(host: string, options: { all: true }): Promise<{ address: string; family: number }[]>;
}
