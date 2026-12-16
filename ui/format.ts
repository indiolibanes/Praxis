// Display helpers shared by the applications and opportunities views.
export function money(value: number | null | undefined, currency?: string | null) {
  if (value == null) return '';
  try {
    if (currency) return new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  } catch { /* Unknown currency code: keep it as written. */ }
  return [new Intl.NumberFormat('pt-BR').format(value), currency].filter(Boolean).join(' ');
}
export function salaryRange(min: number | null, max: number | null, currency: string | null, period: string | null) {
  if (min == null && max == null) return 'Não informada';
  const range = min != null && max != null && min !== max ? money(min, currency) + ' – ' + money(max, currency)
    : min != null ? (max == null ? 'A partir de ' : '') + money(min, currency) : 'Até ' + money(max, currency);
  return [range, period].filter(Boolean).join(' · ');
}
export function initials(name?: string | null) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}
