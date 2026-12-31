import type { Database } from './persistence-types';

export type Role = 'owner' | 'member' | 'editor' | 'reader';
export type Roles = Partial<Record<string, Role | undefined>>;
export type AccessEnvironment = {
  PRAXIS_DB?: Database;
  PRAXIS_RADAR_RESUMES?: unknown;
  PRAXIS_PERSONAL_RADAR?: string;
  PRAXIS_PRODUCTION_BRANCH?: string; PRAXIS_SESSION_NOT_BEFORE?: string;
  PRAXIS_ENABLED?: string; PRAXIS_READ_ONLY?: string; PRAXIS_FEED_ENABLED?: string;
  PRAXIS_FREELANCE_QUEUE_ENABLED?: string;
  PRAXIS_OPPORTUNITIES_OWNER_WRITE?: string; PRAXIS_APPLICATIONS_OWNER_WRITE?: string;
  PRAXIS_RADAR_SYNC?: string; PRAXIS_WEBMAIL_ENABLED?: string; PRAXIS_MAIL_LINKS_ENABLED?: string;
  PRAXIS_LIMITS_ENABLED?: string; PRAXIS_WATCHDOG_ENABLED?: string;
  SHARE_RUNTIME?: string;
  SHARE_COLLECTION_ACCESS?: string;
  SHARE_SESSION_NOT_BEFORE?: string;
  SHARE_ACCESS_AUD?: string;
  CF_PAGES_BRANCH?: string;
  ACCESS_TEAM_DOMAIN?: string;
  PRAXIS_SITE_OWNER?: string;
  PRAXIS_OWNER_EMAILS?: string;
  PRAXIS_SITE_ACCESS_AUD?: string;
  PRAXIS_FEED_ACCESS_AUD?: string;
  PRAXIS_FEED_SERVICE_TOKEN_ID?: string;
};
type Claims = {
  iss: string; aud: string | string[]; sub: string; exp: number; iat: number;
  type?: string; common_name?: string; email?: string;
};
export type AccessContext = {
  request: Request;
  env: AccessEnvironment;
  data: {
    cloudflareAccess?: { JWT?: { payload?: Claims } };
    share?: {
      roles: Roles; role: Role | undefined; target: 'production' | 'preview';
      readOnly: boolean; account: string | null; accountEmail: string | null;
    };
  };
  next(...args: unknown[]): Promise<Response>;
};
export type AccessPlugin = (config: { domain: string; aud: string }) =>
  (context: AccessContext) => Promise<Response>;
