// AGENTE GOOGLE MEU NEGÓCIO — parte 1: "saúde" do perfil de qualquer empresa pelo Google Maps (Places API New).
// Só LÊ dados públicos. Nada é publicado ou alterado.
import { CapacitorHttp } from "@capacitor/core";
import { lerChave } from "./cofre.js";
import { ehAndroid } from "./plataforma.js";
import { registrar } from "./registro.js";
import { sb, logado } from "./sincronia.js";

const URL_BUSCA = "https://places.googleapis.com/v1/places:searchText";
const CAMPOS = [
  "places.id", "places.displayName", "places.formattedAddress", "places.googleMapsUri", "places.primaryTypeDisplayName",
  "places.businessStatus", "places.rating", "places.userRatingCount", "places.regularOpeningHours", "places.websiteUri",
  "places.nationalPhoneNumber", "places.photos", "places.editorialSummary", "places.reviews", "places.location",
].join(",");

async function postar(url, corpo, cabecalhos) {
  if (ehAndroid()) {
    const r = await CapacitorHttp.post({ url, headers: { "Content-Type": "application/json", ...cabecalhos }, data: corpo });
    const data = typeof r.data === "string" ? JSON.parse(r.data || "{}") : r.data;
    return { ok: r.status >= 200 && r.status < 300, status: r.status, data };
  }
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...cabecalhos }, body: JSON.stringify(corpo) });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

function erro(code, msg) { const e = new Error(msg); e.code = code; return e; }

/** Procura empresas no Google Maps pelo nome (e cidade, se tiver).
 *  Com login: a busca passa pelo servidor (função "places" no Supabase) e a chave do Google NUNCA fica no aparelho.
 *  Sem login: usa a chave colada no aparelho (modo antigo). */
export async function buscarEmpresas(texto, max = 5) {
  if (logado()) {
    let r;
    try { r = await sb.functions.invoke("places", { body: { texto: String(texto), max } }); } catch (e) { throw erro("sem_internet", "Sem internet para falar com o Google"); }
    if (r.error) {
      let m = r.error.message || "falhou";
      try { const c = r.error.context && (await r.error.context.json()); if (c && (c.erro || (c.error && c.error.message))) m = c.erro || c.error.message; } catch (x) {}
      registrar("google", "Places (servidor): " + m, null);
      if (/falta a chave/i.test(m)) throw erro("sem_chave_google", "Falta colocar a chave do Google Maps no servidor (Supabase → Edge Functions → Secrets → GOOGLE_MAPS_KEY).");
      if (/billing/i.test(m)) throw erro("google_cobranca", "O Google pede uma conta de faturamento ativa no projeto.");
      throw erro("google", m);
    }
    return ((r.data && r.data.places) || []).map(resumir);
  }
  const chave = await lerChave("google_maps");
  if (!chave) throw erro("sem_chave_google", "Falta colar a chave do Google Maps em Ajustes → Conexões do Google");
  let r;
  try { r = await postar(URL_BUSCA, { textQuery: String(texto), languageCode: "pt-BR", regionCode: "BR", maxResultCount: Math.min(10, max) }, { "X-Goog-Api-Key": chave, "X-Goog-FieldMask": CAMPOS }); }
  catch (e) { throw erro("sem_internet", "Sem internet para falar com o Google"); }
  if (!r.ok) {
    const m = (r.data && r.data.error && r.data.error.message) || "erro " + r.status;
    registrar("google", "Places: " + m, r.data);
    if (/billing/i.test(m)) throw erro("google_cobranca", "O Google pede uma conta de faturamento ativa no projeto (Google Cloud → Faturamento).");
    if (/not been used|disabled|not enabled/i.test(m)) throw erro("google_api_desligada", "A Places API (New) não está ligada no projeto do Google Cloud.");
    if (r.status === 400 || r.status === 403) throw erro("google_chave", "O Google recusou a chave: " + m);
    throw erro("google_" + r.status, m);
  }
  return (r.data.places || []).map(resumir);
}

function resumir(p) {
  const horas = p.regularOpeningHours && p.regularOpeningHours.weekdayDescriptions;
  return {
    nome: p.displayName && p.displayName.text, endereco: p.formattedAddress, link: p.googleMapsUri, lat: p.location ? p.location.latitude : null, lng: p.location ? p.location.longitude : null,
    categoria: p.primaryTypeDisplayName && p.primaryTypeDisplayName.text, situacao: p.businessStatus,
    nota: p.rating ?? null, avaliacoes: p.userRatingCount ?? 0, site: p.websiteUri || null, telefone: p.nationalPhoneNumber || null,
    horarios: horas || null, fotos: (p.photos || []).length, descricao: (p.editorialSummary && p.editorialSummary.text) || null,
    ultimasAvaliacoes: (p.reviews || []).slice(0, 5).map((v) => ({ nota: v.rating, quando: v.relativePublishTimeDescription, texto: ((v.text && v.text.text) || "").slice(0, 280) })),
  };
}

