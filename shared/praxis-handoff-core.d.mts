export function redact(text: string): { text: string; count: number };

export const destinations: Record<'gemini' | 'claude' | 'chatgpt', { label: string; url: string }>;
