import { readMailConfig } from './config.mjs';
import { createMailGateway } from './gateway.mjs';
import { approvedPairs, createWorkspaceMail } from './workspace.mjs';
import { workerMailHost, workerSmtpTransport } from './worker-transport.mjs';

let gateway: ReturnType<typeof createMailGateway> | undefined;
export default {
  async fetch(request: Request, env: Parameters<typeof readMailConfig>[0]) {
    if (!gateway) {
      try {
        const workspace = createWorkspaceMail({
          pairs: approvedPairs(env.PRAXIS_MAIL_CUSTOM_PAIRS),
          requireImplicitTls: true,
          resolve: workerMailHost,
          smtp: workerSmtpTransport,
        });
        gateway = createMailGateway(readMailConfig(env),undefined,workspace);
      } catch {
        return Response.json({error:'mail_unavailable'},{status:503,headers:{'Cache-Control':'private, no-store'}});
      }
    }
    return gateway(request);
  },
};
