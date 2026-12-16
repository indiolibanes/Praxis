import type { Draft, Details } from '../ui/Resume';
// Local suggestions for the résumé editor. Everything here runs in the browser on
// data the person already typed; nothing is sent anywhere. The suggestions are
// starting points to review, never text written on the person's behalf.

const plain = (value: string) => String(value ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

// [pattern, skill label, area]
export const skillCatalog: [RegExp,string,keyof typeof areaLabels][] = [
  [/\bjavascript\b|\bjs\b/, 'JavaScript', 'tecnologia'], [/\btypescript\b/, 'TypeScript', 'tecnologia'],
  [/\bpython\b/, 'Python', 'tecnologia'], [/\bjava\b(?!script)/, 'Java', 'tecnologia'], [/\bc#|\.net\b/, 'C# / .NET', 'tecnologia'],
  [/\bphp\b/, 'PHP', 'tecnologia'], [/\bsql\b|banco de dados|postgres|mysql|sqlite/, 'SQL e bancos de dados', 'tecnologia'],
  [/\breact\b/, 'React', 'tecnologia'], [/\bastro\b/, 'Astro', 'tecnologia'], [/\bnode(\.js)?\b/, 'Node.js', 'tecnologia'],
  [/\bhtml\b/, 'HTML', 'tecnologia'], [/\bcss\b/, 'CSS', 'tecnologia'], [/\bgit\b|github|gitlab/, 'Git', 'tecnologia'],
  [/\bapi(s)?\b|rest\b|graphql/, 'APIs', 'tecnologia'], [/cloudflare/, 'Cloudflare', 'tecnologia'],
  [/\blinux\b/, 'Linux', 'tecnologia'], [/\bdocker\b|container/, 'Docker', 'tecnologia'],
  [/\b(ia|inteligencia artificial|llm|chatgpt|claude|gemini|prompt)\b/, 'IA generativa', 'tecnologia'],
  [/automacao de (processos|tarefas)|\bzapier\b|\bmake\.com\b|\bn8n\b/, 'Automação de processos', 'tecnologia'],
  [/\bsuporte\b|help ?desk|service ?desk/, 'Suporte técnico', 'tecnologia'],
  [/\bredes\b|network/, 'Redes de computadores', 'tecnologia'],
  [/\bqa\b|qualidade de software|teste(s)? de software|testes? manua(l|is)|caso(s)? de teste/, 'Testes de software', 'qualidade'],
  [/automacao de testes|playwright|cypress|selenium/, 'Automação de testes', 'qualidade'],
  [/\bplaywright\b/, 'Playwright', 'qualidade'], [/\bcypress\b/, 'Cypress', 'qualidade'],
  [/\bjira\b/, 'Jira', 'qualidade'], [/bug(s)?|defeito(s)?|regressao/, 'Relato de defeitos', 'qualidade'],
  [/acessibilidade|wcag|a11y/, 'Acessibilidade digital', 'design'],
  [/\bux\b|experiencia do usuario|user experience/, 'UX', 'design'], [/\bui\b|interface(s)? (grafica|de usuario)/, 'UI design', 'design'],
  [/\bfigma\b/, 'Figma', 'design'], [/design system|sistema de design/, 'Design system', 'design'],
  [/prototip/, 'Prototipação', 'design'], [/pesquisa com usuarios|user research|entrevista(s)? com usuario/, 'Pesquisa com usuários', 'design'],
  [/photoshop/, 'Photoshop', 'design'], [/illustrator/, 'Illustrator', 'design'], [/identidade visual|branding/, 'Identidade visual', 'design'],
  [/tipografia/, 'Tipografia', 'design'],
  [/animac|motion/, 'Animação', 'audiovisual'], [/after effects/, 'After Effects', 'audiovisual'],
  [/\bblender\b/, 'Blender', 'audiovisual'], [/\b3d\b|modelagem/, 'Modelagem 3D', 'audiovisual'],
  [/edicao de video|premiere|davinci|capcut/, 'Edição de vídeo', 'audiovisual'],
  [/storyboard/, 'Storyboard', 'audiovisual'],
  [/roteiro|roteirista|screenwrit|script/, 'Roteiro', 'escrita'], [/storytelling|narrativa/, 'Storytelling', 'escrita'],
  [/copywrit|copy\b|redacao publicitaria/, 'Copywriting', 'escrita'], [/redacao|redator|redigi|escrita|\btextos?\b/, 'Redação', 'escrita'],
  [/revisao|revisei|proofread/, 'Revisão de textos', 'escrita'], [/traduc|translat/, 'Tradução', 'escrita'],
  [/localizac/, 'Localização', 'escrita'], [/\bseo\b/, 'SEO', 'escrita'],
  [/documentac|documentei|manua(l|is)|base de conhecimento|knowledge base/, 'Documentação técnica', 'documentação'],
  [/markdown/, 'Markdown', 'documentação'], [/obsidian/, 'Obsidian', 'documentação'],
  [/gestao (da informacao|do conhecimento)|organizacao da informacao/, 'Gestão da informação', 'documentação'],
  [/pesquisa|research/, 'Pesquisa', 'documentação'],
  [/excel|planilha/, 'Planilhas', 'gestão'], [/power ?bi|dashboard/, 'Painéis de dados', 'gestão'],
  [/atendimento|cliente(s)?/, 'Atendimento ao cliente', 'gestão'], [/gestao de projetos|scrum|kanban|agil/, 'Gestão ágil', 'gestão'],
  [/lideranca|lidere(i)?|coordenei|coordenac/, 'Liderança', 'gestão'], [/treinamento|treinei|capacitac/, 'Treinamento de pessoas', 'gestão'],
  [/\bclp\b|\bplc\b|ladder/, 'CLP / PLC', 'automação'], [/automacao industrial/, 'Automação industrial', 'automação'],
  [/esp32|arduino|microcontrolador/, 'Microcontroladores', 'automação'], [/comandos eletricos/, 'Comandos elétricos', 'automação'],
  [/\bnr[-\s]?10\b/, 'NR-10', 'automação'], [/\bnr[-\s]?35\b/, 'NR-35', 'automação'],
  [/instalac(ao|oes) eletrica/, 'Instalações elétricas', 'automação'], [/manutencao/, 'Manutenção', 'automação'],
  [/ingles|english/, 'Inglês', 'idiomas'], [/espanhol|spanish/, 'Espanhol', 'idiomas'], [/italiano|italian/, 'Italiano', 'idiomas'],
];

export const areaLabels = {
  tecnologia: 'Tecnologia', qualidade: 'Qualidade (QA)', design: 'Design', audiovisual: 'Audiovisual', escrita: 'Escrita',
  documentação: 'Documentação', gestão: 'Gestão', automação: 'Automação e elétrica', idiomas: 'Idiomas', outras: 'Outras',
};

export const actionVerbs = ['Criei', 'Documentei', 'Automatizei', 'Reduzi', 'Aumentei', 'Organizei', 'Testei', 'Implementei',
  'Escrevi', 'Revisei', 'Coordenei', 'Treinei', 'Analisei', 'Padronizei', 'Entreguei', 'Melhorei', 'Desenhei', 'Roteirizei'];

function sourceTexts(resume: Draft, details: Details = {}) {
  const texts: [string,string][] = [];
  for (const item of resume.experiences) {
    texts.push(['Experiência: ' + item.title, [item.title, item.description, item.skills.join(' ')].join(' ')]);
  }
  for (const item of resume.education) texts.push(['Formação: ' + item.degree, [item.degree, item.field].join(' ')]);
  for (const item of resume.courses) texts.push(['Curso: ' + item.name, item.name + ' ' + item.provider]);
  if (resume.summary) texts.push(['Resumo', resume.summary]);
  if (details.introduction) texts.push(['Apresentação', details.introduction]);
  for (const role of resume.target_roles) texts.push(['Cargo desejado: ' + role, role]);
  return texts.map(([label, text]) => [label, plain(text)] as const);
}

/** Skills that appear in what the person wrote but are not in the skill list yet. */
export function suggestSkills(resume: Draft, details: Details = {}) {
  const have = new Set(resume.skills.map(skill => plain(skill.name)));
  const found = new Map<string,string[]>();
  for (const [label, text] of sourceTexts(resume, details)) {
    for (const [pattern, name] of skillCatalog) {
      if (have.has(plain(name)) || !pattern.test(text)) continue;
      if (!found.has(name)) found.set(name, []);
      if (found.get(name)!.length < 3) found.get(name)!.push(label);
    }
  }
  return [...found].map(([name, sources]) => ({ name, sources }))
    .sort((a, b) => b.sources.length - a.sources.length || a.name.localeCompare(b.name, 'pt-BR')).slice(0, 12);
}

export function skillArea(name: string) {
  const text = plain(name);
  return skillCatalog.find(([pattern, label]) => plain(label) === text || pattern.test(text))?.[2] ?? 'outras';
}

/** Skill weight per area, for the competence map. */
export function skillAreas(resume: Draft) {
  const areas = new Map<keyof typeof areaLabels,number>();
  for (const skill of resume.skills) {
    const area = skillArea(skill.name);
    areas.set(area, (areas.get(area) ?? 0) + skill.level);
  }
  const total = [...areas.values()].reduce((sum, value) => sum + value, 0) || 1;
  return [...areas].map(([area, weight]) => ({ area, label: areaLabels[area], weight, share: weight / total }))
    .sort((a, b) => b.weight - a.weight);
}

/** Review tips for a description or summary. */
export function reviewText(text: string, kind = 'experience') {
  const value = String(text ?? '').trim();
  const tips = [];
  if (!value) {
    tips.push(kind === 'summary'
      ? 'Escreva 2 a 4 frases: quem você é, o que faz bem e o tipo de trabalho que procura.'
      : 'Conte o que você fez, com que ferramentas e qual foi o resultado.');
    return tips;
  }
  const words = value.split(/\s+/).length;
  const normalized = plain(value);
  if (words < 15) tips.push('Está curto. Acrescente o contexto, a ferramenta e o resultado.');
  if (kind === 'summary' && words > 120) tips.push('Está longo para um resumo. Tente ficar em até 80 palavras.');
  if (/\b(fui )?responsavel (por|pelo|pela)\b/.test(normalized)) {
    tips.push('Troque “responsável por” por um verbo de ação: ' + actionVerbs.slice(0, 5).join(', ') + '…');
  }
  if (kind === 'experience' && !/\d/.test(value)) tips.push('Inclua um número quando puder: volume, prazo, porcentagem, quantidade de pessoas.');
  if (kind === 'experience' && words > 60 && !/\n\s*[-•*]/.test('\n' + value)) tips.push('Separe em tópicos curtos começando com “•” para facilitar a leitura.');
  const firstPerson = (normalized.match(/\beu\b/g) || []).length;
  if (firstPerson > 2) tips.push('Evite repetir “eu”: comece as frases pelo verbo.');
  if (/!{2,}|\?{2,}/.test(value)) tips.push('Evite pontuação repetida.');
  return tips;
}

function latest(resume: Draft) {
  return [...resume.experiences].sort((a, b) => Number(b.current) - Number(a.current)
    || (b.end ?? '9999').localeCompare(a.end ?? '9999') || (b.start ?? '').localeCompare(a.start ?? ''))[0];
}

function topSkills(resume: Draft, count = 3) {
  return [...resume.skills].sort((a, b) => b.level - a.level).slice(0, count).map(skill => skill.name);
}

export function suggestHeadline(resume: Draft, details: Details = {}) {
  const role = resume.target_roles[0] || latest(resume)?.title || details.profession;
  if (!role) return '';
  const skills = topSkills(resume, 2).filter(skill => !plain(role).includes(plain(skill)));
  return [role, ...skills].join(' · ').slice(0, 140);
}

export function yearsLabel(months: number) {
  if (months < 12) return months ? months + (months === 1 ? ' mês' : ' meses') : '';
  const years = Math.floor(months / 12);
  return years + (years === 1 ? ' ano' : ' anos');
}

const modeWords: Record<string,string> = { remote: 'remoto', hybrid: 'híbrido', onsite: 'presencial' };
const levelWords: Record<string,string> = { basic: 'básico', intermediate: 'intermediário', advanced: 'avançado', fluent: 'fluente', native: 'nativo' };

function joinList(items: string[]) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' e ' + items.at(-1);
}

/** A first draft of the summary, assembled only from saved facts. */
export function suggestSummary(resume: Draft, details: Details = {}, months = 0) {
  const parts = [];
  const role = resume.target_roles[0] || details.profession || latest(resume)?.title;
  const span = yearsLabel(months);
  if (role) parts.push(role + (span ? ' com ' + span + ' de experiência' : '') + '.');
  const skills = topSkills(resume, 4);
  if (skills.length) parts.push('Trabalho com ' + joinList(skills) + '.');
  const studying = resume.education.find(item => item.status === 'in_progress');
  if (studying) parts.push('Atualmente curso ' + studying.degree + (studying.institution ? ' na ' + studying.institution : '') + '.');
  const languages = resume.languages.filter(item => !['native'].includes(item.level));
  if (languages.length) parts.push('Idiomas: ' + joinList(languages.map(item => item.name + ' ' + levelWords[item.level])) + '.');
  const modes = resume.preferences.work_modes.map(mode => modeWords[mode]!);
  if (modes.length) parts.push('Busco oportunidades em regime ' + joinList(modes) + '.');
  return parts.join(' ');
}

/** A description scaffold for one experience, to be completed by the person. */
export function suggestDescription(item: Draft['experiences'][number]) {
  const skills = item.skills.length ? item.skills.slice(0, 3) : [];
  const lines = [
    '• ' + (item.title ? 'Atuei como ' + item.title.toLowerCase() : 'Atuei') + (item.organization ? ' na ' + item.organization : '')
      + (skills.length ? ', com foco em ' + joinList(skills) : '') + '.',
    '• [Verbo de ação] + [o que fez] + [resultado com número].',
    '• [Ferramenta ou método que usou] para [problema que resolveu].',
  ];
  return lines.join('\n');
}

const roleHints: [RegExp,string][] = [
  [/redat|redac|copy|texto/, 'Redator(a)'], [/roteir|script/, 'Roteirista'], [/qa\b|qualidade|teste/, 'Analista de QA'],
  [/document|tecnic(o|a) de (documentacao|redacao)/, 'Redator(a) técnico(a)'], [/design|\bux\b|\bui\b/, 'Designer UX/UI'],
  [/anima|motion/, 'Motion designer'], [/desenvolv|programador|programacao|front.?end|back.?end|full.?stack/, 'Desenvolvedor(a) de software'],
  [/suporte|help ?desk/, 'Analista de suporte'], [/automacao/, 'Técnico(a) em automação'], [/eletric/, 'Eletricista'],
];

const roleKey = (value: string) => plain(value).replace(/\((a|o|as|os)\)/g, '').replace(/\s+/g, ' ').trim();

export function suggestTargetRoles(resume: Draft, details: Details = {}) {
  const have = new Set(resume.target_roles.map(roleKey));
  const text = plain([details.profession, ...resume.experiences.map(item => item.title + ' ' + item.description),
    ...resume.education.map(item => item.degree + ' ' + item.field), ...resume.courses.map(item => item.name)].join(' '));
  return roleHints.filter(([pattern, role]) => pattern.test(text) && !have.has(roleKey(role))).map(([, role]) => role).slice(0, 5);
}

/** Weighted checklist and the next missing steps. */
export function completeness(resume: Draft, details: Details = {}, hasPhoto = false) {
  const steps = ([
    ['photo', 'Foto de perfil', hasPhoto, 'dados', 1],
    ['contact', 'E-mail de contato', Boolean(details.contact_email), 'dados', 1],
    ['place', 'Cidade e estado', Boolean(details.city && details.region), 'dados', 1],
    ['headline', 'Título profissional', Boolean(resume.headline), 'resumo', 2],
    ['summary', 'Resumo', resume.summary.split(/\s+/).length >= 20, 'resumo', 2],
    ['roles', 'Cargos que você procura', resume.target_roles.length > 0, 'preferencias', 3],
    ['experience', 'Pelo menos uma experiência', resume.experiences.length > 0, 'experiencias', 3],
    ['described', 'Experiências descritas', resume.experiences.length > 0
      && resume.experiences.every(item => item.description.split(/\s+/).length >= 15 && item.start), 'experiencias', 2],
    ['education', 'Formação', resume.education.length > 0, 'formacao', 2],
    ['courses', 'Cursos complementares', resume.courses.length > 0, 'cursos', 1],
    ['skills', 'Cinco competências ou mais', resume.skills.length >= 5, 'competencias', 2],
    ['languages', 'Idiomas', resume.languages.length > 0, 'competencias', 1],
    ['modes', 'Modalidade de trabalho', resume.preferences.work_modes.length > 0, 'preferencias', 2],
    ['schedule', 'Horário e tipo de contrato', resume.preferences.schedules.length > 0, 'preferencias', 1],
    ['region', 'Região de busca', resume.preferences.states.length > 0 || resume.preferences.cities.length > 0
      || (resume.preferences.work_modes.length === 1 && resume.preferences.work_modes[0] === 'remote'), 'preferencias', 2],
  ] as const).map(([key, label, done, tab, weight]) => ({ key, label, done, tab, weight }));
  const total = steps.reduce((sum, step) => sum + step.weight, 0);
  const done = steps.filter(step => step.done).reduce((sum, step) => sum + step.weight, 0);
  return { percent: Math.round(done / total * 100), steps, missing: steps.filter(step => !step.done) };
}

const modeLabels: Record<string,string> = { remote: 'Remoto', hybrid: 'Híbrido', onsite: 'Presencial' };
const statusLabels: Record<string,string> = { completed: 'Concluído', in_progress: 'Em andamento', paused: 'Trancado' };
const skillLevels: Record<string,string> = { 1: 'Básico', 2: 'Intermediário', 3: 'Avançado', 4: 'Referência' };
const languageLevels: Record<string,string> = { basic: 'Básico', intermediate: 'Intermediário', advanced: 'Avançado', fluent: 'Fluente', native: 'Nativo' };

export function monthLabel(value: string | null) {
  if (!value) return '';
  const [year, month] = value.split('-');
  return month + '/' + year;
}

export function periodLabel(item: {start: string | null; end: string | null; current?: boolean}) {
  const start = monthLabel(item.start);
  const end = item.current ? 'atual' : monthLabel(item.end);
  return start && end ? start + ' – ' + end : start || end;
}

/**
 * The résumé as Markdown for an assistant to review. Without `identity` it holds
 * no name, contact or address, so it can be pasted into another service.
 */
export function resumeOutline(resume: Draft, identity: {name?:string; contact?:string} = {}) {
  const lines = [];
  if (identity.name) lines.push('# ' + identity.name);
  if (resume.headline) lines.push('', '**' + resume.headline + '**');
  if (identity.contact) lines.push('', identity.contact);
  if (resume.summary) lines.push('', '## Resumo', '', resume.summary);
  if (resume.target_roles.length) lines.push('', '## Cargos desejados', '', resume.target_roles.join(', '));
  if (resume.experiences.length) {
    lines.push('', '## Experiência');
    for (const item of resume.experiences) {
      lines.push('', '### ' + item.title);
      const meta = [item.organization, item.location, modeLabels[item.work_mode!], periodLabel(item)].filter(Boolean).join(' · ');
      if (meta) lines.push('', meta);
      if (item.description) lines.push('', item.description);
      if (item.skills.length) lines.push('', 'Competências: ' + item.skills.join(', '));
    }
  }
  if (resume.education.length) {
    lines.push('', '## Formação', '');
    for (const item of resume.education) {
      lines.push('- ' + [item.degree + (item.field ? ' em ' + item.field : ''), item.institution, statusLabels[item.status], periodLabel(item)]
        .filter(Boolean).join(' · '));
    }
  }
  if (resume.courses.length) {
    lines.push('', '## Cursos complementares', '');
    for (const item of resume.courses) lines.push('- ' + [item.name, item.provider, item.hours ? item.hours + ' h' : '', item.year ?? ''].filter(Boolean).join(' · '));
  }
  if (resume.skills.length) {
    lines.push('', '## Competências', '');
    for (const item of [...resume.skills].sort((a, b) => b.level - a.level)) lines.push('- ' + item.name + ' · ' + skillLevels[item.level]);
  }
  if (resume.languages.length) {
    lines.push('', '## Idiomas', '');
    for (const item of resume.languages) lines.push('- ' + item.name + ' · ' + languageLevels[item.level]);
  }
  return lines.join('\n').trim() + '\n';
}

/** Total months of paid or freelance work, counting overlapping jobs once. */
export function experienceMonths(resume: Draft, now = new Date()) {
  const covered = new Set();
  const today = now.toISOString().slice(0, 7);
  for (const item of resume.experiences) {
    if (!item.start || item.kind === 'volunteer') continue;
    const last = item.current ? today : item.end ?? item.start;
    const [startYear, startMonth] = item.start.split('-').map(Number) as [number,number];
    const [endYear, endMonth] = last.split('-').map(Number) as [number,number];
    for (let index = startYear * 12 + startMonth - 1; index <= endYear * 12 + endMonth - 1 && covered.size < 1200; index++) {
      covered.add(index);
    }
  }
  return covered.size;
}
