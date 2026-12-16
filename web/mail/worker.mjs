// Generated from web/mail/worker.mts by scripts/mail-runtime.mjs.
import { readMailConfig } from "./config.mjs";
import { createMailGateway } from "./gateway.mjs";
import { approvedPairs, createWorkspaceMail } from "./workspace.mjs";
import { workerMailHost, workerSmtpTransport } from "./worker-transport.mjs";
let gateway;
export default {
  async fetch(request, env) {
    if (!gateway) {
      try {
        const workspace = createWorkspaceMail({
          pairs: approvedPairs(env.PRAXIS_MAIL_CUSTOM_PAIRS),
          requireImplicitTls: true,
          resolve: workerMailHost,
          smtp: workerSmtpTransport
        });
        gateway = createMailGateway(readMailConfig(env), void 0, workspace);
      } catch {
        return Response.json({ error: "mail_unavailable" }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
      }
    }
    return gateway(request);
  }
};
