// Generated from src/domain/radar-sources.ts by scripts/domain-runtime.mjs.
import { normalizedLabel } from "./job-identity.mjs";
import { radarDay, states } from "./radar-profile.mjs";
import { canonicalizeJobUrl } from "./validation.mjs";
const day = 864e5;
const maximumRows = 500;
const boardName = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const marketplaceNames = ["Indeed", "InfoJobs"];
function plain(value, length) {
  if (typeof value !== "string") return null;
  return value.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&amp;/gi, "&").replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim().slice(0, length) || null;
}
function date(value, offset) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})?)?$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString().slice(0, 10) !== match[1]) return null;
  if (value === match[1]) return value;
  const effective = /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : offset ? value + offset : null;
  return effective && Number.isFinite(Date.parse(effective)) ? new Date(effective).toISOString() : null;
}
function safeUrl(value) {
  if (typeof value !== "string" || value.length > 1100) throw new TypeError("Invalid source URL");
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname) || /(?:^|\.)(?:local|test|internal|localhost)$/.test(url.hostname)) throw new TypeError("Invalid source URL");
  return url;
}
export async function readJson(response, limit = 2e6) {
  if (!response.ok || !/^application\/(?:[a-z0-9.-]+\+)?json\b/i.test(response.headers.get("content-type") || "")) {
    await response.body?.cancel();
    throw new Error("Invalid source response");
  }
  const chunks = [];
  let length = 0;
  const reader = response.body.getReader();
  for (; ; ) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new Error("Source response too large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let index = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, index);
    index += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
function getSource(fetcher, url, token) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  return fetcher(url, { headers, redirect: "error", signal: AbortSignal.timeout(9e3) });
}
function contract(value) {
  const label = normalizedLabel(value);
  if (["clt", "efetivo clt"].includes(label)) return "clt";
  if (["pj", "pessoa juridica", "prestador de servicos pj"].includes(label)) return "pj";
  if (["gig", "bico", "avulso", "servico avulso", "freelance", "freelancer"].includes(label)) return "gig";
  return null;
}
async function hashIdentity(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function expiration(value, offset) {
  const parsed = date(value, offset);
  return parsed?.length === 10 ? new Date(Date.parse(parsed + "T23:59:59.999" + (offset || "-03:00"))).toISOString() : parsed;
}
function marketplaceIdentity(url) {
  if (/(?:^|\.)indeed\.com$/.test(url.hostname)) {
    const key = url.searchParams.get("jk");
    if (!["/viewjob", "/rc/clk", "/pagead/clk"].includes(url.pathname) || !/^[a-z0-9]{1,40}$/i.test(key || "")) {
      throw new TypeError("Indeed link must identify a listing");
    }
    return "indeed:" + key.toLowerCase();
  }
  if (/(?:^|\.)infojobs\.com\.br$/.test(url.hostname)) {
    const id = /^\/vaga[^/]*__(\d+)\.aspx$/i.exec(url.pathname)?.[1];
    if (!id) throw new TypeError("InfoJobs link must identify a listing");
    return "infojobs:" + id;
  }
  return canonicalizeJobUrl(url.href);
}
async function normalize(raw, source, now) {
  if (!raw || !["open", "closed", "unknown"].includes(raw.status) || !/^[\w:./-]{1,180}$/.test(String(raw.id ?? ""))) throw new TypeError("Invalid source record");
  const external_id = String(raw.id);
  const ends_on = typeof raw.ends_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.ends_at) ? raw.ends_at : null;
  const ends_at = expiration(raw.ends_at, raw.offset || (ends_on && raw.uf === "MS" ? "-04:00" : void 0));
  if (raw.status === "closed" || ends_at && ends_at <= now.toISOString()) return { external_id, closed: true };
  if (raw.ends_at != null && raw.ends_at !== "" && !ends_at) throw new TypeError("Invalid deadline");
  if (raw.status !== "open" || !states.includes(raw.uf)) {
    return { external_id, unknown: true, ...source.kind === "partner" && raw.status === "unknown" ? { inconclusive: true } : {} };
  }
  const url = safeUrl(raw.url);
  if (source.hosts && !source.hosts.includes(url.hostname)) throw new TypeError("Unexpected job domain");
  const sourceIdentity = marketplaceIdentity(url);
  const identity = raw.canonical_url ? marketplaceIdentity(safeUrl(raw.canonical_url)) : sourceIdentity;
  const company = plain(raw.company, 170);
  const title = plain(raw.title, 210);
  if (!title || !company) throw new TypeError("Missing job title or employer");
  return {
    external_id,
    url: canonicalizeJobUrl(url.href),
    identity: await hashIdentity(identity),
    uf: raw.uf,
    title,
    company,
    city: plain(raw.city, 100),
    contract: contract(raw.contract),
    description: plain(raw.description, 1e3),
    ends_at,
    ends_on,
    published_at: date(raw.published_at, raw.offset),
    compensation: plain(raw.compensation, 160),
    eligibility: plain(raw.eligibility, 200)
  };
}
function employerPlace(value) {
  const location = plain(value, 170);
  if (!location || /[;|]/.test(location)) return { uf: null, city: null };
  const match = /^(?:(.*?)\s*[,/–-]\s*)?(MS|SP|Mato Grosso do Sul|S[aã]o Paulo)(?:\s*,\s*(?:Brasil|Brazil|BR))?$/i.exec(location);
  if (!match) return { uf: null, city: null };
  const state = normalizedLabel(match[2]);
  return { uf: ["ms", "mato grosso do sul"].includes(state) ? "MS" : "SP", city: match[1] || null };
}
async function employerFeed(source, fetcher) {
  const greenhouse = source.kind === "greenhouse";
  const endpoint = greenhouse ? "https://boards-api.greenhouse.io/v1/boards/" + source.board + "/jobs?content=true" : "https://api.lever.co/v0/postings/" + source.board + "?mode=json";
  const payload = await readJson(await getSource(fetcher, endpoint));
  const rows = greenhouse ? payload?.jobs : payload;
  if (!Array.isArray(rows)) throw new TypeError("Invalid career board");
  const items = rows.slice(0, maximumRows).map((row) => {
    const place = greenhouse ? row.location?.name : row.categories?.location;
    return {
      ...employerPlace(place),
      id: row.id,
      company: source.label,
      status: "open",
      title: greenhouse ? row.title : row.text,
      url: greenhouse ? row.absolute_url : row.hostedUrl,
      description: greenhouse ? row.content : row.descriptionPlain,
      contract: greenhouse ? null : row.categories?.commitment
    };
  });
  return { items, complete: rows.length <= maximumRows && (!greenhouse || payload.meta?.total === rows.length) };
}
const gupyTypes = {
  vacancy_legal_entity: "pj",
  vacancy_type_freelancer: "gig",
  vacancy_type_autonomous: "gig"
};
const excludedGupyTypes = /* @__PURE__ */ new Set([
  "vacancy_type_apprentice",
  "vacancy_type_talent_pool",
  "vacancy_type_internship",
  "vacancy_type_summer",
  "vacancy_type_trainee",
  "vacancy_type_volunteer"
]);
const gupyFields = [
  "id",
  "name",
  "type",
  "status",
  "publicationType",
  "description",
  "responsibilities",
  "prerequisites",
  "addressCity",
  "addressStateShortName",
  "addressCountryShortName",
  "applicationDeadline",
  "publishedAt"
];
async function gupyFeed(source, fetcher) {
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const url = new URL("https://api.gupy.io/api/v1/jobs");
    url.search = new URLSearchParams({
      publicationType: "external",
      status: "published",
      fields: gupyFields.join(","),
      perPage: "100",
      page: String(page),
      ...source.careerPage ? { careerPageId: source.careerPage } : {}
    }).toString();
    const payload = await readJson(await getSource(fetcher, url, source.token));
    const rows = Array.isArray(payload) ? payload : payload?.results;
    if (!Array.isArray(rows) || rows.length > 100) throw new TypeError("Invalid Gupy response");
    for (const row of rows) {
      if (!Number.isSafeInteger(row?.id) || row.id <= 0) throw new TypeError("Invalid Gupy job ID");
      const type = row.type;
      if (row.status !== "published" || row.publicationType?.toLowerCase() !== "external") {
        if (!["draft", "waiting_approval", "approved", "disapproved", "published", "frozen", "closed", "canceled"].includes(row.status) || !["external", "internal"].includes(row.publicationType?.toLowerCase())) throw new TypeError("Unknown Gupy status");
        items.push({ id: row.id, status: "closed" });
        continue;
      }
      if (excludedGupyTypes.has(type) || row.addressCountryShortName && row.addressCountryShortName !== "BR") {
        items.push({ id: row.id, status: "unknown" });
        continue;
      }
      items.push({
        id: row.id,
        status: "open",
        uf: row.addressStateShortName,
        city: row.addressCity,
        title: row.name,
        url: "https://" + source.board + ".gupy.io/jobs/" + row.id,
        company: source.label,
        description: [row.prerequisites, row.description, row.responsibilities].filter(Boolean).join(" "),
        ends_at: row.applicationDeadline,
        published_at: row.publishedAt,
        offset: "-03:00",
        contract: gupyTypes[type]
      });
    }
    if (rows.length < 100) return { items, complete: true };
  }
  return { items, complete: false };
}
function procurementItem(row, now, uf) {
  const id = row?.numeroControlePNCP;
  if (!id || row.unidadeOrgao?.ufSigla !== uf || !Number.isInteger(row.situacaoCompraId)) {
    throw new TypeError("Invalid procurement record");
  }
  if (row.situacaoCompraId !== 1) return { id, status: "closed" };
  const description = plain(row.objetoCompra, 4e3);
  const title = normalizedLabel(description);
  if (!/\b(servicos?|mao de obra|manutencao|instalacao|adequacao|reparo)\b/.test(title) || !/\b(eletricistas?|eletric[ao]s?|eletrotecnic[oa]s?)\b/.test(title) || /^aquisicao (?:de|e)\b/.test(title)) return { id, status: "unknown" };
  const org = row.orgaoEntidade;
  if (!/^\d{14}$/.test(org?.cnpj || "") || !Number.isInteger(row.anoCompra) || !Number.isInteger(row.sequencialCompra) || !expiration(row.dataEncerramentoProposta, "-03:00")) throw new TypeError("Invalid procurement details");
  const opened = date(row.dataAberturaProposta, "-03:00");
  if (!opened || opened.length === 10 || opened > now.toISOString()) return { id, status: "unknown" };
  const requiresMei = /\b(?:exclusiv[oa] (?:para |a )?(?:o )?mei|apenas mei|exclusiva para microempreendedor individual)\b/.test(title);
  return {
    id,
    status: "open",
    uf,
    city: row.unidadeOrgao.municipioNome,
    company: org.razaosocial || org.razaoSocial,
    title: "Serviço de elétrica · " + description.slice(0, 130),
    description,
    contract: "gig",
    url: "https://pncp.gov.br/app/editais/" + org.cnpj + "/" + row.anoCompra + "/" + row.sequencialCompra,
    published_at: row.dataPublicacaoPncp,
    ends_at: row.dataEncerramentoProposta,
    offset: "-03:00",
    compensation: typeof row.valorTotalEstimado === "number" && row.valorTotalEstimado > 0 ? "Orçamento estimado: " + new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(row.valorTotalEstimado) : null,
    eligibility: requiresMei ? "Exclusivo para MEI, conforme o aviso" : "Confira o edital e quem pode enviar proposta"
  };
}
async function procurementFeed(source, fetcher, now) {
  const items = [];
  const lastDate = new Date(now.getTime() + 30 * day).toISOString().slice(0, 10).replaceAll("-", "");
  for (let page = 1; page <= 5; page++) {
    const url = new URL("https://pncp.gov.br/api/consulta/v1/contratacoes/proposta");
    url.search = new URLSearchParams({
      dataFinal: lastDate,
      codigoModalidadeContratacao: "8",
      uf: source.uf,
      pagina: String(page),
      tamanhoPagina: "100"
    }).toString();
    const response = await getSource(fetcher, url);
    if (response.status === 204 && page === 1) return { items, complete: true };
    const payload = await readJson(response);
    if (!Array.isArray(payload?.data) || !Number.isInteger(payload.totalPaginas) || payload.totalPaginas < 0 || !payload.data.length && payload.totalPaginas >= page) throw new TypeError("Invalid procurement page");
    for (const row of payload.data) items.push(procurementItem(row, now, source.uf));
    if (page >= payload.totalPaginas) return { items, complete: true };
  }
  return { items, complete: false };
}
async function partnerFeed(source, fetcher, now) {
  const payload = await readJson(await getSource(fetcher, source.endpoint, source.token));
  const observed = date(payload?.observed_at);
  if (payload?.version !== 1 || typeof payload.complete !== "boolean" || !Array.isArray(payload.items) || !observed || observed.length === 10 || Date.parse(observed) > now.getTime() + 6e4 || now.getTime() - Date.parse(observed) > day || payload.items.length > maximumRows) {
    throw new TypeError("Invalid or stale authorized feed");
  }
  return { items: payload.items, complete: payload.complete && radarDay(new Date(observed)) === radarDay(now), checkedAt: observed };
}
export function radarSources(env) {
  const configs = JSON.parse(env.PRAXIS_RADAR_SOURCES || "[]");
  if (!Array.isArray(configs) || configs.length > 12) throw new TypeError("Invalid radar sources");
  const output = states.map((uf) => ({ id: "pncp-" + uf.toLowerCase(), label: "PNCP · " + uf, uf, kind: "pncp" }));
  for (const value of configs) {
    if (!boardName.test(value?.id || "") || !plain(value.label, 85) || value.label.length > 85 || output.some((source) => source.id === value.id)) throw new TypeError("Invalid radar source");
    const { id, label, kind } = value;
    const token = /^[A-Z][A-Z0-9_]{2,63}$/.test(value.tokenBinding || "") && env[value.tokenBinding];
    if (["greenhouse", "lever"].includes(kind) && boardName.test(value.board || "")) {
      output.push({
        id,
        label,
        kind,
        board: value.board,
        hosts: kind === "greenhouse" ? ["job-boards.greenhouse.io", "boards.greenhouse.io"] : ["jobs.lever.co"]
      });
    } else if (kind === "gupy" && boardName.test(value.board || "") && /^\d{1,12}$/.test(value.careerPage || "") && typeof token === "string" && token.length) {
      output.push({ id, label, kind, board: value.board, careerPage: String(value.careerPage), token, hosts: [value.board + ".gupy.io"] });
    } else if (kind === "partner" && typeof token === "string" && token.length && Array.isArray(value.hosts) && value.hosts.length > 0 && value.hosts.length <= 12) {
      const endpoint = safeUrl(value.endpoint);
      if (/(?:^|\.)(?:indeed\.com|infojobs\.com\.br)$/.test(endpoint.hostname)) {
        throw new TypeError("Use the authorized feed endpoint, not the job portal");
      }
      const hosts = value.hosts.map((host) => {
        if (typeof host !== "string" || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) throw new TypeError("Invalid listing host");
        return host;
      });
      output.push({ id, label, kind, endpoint, token, hosts });
    } else {
      throw new TypeError("Invalid or unconfigured radar source");
    }
  }
  return output;
}
export async function collectRadarSource(source, now, fetcher = fetch) {
  const adapters = {
    pncp: procurementFeed,
    partner: partnerFeed,
    gupy: gupyFeed,
    greenhouse: employerFeed,
    lever: employerFeed
  };
  const result = await adapters[source.kind](source, fetcher, now);
  const ids = /* @__PURE__ */ new Set();
  const items = [];
  let complete = result.complete;
  for (const raw of result.items) {
    const item = await normalize(raw, source, now);
    if (ids.has(item.external_id)) throw new TypeError("Duplicate source listing");
    ids.add(item.external_id);
    if (item.unknown && source.kind === "partner" && raw.status === "unknown") complete = false;
    items.push(item);
  }
  return { items, complete, checkedAt: result.checkedAt || now.toISOString() };
}
