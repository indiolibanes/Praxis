import type { Opportunity, Match } from './opportunity-data';
import type { Draft, Details } from './Resume';

type Posting = Partial<Opportunity> & {contract?: string | null; description?: string | null; city?: string | null; uf?: string | null};
// How well an opportunity fits the person's résumé and job-search preferences.
// Pure and local: the browser ranks the feed with it and nothing leaves the page.
// A score is a reading aid, not a verdict; the reasons and gaps say why.

const plain = (value: unknown) => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

// Concepts shared by job titles in Portuguese and English.
const concepts: [string, RegExp][] = [
  ['escrita', /redat|redac|copy|writer|escrit|conteudo|content|editor|edicao|jornal|revis/],
  ['documentacao', /document|technical writ|redator tecnic|base de conhecimento|knowledge/],
  ['roteiro', /roteir|script|screenwrit|storytell|narrat|game writ/],
  ['qa', /\bqa\b|qualidade|quality|teste|tester|\btest/],
  ['design', /design|\bux\b|\bui\b|produto digital|figma/],
  ['animacao', /anima|motion|\b3d\b|modelag|blender/],
  ['audiovisual', /video|audiovisual|edicao de video|editor de video/],
  ['desenvolvimento', /desenvolv|developer|programad|software engineer|engenheir[oa] de software|front.?end|back.?end|full.?stack|\bdev\b/],
  ['suporte', /suporte|support|help ?desk|service ?desk|atendimento|customer success/],
  ['dados', /\bdados\b|\bdata\b|\bbi\b|analytics|analista de dados/],
  ['automacao', /automac|\bclp\b|\bplc\b|eletric|eletrotec|mecatron|instrumenta/],
  ['ia', /\bia\b|\bai\b|inteligencia artificial|llm|prompt|machine learning/],
  ['pesquisa', /pesquis|research/],
  ['gestao', /gestor|gerente|coordenad|manager|lider|lead\b|head of/],
  ['marketing', /marketing|social media|seo|midias sociais|growth/],
];

const stop = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'as', 'os', 'para', 'com', 'of', 'and', 'the', 'in', 'to', 'jr', 'sr', 'pl']);

function conceptsOf(text: unknown) {
  const value = plain(text);
  return new Set(concepts.filter(([, pattern]) => pattern.test(value)).map(([name]) => name));
}

