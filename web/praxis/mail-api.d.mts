type Gateway = { url: string; service?: { fetch(request: Request): Promise<Response> } };
export function mailGateway(env: object, flag?: string): Gateway | null;
export function requestMailGateway(gateway: Gateway, options: RequestInit, fetcher: typeof fetch): Promise<Response>;
