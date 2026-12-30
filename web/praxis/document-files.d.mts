export const maxDocumentBytes: number;
export function documentType(name: string): string;
export function documentFolder(category: string, name: string): string;
export function validDocumentName(name: unknown): boolean;
export function readDocument(request: Request): Promise<{ bytes: Uint8Array; name: string; type: string }>;
