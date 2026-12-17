// The provider and the replay object consume these parts of the Worker API.
interface ExecutionContext<Props = unknown> {
  readonly props: Props;
  waitUntil(task: Promise<unknown>): void;
  passThroughOnException(): void;
}

declare module 'cloudflare:workers' {
  export class DurableObject {
    protected readonly ctx: {
      storage: {
        setAlarm(time: number): Promise<void>;
        deleteAll(): Promise<void>;
        sql: { exec(statement: string): { toArray(): unknown[] } };
      };
    };
  }
}
