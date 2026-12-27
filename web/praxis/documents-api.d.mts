export type DocumentsEnvironment = {
  PRAXIS_RADAR_RESUMES?: unknown;
  PRAXIS_DOCUMENTS_BACKEND?: string;
  PRAXIS_DRIVE_FOLDER_ID?: string;
  PRAXIS_DRIVE_CLIENT_ID?: string;
  PRAXIS_DRIVE_CLIENT_SECRET?: string;
  PRAXIS_DRIVE_REFRESH_TOKEN?: string;
};
export function documentsApi(request: Request, env: DocumentsEnvironment, identity: { account: string | null; role: string | undefined } | null | undefined, path: string): Promise<Response>;

