// JSON shapes consumed by the standalone shell. Keep these independent of runtime globals.
export interface Session {
  freelance?: boolean;
  watchdog?: boolean;
  mailLinks?: boolean;
  updates?: boolean;
  roles: { praxis?: string };
  account?: { email?: string };
  readOnly: boolean;
  personalRadar?: boolean;
}

export interface Application {
  id: string;
  role: string;
  reference_number: number;
  status: string;
  company_name: string | null;
  platform_name: string | null;
  submitted_at: string | null;
}
