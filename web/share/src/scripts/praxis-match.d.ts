// Types for the matcher that server-side collection reuses. The implementation is praxis-match.js.
export function matchOpportunity(item: object, resume: object, details?: object, months?: number):
  { score: number; fit: boolean; reasons: string[]; gaps: string[]; level: string } | null;
