// Portal descriptions arrive as one flattened paragraph. This only splits it for reading:
// no word is added or rewritten, and everything stays plain text.
export type PostingSection = { title: string; lead: string[]; items: string[] };

const headings = /(Descrição da vaga|Responsabilidades e atribuições|Principais atividades|Requisitos e qualificações|Requisitos obrigatórios|Requisitos desejáveis|Diferenciais|Informações adicionais|Benefícios|Etapas do processo)\s*:?/g;
const entities: Record<string, string> = { nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };

const decode = (value: string) => value.replace(/&(nbsp|amp|quot|apos|lt|gt);/g, (_, name: string) => entities[name]!);
// A full stop glued to a capital letter is where a paragraph used to end.
const paragraphs = (value: string) => value.split(/(?<=[.!?:])(?=\p{Lu}\p{Ll})/u).map(part => part.trim()).filter(Boolean);

export function postingSections(summary: string): PostingSection[] {
  const parts = decode(summary).split(headings);
  const sections: PostingSection[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    const title = i ? parts[i - 1]! : 'Sobre a vaga';
    const body = (parts[i] ?? '').trim();
    if (!body) continue;
    const listed = body.split(/\s*(?:;|•|●|▪)\s*/).map(part => part.trim()).filter(Boolean);
    sections.push(listed.length > 2 ? { title, lead: [], items: listed } : { title, lead: paragraphs(body), items: [] });
  }
  return sections;
}
