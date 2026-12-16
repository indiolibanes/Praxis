const utc = (day: string) => new Date(day+'T12:00:00Z');
export function adjacentMonth(month: string, amount: number) {
  const d = utc(month+'-01');
  d.setUTCMonth(d.getUTCMonth()+amount);
  return d.toISOString().slice(0,7);
}
