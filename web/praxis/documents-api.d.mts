export type DocumentsEnvironment = {
  PRAXIS_RADAR_RESUMES?: unknown;
  PRAXIS_DOCUMENTS_BACKEND?: string;
  PRAXIS_DRIVE_FOLDER_ID?: string;
  PRAXIS_DRIVE_CLIENT_ID?: string;
  PRAXIS_DRIVE_CLIENT_SECRET?: string;
  PRAXIS_DRIVE_REFRESH_TOKEN?: string;
  PRAXIS_DRIVE_MIRROR?: string;
  PRAXIS_DRIVE_MIRROR_CLIENT_EMAIL?: string;
  PRAXIS_DRIVE_MIRROR_PRIVATE_KEY?: string;
};
export function documentsApi(request: Request, env: DocumentsEnvironment, identity: { account: string | null; role: string | undefined } | null | undefined, path: string): Promise<Response>;