function words(text: unknown) {
  return new Set(plain(text).replace(/\((a|o|as|os)\)/g, '').split(/[^\p{L}\p{N}#+.]+/u)
    .filter(word => word.length > 2 && !stop.has(word)).map(word => word.replace(/(es|s)$/, '')));
}

const modePatterns = {
  remote: /remot|home ?office|teletrabalho|anywhere|work from home|\bwfh\b/,
  hybrid: /hibrid|hybrid/,
  onsite: /presencial|on.?site|in.?office|no escritorio/,
};

export function detectModes(item: Posting) {
  const own = plain(item.work_mode);
  const fromField = (Object.keys(modePatterns) as (keyof typeof modePatterns)[]).filter(mode => modePatterns[mode].test(own));
  if (fromField.length) return fromField;
  const text = plain([item.location, item.role, item.summary].join(' '));
  return (Object.keys(modePatterns) as (keyof typeof modePatterns)[]).filter(mode => modePatterns[mode].test(text));
}

const schedulePatterns = {
  full_time: /full.?time|integral|\bclt\b|efetiv|40 ?h/,
  part_time: /part.?time|meio.?periodo|parcial|20 ?h|30 ?h/,
  freelance: /freela|\bpj\b|contractor|autonom|por projeto|\bgig\b|prestador/,
  internship: /estagi|intern\b|internship|trainee/,
  temporary: /tempora/,
};

export function detectSchedules(item: Posting) {
  const text = plain([item.employment_type, item.contract, item.role].join(' '));
  return (Object.keys(schedulePatterns) as (keyof typeof schedulePatterns)[]).filter(key => schedulePatterns[key].test(text));
}

const stateNames = {
  AC: 'acre', AL: 'alagoas', AM: 'amazonas', AP: 'amapa', BA: 'bahia', CE: 'ceara', DF: 'distrito federal|brasilia',
  ES: 'espirito santo', GO: 'goias', MA: 'maranhao', MG: 'minas gerais', MS: 'mato grosso do sul', MT: 'mato grosso(?! do sul)',
  PA: 'estado do para|belem', PB: 'paraiba', PE: 'pernambuco', PI: 'piaui', PR: 'parana', RJ: 'rio de janeiro', RN: 'rio grande do norte',
  RO: 'rondonia', RR: 'roraima', RS: 'rio grande do sul', SC: 'santa catarina', SE: 'sergipe', SP: 'sao paulo', TO: 'tocantins',
};

export function detectStates(text: unknown) {
  const raw = String(text ?? '');
  const value = plain(raw);
  const found = new Set<string>();
  for (const [uf, names] of Object.entries(stateNames)) {
    if (new RegExp('(^|[\\s,(/-])' + uf + '($|[\\s,)/.-])').test(raw) || new RegExp('\\b(' + names + ')\\b').test(value)) found.add(uf);
  }
  return [...found];
}

const broadRemote = /brasil|brazil|latam|america latina|latin america|south america|america do sul|global|worldwide|anywhere|qualquer lugar/;
const abroad = /\b(eua|usa|united states|estados unidos|canada|europe|europa|uk|united kingdom|portugal|argentina|mexico|colombia|chile|india|philippines)\b/;

function seniorityNeed(item: Posting) {
  const text = plain([item.seniority, item.role].join(' '));
  if (/senior|\bsr\b|lead|lider|principal|staff|especialista|head/.test(text)) return 60;
  if (/pleno|\bmid\b|\bpl\b|intermediate/.test(text)) return 24;
  return 0;
}

function profileSignals(resume: Draft, details: Details = {}) {
  const titles = [...resume.target_roles, ...resume.experiences.map(item => item.title), resume.headline, details.profession].filter(Boolean);
  return {
    titles,
    concepts: conceptsOf(titles.join(' | ') + ' ' + resume.experiences.map(item => item.description).join(' ')),
    targetConcepts: conceptsOf(resume.target_roles.join(' | ')),
    words: words(titles.join(' ')),
    skills: resume.skills,
  };
}

/** True when the résumé carries enough to compare: a role, a skill or a preference. */
export function canMatch(resume: Draft | null, details: Details = {}) {
  return Boolean(resume && (resume.target_roles.length || resume.experiences.length || resume.skills.length || details.profession
    || resume.preferences.work_modes.length));
}

const label = { remote: 'remoto', hybrid: 'híbrido', onsite: 'presencial' };
const scheduleLabel = { full_time: 'tempo integral', part_time: 'meio período', freelance: 'freelance/PJ', internship: 'estágio', temporary: 'temporário' };

/**
 * Score an opportunity from 0 to 100 against a résumé. Returns `fit: false` when
 * the work mode or region rules it out, with the reason in `gaps`.
 */
export function matchOpportunity(item: Posting, resume: Draft, details: Details = {}, months = 0): Match | null {
  if (!canMatch(resume, details)) return null;
  const signals = profileSignals(resume, details);
  const reasons = [];
  const gaps = [];
  let score = 0;
  let fit = true;

  // Role: shared concepts first, then shared words in the title.
  const roleConcepts = conceptsOf([item.role, item.professional_area].join(' | '));
  const shared = [...roleConcepts].filter(concept => signals.concepts.has(concept));
  const targeted = shared.filter(concept => signals.targetConcepts.has(concept));
  const titleWords = words(item.role);
  const commonWords = [...titleWords].filter(word => signals.words.has(word));
  if (targeted.length) { score += 38; reasons.push('Cargo que você procura'); }
  else if (shared.length) { score += 28; reasons.push('Área ligada ao seu histórico'); }
  score += Math.min(10, commonWords.length * 5);

  // Skills named in the posting.
  const text = plain([item.role, item.summary, item.professional_area, item.alignment_reason, item.description].join(' '));
  const matched = signals.skills.filter(skill => {
    const name = plain(skill.name);
    return name.length > 1 && new RegExp('(^|[^\\p{L}\\p{N}])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}\\p{N}])', 'u').test(text);
  });
  score += Math.min(25, matched.reduce((sum, skill) => sum + 4 + skill.level, 0));
  if (matched.length) reasons.push('Competências: ' + matched.slice(0, 3).map(skill => skill.name).join(', '));

  // Work mode.
  const prefs = resume.preferences;
  const modes = detectModes(item);
  if (prefs.work_modes.length && modes.length) {
    const ok = modes.filter(mode => prefs.work_modes.includes(mode));
    if (ok.length) { score += 12; reasons.push('Modalidade ' + label[ok[0]!]); }
    else { fit = false; gaps.push('Modalidade ' + modes.map(mode => label[mode]).join('/') + ' fora da sua preferência'); }
  } else score += 6;

  // Region: only binding for on-site and hybrid work.
  const location = [item.location, item.city, item.uf].filter(Boolean).join(', ');
  const local = modes.length ? modes.some(mode => mode !== 'remote') : !broadRemote.test(plain(location));
  const states = item.uf ? [item.uf] : detectStates(location);
  const cityHit = prefs.cities.some(city => plain(location).includes(plain(city)));
  if (local) {
    if (cityHit || states.some(uf => prefs.states.includes(uf))) { score += 10; reasons.push('Na região escolhida'); }
    else if (prefs.states.length || prefs.cities.length) {
      if (prefs.relocate) gaps.push('Fora da sua região; você aceita mudar');
      else { fit = false; gaps.push('Fora da região escolhida'); }
    } else score += 4;
  } else if (modes.includes('remote')) {
    if (abroad.test(plain(location)) && !broadRemote.test(plain(location))) gaps.push('Remota, mas pode exigir residência fora do Brasil');
    else if (prefs.remote_anywhere || !prefs.states.length) score += 10;
    else if (states.some(uf => prefs.states.includes(uf))) score += 10;
    else score += 5;
  }

  // Schedule and contract.
  const schedules = detectSchedules(item);
  if (prefs.schedules.length && schedules.length) {
    if (schedules.some(value => prefs.schedules.includes(value))) score += 5;
    else gaps.push('Regime ' + schedules.map(value => scheduleLabel[value]).join('/') + ' diferente do que você marcou');
  } else score += 2;

  // Seniority against months of experience.
  const need = seniorityNeed(item);
  if (need && months < need) {
    score -= need >= 60 ? 15 : 8;
    gaps.push(need >= 60 ? 'Pede senioridade acima do seu histórico' : 'Pede alguma experiência a mais');
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return {
    score, fit, reasons, gaps,
    level: !fit ? 'Fora do seu perfil' : score >= 70 ? 'Muito compatível' : score >= 45 ? 'Compatível' : 'Pouco compatível',
  };
}
