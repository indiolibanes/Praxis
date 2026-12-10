// Display helpers shared by the applications and opportunities views.
export function money(value, currency) {
  if (value == null) return '';
  try {
    if (currency) return new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  } catch { /* Unknown currency code: keep it as written. */ }
  return [new Intl.NumberFormat('pt-BR').format(value), currency].filter(Boolean).join(' ');
}
export function salaryRange(min, max, currency, period) {
  if (min == null && max == null) return 'Não informada';
  const range = min != null && max != null && min !== max ? money(min, currency) + ' – ' + money(max, currency)
    : min != null ? (max == null ? 'A partir de ' : '') + money(min, currency) : 'Até ' + money(max, currency);
  return [range, period].filter(Boolean).join(' · ');
}
export function facts(parent, entries) {
  const list = parent.appendChild(document.createElement('dl'));
  list.className = 'praxis-facts';
  for (const [term, value] of entries) {
    const field = list.appendChild(document.createElement('div'));
    field.appendChild(document.createElement('dt')).textContent = term;
    field.appendChild(document.createElement('dd')).textContent = value || 'Não informada';
  }
  return list;
}
export function initials(name) {
  return (name || '?').trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase();
}
// One record per row; the whole row is the link.
export function row(parent, { href, company, title, text, meta = [], chip, highlight = false }) {
  const node = (host, tag, value, className) => {
    const element = host.appendChild(document.createElement(tag));
    if (value != null) element.textContent = value;
    if (className) element.className = className;
    return element;
  };
  const anchor = node(parent, 'a', null, 'praxis-row');
  anchor.href = href;
  node(anchor, 'span', initials(company), 'praxis-avatar').setAttribute('aria-hidden', 'true');
  const main = node(anchor, 'span', null, 'praxis-row__main');
  node(main, 'strong', title, 'praxis-row__title');
  node(main, 'span', text, 'praxis-row__text');
  for (const line of meta.filter(Boolean)) node(main, 'span', line, 'praxis-row__meta');
  if (chip) node(main, 'span', chip, highlight ? 'praxis-chip praxis-chip--gold' : 'praxis-chip');
  return anchor;
}
