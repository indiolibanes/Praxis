// Share stays in JavaScript. These declarations describe the two route
// handlers called by the standalone Pages entry point.
declare module '*share/functions/api/praxis/v1/[[path]].js' {
  export const onRequest: (context: import('../../../src/access-types').AccessContext & {
    params: { path: string[] };
  }, options?: { standalone: boolean }) => Promise<Response>;
}
declare module '*share/functions/api/praxis-opportunities/v1/[[path]].js' {
  export const onRequest: (context: import('../../../src/access-types').AccessContext & {
    params: { path: string[] };
  }) => Promise<Response>;
}

// The Access plugin's published declaration expects this ambient Pages type.
type PagesFunction = (context: import('../../../src/access-types').AccessContext) => Promise<Response>;
