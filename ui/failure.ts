import { messages } from './http';
export function failure(error: unknown) {
  const code = (error as { code?: string } | null)?.code;
  return code && Object.hasOwn(messages, code) ? messages[code as keyof typeof messages] : messages.network;
}
