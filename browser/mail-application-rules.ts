export const signals = {
  screening: ["em triagem", "análise do seu perfil", "application under review", "screening call", "candidatura in valutazione", "colloquio conoscitivo"],
  interview: ["convite para entrevista", "agendar entrevista", "interview invitation", "schedule an interview", "invito al colloquio", "fissare un colloquio"],
  technical_assessment: ["teste técnico", "desafio técnico", "technical assessment", "coding challenge", "test tecnico", "prova tecnica"],
  offer: ["proposta de contratação", "oferta de emprego", "job offer", "offer of employment", "proposta di assunzione", "offerta di lavoro"],
  rejected: ["não seguiremos com sua candidatura", "candidatura não selecionada", "application unsuccessful", "not moving forward with your application", "candidatura non selezionata", "non daremo seguito alla candidatura"],
};
export const templates: Record<"pt-BR" | "en" | "it", [string,string,string]> = {
  'pt-BR': [
    "Olá! Agradeço o retorno. Recebi a mensagem e fico à disposição para os próximos passos.",
    "Olá! Agradeço o convite. Tenho disponibilidade em [opção 1] ou [opção 2]. Algum desses horários funciona para vocês?",
    "Olá! Agradeço o convite e o tempo dedicado à minha candidatura. Decidi não prosseguir neste processo seletivo. Desejo sucesso à equipe.",
  ],
  'en': [
    "Hello! Thank you for getting back to me. I received your message and am available for the next steps.",
    "Hello! Thank you for the invitation. I am available at [option 1] or [option 2]. Would either time work for you?",
    "Hello! Thank you for the invitation and for considering my application. I have decided to withdraw from this selection process. I wish the team every success.",
  ],
  'it': [
    "Buongiorno, grazie per la risposta. Ho ricevuto il messaggio e resto a disposizione per i prossimi passi.",
    "Buongiorno, grazie per l’invito. Sono disponibile [opzione 1] oppure [opzione 2]. Uno di questi orari può andare bene?",
    "Buongiorno, grazie per l’invito e per il tempo dedicato alla mia candidatura. Ho deciso di ritirarmi dalla selezione. Auguro buon lavoro al team.",
  ],
};

export async function messageReference(mailbox: string, header?: string) {
  const value = header?.trim();
  const encode = (input: string) => new TextEncoder().encode(input);
  if (!mailbox || !value || !/^<[^<>@\s\p{C}]+@[^<>@\s\p{C}]+>$/u.test(value) || encode(value).length > 998) return null;
  const digest = await crypto.subtle.digest('SHA-256', encode(JSON.stringify(['praxis-mail-link-v1',mailbox,value])));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
}

const normalize = (value: string | null) => (value || '').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const contains = (text: string, phrase: string) => (' '+text+' ').includes(' '+normalize(phrase)+' ');
const excluded = ['newsletter','unsubscribe','cancelar inscrição','annulla iscrizione','resposta automática',
  'automatic reply','out of office','risposta automatica','candidatura recebida','application received','candidatura ricevuta'];
const shared = new Set('gmail outlook yahoo icloud linkedin indeed greenhouse lever hotmail live googlemail protonmail'.split(' '));

export function suggest<T extends {role:string;company_name:string|null;reference_number:number}>(subject: string, sender: string, applications: T[]) {
  const text = normalize(subject);
  const [user,host=''] = sender.toLowerCase().split('@');
  const none = {matches:[],status:null};
  if (/(?:^|[._+-])(?:no[._-]?reply|donotreply|do-not-reply|mailer-daemon)(?:$|[._+-])/.test(user!) ||
      excluded.some(term => contains(text,term)) || /^(?:(?:re|res|r)\s*:\s*)*(?:fw|fwd|enc|i|inoltro)\s*:/i.test(subject.trim())) return none;
  const hits = Object.entries(signals).filter(([,terms]) => terms.some(term => contains(text,term)));
  let rest = ' '+text+' ';
  for (const term of signals.rejected) rest = rest.replaceAll(' '+normalize(term)+' ',' ');
  if (hits.length > 1 || /\b(no|nao|not|non|never|sem|cancelled|canceled|cancelado|cancelada|annullato)\b/.test(rest)) return none;
  const domains = host.split('.');
  const matches = applications.map(item => {
    const company = normalize(item.company_name), compact = company.replaceAll(' ','');
    const eligible = (compact.match(/\p{L}/gu) || []).length >= 4;
    const role = normalize(item.role);
    const reasons = [];
    let score = 0;
    if (eligible && contains(text,company)) { score += 3; reasons.push('company'); }
    if (role.split(' ').filter(word => word.length > 2).length >= 2 && contains(text,role)) {
      score += 2;
      reasons.push('role');
    }
    if (eligible && !domains.some(d => shared.has(d)) && domains.slice(0,-1).includes(compact)) {
      score += 2;
      reasons.push('domain');
    }
    return {item,score,reasons};
  }).filter(hit => hit.score >= 3)
    .sort((a,b) => b.score-a.score || a.item.reference_number-b.item.reference_number).slice(0,3);
  return {matches,status:hits[0]?.[0] ?? null};
}