/** Nota de 0 a 100 + o que falta arrumar, em português simples. */
export function avaliarSaude(e) {
  const itens = [];
  const item = (ok, peso, bom, ruim) => itens.push({ ok, peso, texto: ok ? bom : ruim });
  item(e.situacao === "OPERATIONAL", 15, "Perfil aberto e funcionando", "O Google mostra a empresa como fechada ou suspensa");
  item(!!e.telefone, 10, "Tem telefone", "Falta telefone no perfil");
  item(!!e.site, 10, "Tem site", "Falta site no perfil");
  item(!!e.horarios, 10, "Tem horário de funcionamento", "Falta horário de funcionamento");
  item(e.fotos >= 10, 10, "Tem bastante foto (" + e.fotos + "+)", "Poucas fotos (" + e.fotos + "). O ideal é ter mais de 10");
  item(!!e.descricao, 5, "Tem descrição", "Falta uma descrição da empresa");
  item(e.nota != null && e.nota >= 4.5, 20, "Nota boa (" + e.nota + ")", e.nota == null ? "Ainda não tem nota" : "Nota " + e.nota + ": abaixo de 4,5 perde clientes");
  item(e.avaliacoes >= 50, 20, e.avaliacoes + " avaliações", "Só " + e.avaliacoes + " avaliações. Meta: passar de 50");
  const nota = itens.reduce((s, i) => s + (i.ok ? i.peso : 0), 0);
  const negativas = (e.ultimasAvaliacoes || []).filter((v) => v.nota && v.nota <= 3).length;
  return { nota, itens, negativasRecentes: negativas };
}

/** Atalho usado pelo Jarvis e pela tela do time. */
export async function saudeDoPerfil(texto) {
  const lista = await buscarEmpresas(texto, 3);
  if (!lista.length) return { achou: false, msg: "Não achei essa empresa no Google Maps. Tente com o nome e a cidade." };
  const e = lista[0];
  return { achou: true, empresa: e, saude: avaliarSaude(e), outras: lista.slice(1).map((x) => x.nome + " — " + x.endereco) };
}

/* ---------- clientes: a mesma conta do Jarvis do artefato ----------
   O robô "agk-central" (GitHub) já lê o Perfil da Empresa de cada cliente pela conta maistempodigital
   (API oficial do Google Business Profile, grátis) 3 vezes por dia e grava dados/painel.json. O app só lê. */
const CENTRAL = "https://raw.githubusercontent.com/maistempodigital-svg/agk-central/main/dados/painel.json";
async function pegar(url) {
  if (ehAndroid()) { const r = await CapacitorHttp.get({ url, headers: { "Cache-Control": "no-cache" } }); if (r.status !== 200) throw new Error("erro " + r.status); return typeof r.data === "string" ? JSON.parse(r.data) : r.data; }
  const r = await fetch(url + "?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error("erro " + r.status); return r.json();
}
export async function clientesGoogle() {
  // 1º: cópia no banco do Jarvis (feita pelo robô, só a sua conta lê)
  if (logado()) { try { const { data } = await sb.from("docs").select("dados").eq("caminho", "google/estado").maybeSingle(); if (data && data.dados && data.dados.clientes) return data.dados; } catch (e) {} }
  try { const d = await pegar(CENTRAL); try { localStorage.setItem("jmGoogleCentral", JSON.stringify(d)); } catch (e) {} return d; }
  catch (e) {
    registrar("google", "não li os dados do robô: " + e.message, e);
    try { const d = JSON.parse(localStorage.getItem("jmGoogleCentral") || "null"); if (d) return { ...d, doCache: true }; } catch (x) {}
    throw new Error("Não consegui ler os dados do Google agora (sem internet?).");
  }
}
export function resumoCliente(c) {
  const s = c.saude || {};
  return {
    nome: c.nome, ativo: c.ativo, nota: c.media, avaliacoes: c.total, novas30dias: c.novas_30d, saude: s.geral ?? null,
    areas: (s.areas || []).map((a) => a.nome + ": " + (a.nota == null ? "sem dado" : a.nota)),
    problemas: (s.checks || []).filter((k) => !k.ok).map((k) => k.titulo + (k.acao ? " → " + k.acao : "")),
    semResposta: (c.sem_resposta || []).length, fotos: c.fotos && c.fotos.total, postsRecentes: (c.posts || []).length, erro: c.erro,
  };
}

/** Ferramentas que o Jarvis (Claude) pode usar sozinho. */
export const ferramentasClientesGoogle = [
  {
    name: "google_clientes",
    description: "Agente Google Meu Negócio: lê o Perfil da Empresa no Google de TODOS os clientes da AGK (dados reais coletados pelo robô 3x por dia): nota, nº de avaliações, avaliações sem resposta, saúde 0-100 por área e o que falta arrumar. Só leitura. Use para qualquer pergunta sobre o Google dos clientes.",
    inputSchema: { type: "object", properties: { cliente: { type: "string", description: "Opcional: parte do nome do cliente" } } },
    execute: async ({ cliente } = {}) => {
      const d = await clientesGoogle();
      let l = d.clientes || []; if (cliente) { const q = String(cliente).toLowerCase(); l = l.filter((c) => (c.nome || "").toLowerCase().includes(q) || c.chave === q); }
      return { atualizado: d.atualizado, clientes: l.map(resumoCliente) };
    },
  },
];
export const ferramentasGoogle = [
  {
    name: "google_saude_perfil",
    description: "Agente Google Meu Negócio: busca uma empresa no Google Maps pelo nome e cidade e devolve a saúde do perfil (nota 0-100, o que falta: fotos, horário, site, telefone, avaliações, nota) e as últimas avaliações. Só leitura. Use quando o Adriano pedir para ver/analisar o Google de uma empresa ou cliente.",
    inputSchema: { type: "object", properties: { empresa: { type: "string", description: "Nome da empresa e, se souber, a cidade/bairro" } }, required: ["empresa"] },
    execute: async ({ empresa }) => saudeDoPerfil(empresa),
  },
];
