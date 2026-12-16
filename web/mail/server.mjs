// Generated from web/mail/server.mts by scripts/mail-runtime.mjs.
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { readMailConfig } from "./config.mjs";
import { createMailGateway } from "./gateway.mjs";
import { approvedPairs, createWorkspaceMail } from "./workspace.mjs";
export function createMailServer(config, adapters, workspace) {
  const route = createMailGateway(config, adapters, workspace);
  return createServer({ requestTimeout: 2e4, headersTimeout: 5e3 }, async (incoming, outgoing) => {
    try {
      const request = new Request(new URL(incoming.url, "http://localhost"), {
        method: incoming.method,
        headers: incoming.headers,
        ...incoming.method === "POST" ? { body: Readable.toWeb(incoming), duplex: "half" } : {}
      });
      const response = await route(request);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body), outgoing);
      else outgoing.end();
    } catch {
      if (!outgoing.headersSent) outgoing.writeHead(502, { "Cache-Control": "private, no-store" }).end();
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const workspace = createWorkspaceMail({ pairs: approvedPairs(process.env.PRAXIS_MAIL_CUSTOM_PAIRS) });
    const server = createMailServer(readMailConfig(process.env), void 0, workspace);
    server.listen(Number(process.env.PORT || 8080), "0.0.0.0");
  } catch {
    process.stderr.write("Praxis mail gateway configuration is invalid.\n");
    process.exitCode = 1;
  }
}
