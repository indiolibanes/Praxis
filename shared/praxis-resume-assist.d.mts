// Server-facing subset of the frozen Share helper.
export function experienceMonths(resume: {
  experiences: readonly {
    start: string | null;
    end: string | null;
    current: boolean;
    kind: string;
  }[];
}, now?: Date): number;
