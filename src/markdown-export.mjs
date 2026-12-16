// Generated from src/domain/markdown-export.ts by scripts/domain-runtime.mjs.
const yaml = (value) => value == null ? "null" : JSON.stringify(value);
const quoteText = (text) => String(text).split(/\r?\n/).map((line) => "> " + line).join("\n");
const field = (name, value) => "- " + name + ": " + yaml(value);
export function applicationMarkdown({ item, questions, events, merged_records = [] }) {
  const properties = [
    ["id", item.id],
    ["reference_number", item.reference_number],
    ["company", item.company_name],
    ["role", item.role],
    ["platform", item.platform_name],
    ["status", item.status],
    ["submitted_at", item.submitted_at],
    ["discovered_at", item.discovered_at],
    ["job_url", item.job_url],
    ["canonical_url", item.canonical_url],
    ["external_job_id", item.external_job_id],
    ["seniority", item.seniority],
    ["employment_type", item.employment_type],
    ["work_mode", item.work_mode],
    ["location", item.location],
    ["advertised_salary_min", item.advertised_salary_min],
    ["advertised_salary_max", item.advertised_salary_max],
    ["requested_salary", item.requested_salary],
    ["selected_skills", JSON.parse(item.selected_skills_json || "[]")],
    ["submission_evidence", JSON.parse(item.submission_evidence_json || "[]")],
    ["currency", item.currency],
    ["salary_period", item.salary_period],
    ["profile_alignment", item.profile_alignment],
    ["source", item.source],
    ["created_at", item.created_at],
    ["updated_at", item.updated_at],
    ["archived_at", item.archived_at],
    ["revision", item.revision]
  ];
  const lines = [
    "---",
    ...properties.map(([name, value]) => name + ": " + yaml(value)),
    "tags:",
    "  - praxis",
    "  - applications",
    "---",
    "",
    "# Candidatura " + String(item.reference_number).padStart(3, "0"),
    "",
    "## Empresa e cargo",
    "",
    quoteText(item.company_name + " · " + item.role),
    ""
  ];
  for (const [title, value] of [["Descrição da vaga", item.job_description], ["Avaliação de aderência", item.alignment_notes], ["Observações", item.notes], ["Apresentação profissional", item.professional_intro], ["Carta de apresentação", item.cover_letter]]) {
    if (value) lines.push("## " + title, "", quoteText(value), "");
  }
  lines.push("## Perguntas e respostas", "");
  if (!questions.length) lines.push("Nenhuma pergunta registrada.", "");
  questions.forEach((question, index) => {
    lines.push(
      "### Pergunta " + (index + 1),
      "",
      quoteText(question.question_text),
      "",
      field("Verificação da pergunta", question.question_verification),
      field("Proveniência da pergunta", question.question_provenance),
      ""
    );
    if (!question.versions.length) lines.push("Nenhuma resposta registrada.", "");
    for (const version of question.versions) {
      lines.push(
        "#### Versão " + version.version_number,
        "",
        field("Identificador", version.id),
        field("Verificação", version.verification_status),
        field("Versão atual", version.id === question.current_version_id),
        field("Versão submetida", version.id === question.submitted_version_id),
        field("Autoria", version.author_type),
        field("Assistente", version.source_assistant),
        field("Idioma", version.language),
        field("Proveniência", version.provenance),
        field("Notas da versão", version.version_notes),
        field("Criada em", version.created_at),
        "",
        quoteText(version.content),
        ""
      );
    }
  });
  lines.push("## Histórico", "");
  for (const record of merged_records) {
    lines.push(
      "### Registro incorporado #" + record.reference_number,
      "",
      field("Empresa", record.company_name),
      field("URL original", record.job_url),
      field("Data de envio registrada", record.submitted_at),
      field("Observações", record.notes),
      ""
    );
  }
  if (!events.length) lines.push("Nenhum evento registrado.", "");
  for (const event of events) {
    lines.push(
      "### Evento",
      "",
      field("Data", event.event_at),
      field("Tipo", event.event_type),
      field("Situação anterior", event.previous_status),
      field("Situação", event.new_status),
      field("Descrição", event.description),
      field("Origem", event.source),
      ""
    );
  }
  return lines.join("\n") + "\n";
}
