// GASTOS: conta o que o Jarvis usa das APIs pagas e mostra em Ajustes → Gastos.
//  - Claude: tokens de cada chamada (entrada, saída, cache) × preço do modelo.
//  - Voz: letras faladas por serviço (Microsoft é grátis; Google tem cota grátis; ElevenLabs depende do plano).
// Cada aparelho grava o seu total do mês em "gastos/AAAA-MM__aparelho" (vai para a nuvem com login),
// e a tela soma todos. Os preços ficam editáveis (mudam com o tempo).
import { db } from "./db.js";
import { config, mudarConfig } from "./config.js";
import { nomePlataforma } from "./plataforma.js";
import { registrar } from "./registro.js";

/** Preços em dólar por 1 milhão (tokens do Claude / letras de voz). Editáveis em Ajustes → Gastos. */
export const PRECOS_PADRAO = {
  "claude-sonnet-5-5": { nome: "Claude Sonnet 5.5 (completo)", entrada: 2, saida: 10, cacheEscrita: 2.5, cacheLeitura: 0.1 },
  "claude-haiku-5-5": { nome: "Claude Haiku 5.5 (rápido)", entrada: 0.1, saida: 0.5, cacheEscrita: 0.125, cacheLeitura: 0.01, longoAcima: 100000, longoVezes: 5 },
  google: { nome: "Google Chirp 3 HD", gratisMes: 1000000, porMilhao: 30 },
  eleven: { nome: "ElevenLabs", planoMes: 0 },
};
export function precos() {
  const p = config().precos || {};
  const out = {};
  for (const [k, v] of Object.entries(PRECOS_PADRAO)) out[k] = { ...v, ...(p[k] || {}) };
  for (const [k, v] of Object.entries(p)) if (!out[k]) out[k] = v;
  return out;
}
export function mudarPreco(chave, campo, valor) {
  const p = { ...(config().precos || {}) };
  p[chave] = { ...(p[chave] || {}), [campo]: Number(valor) || 0 };
  mudarConfig({ precos: p });
}

const mesDe = (d = new Date()) => { const sp = new Date(d.getTime() - 3 * 3600e3); return sp.toISOString().slice(0, 7); };
export const mesAtual = () => mesDe();
export const mesPassado = () => { const [a, m] = mesAtual().split("-").map(Number); return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`; };

function idAparelho() {
  try {
    let id = localStorage.getItem("jmAparelhoId");
    if (!id) { id = nomePlataforma() + "-" + Math.random().toString(36).slice(2, 8); localStorage.setItem("jmAparelhoId", id); }
    return id;
  } catch (e) { return nomePlataforma(); }
}
const caminho = (mes) => "gastos/" + mes + "__" + idAparelho();

/* ---------- contagem (em memória, gravada a cada poucos segundos) ---------- */
let atual = null, mesDoAtual = "", timer = null;
async function carregar() {
  const mes = mesAtual();
  if (atual && mesDoAtual === mes) return atual;
  if (atual && mesDoAtual !== mes) await gravarAgora();
  mesDoAtual = mes;
  try { const s = await db.doc(caminho(mes)).get(); atual = s.exists ? s.data() : null; } catch (e) { atual = null; }
  if (!atual) atual = { mes, aparelho: idAparelho(), onde: nomePlataforma(), claude: {}, voz: {} };
  atual.claude = atual.claude || {}; atual.voz = atual.voz || {};
  return atual;
}
async function gravarAgora() {
  clearTimeout(timer); timer = null;
  if (!atual) return;
  try { await db.doc(caminho(mesDoAtual)).set({ ...atual, atualizado: new Date().toISOString() }); }
  catch (e) { registrar("gastos", "não gravou os gastos: " + (e.message || e), e); }
}
const agendar = () => { if (!timer) timer = setTimeout(gravarAgora, 4000); };
try { document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") gravarAgora(); }); } catch (e) {}

/** Custo em dólar de uma chamada do Claude. */
export function custoClaude(modelo, u) {
  const p = precos()[modelo] || precos()["claude-sonnet-5-5"];
  const ent = +u.input_tokens || 0, sai = +u.output_tokens || 0, ce = +u.cache_creation_input_tokens || 0, cl = +u.cache_read_input_tokens || 0;
  const vezes = p.longoAcima && ent + ce + cl > p.longoAcima ? p.longoVezes || 1 : 1;
  return ((ent * p.entrada + sai * p.saida + ce * p.cacheEscrita + cl * p.cacheLeitura) / 1e6) * vezes;
}

/** Chamado pelo cérebro depois de cada resposta do Claude. */
export async function contarClaude(modelo, usage) {
  if (!usage) return;
  try {
    const g = await carregar();
    const m = (g.claude[modelo] = g.claude[modelo] || { chamadas: 0, entrada: 0, saida: 0, cacheEscrita: 0, cacheLeitura: 0, usd: 0 });
    m.chamadas += 1;
    m.entrada += +usage.input_tokens || 0; m.saida += +usage.output_tokens || 0;
    m.cacheEscrita += +usage.cache_creation_input_tokens || 0; m.cacheLeitura += +usage.cache_read_input_tokens || 0;
    m.usd = +(m.usd + custoClaude(modelo, usage)).toFixed(6);
    agendar(); conferirTeto();
  } catch (e) {}
}

/** Chamado pela voz: quantas letras cada serviço falou. */
export async function contarVoz(servico, letras) {
  if (!letras) return;
  try {
    const g = await carregar();
    const v = (g.voz[servico] = g.voz[servico] || { letras: 0, falas: 0 });
    v.letras += letras; v.falas += 1;
    agendar(); conferirTeto();
  } catch (e) {}
}

/* ---------- resumo (soma de todos os aparelhos) ---------- */
export async function resumo(mes) {
  await gravarAgora();
  const r = { mes, claude: {}, voz: {}, aparelhos: [] };
  let docs = [];
  try { docs = (await db.collection("gastos").get()).docs.filter((d) => d.id.startsWith(mes + "__")); } catch (e) {}
  for (const d of docs) {
    const g = d.data() || {}; r.aparelhos.push(g.onde || d.id.split("__")[1]);
    for (const [mod, m] of Object.entries(g.claude || {})) {
      const t = (r.claude[mod] = r.claude[mod] || { chamadas: 0, entrada: 0, saida: 0, cacheEscrita: 0, cacheLeitura: 0, usd: 0 });
      for (const k of Object.keys(t)) t[k] += +m[k] || 0;
    }
    for (const [s, v] of Object.entries(g.voz || {})) { const t = (r.voz[s] = r.voz[s] || { letras: 0, falas: 0 }); t.letras += +v.letras || 0; t.falas += +v.falas || 0; }
  }
  const P = precos();
  r.usdClaude = Object.values(r.claude).reduce((s, m) => s + m.usd, 0);
  const g = (r.voz.google && r.voz.google.letras) || 0;
  r.usdGoogle = (Math.max(0, g - P.google.gratisMes) / 1e6) * P.google.porMilhao;
  r.usdEleven = +P.eleven.planoMes || 0;
  r.usdTotal = r.usdClaude + r.usdGoogle + r.usdEleven;
  return r;
}

/* ---------- cotação do dólar (busca 1 vez por dia; dá para escrever à mão) ---------- */
export function cotacao() { return Number(config().cotacao) || 5.4; }
export async function atualizarCotacao() {
  try {
    const ult = Number(localStorage.getItem("jmCotacaoQuando") || 0);
    if (config().cotacaoManual || Date.now() - ult < 12 * 3600e3) return cotacao();
    const r = await fetch("https://economia.awesomeapi.com.br/json/last/USD-BRL");
    const j = await r.json(); const v = Number(j && j.USDBRL && j.USDBRL.bid);
    if (v > 1 && v < 20) { mudarConfig({ cotacao: +v.toFixed(2) }); localStorage.setItem("jmCotacaoQuando", String(Date.now())); }
  } catch (e) {}
  return cotacao();
}

/* ---------- teto do mês: avisa 1 vez por dia se passar ---------- */
let conferindo = false;
async function conferirTeto() {
  const teto = Number(config().tetoMensal) || 0;
  if (!teto || conferindo) return;
  const hoje = new Date().toISOString().slice(0, 10);
  try { if (localStorage.getItem("jmTetoAvisado") === hoje) return; } catch (e) {}
  conferindo = true;
  try {
    const r = await resumo(mesAtual()); const reais = r.usdTotal * cotacao();
    if (reais >= teto) {
      try { localStorage.setItem("jmTetoAvisado", hoje); } catch (e) {}
      const msg = `Atenção: os gastos do mês já estão em R$ ${reais.toFixed(2).replace(".", ",")} (seu teto é R$ ${teto.toFixed(2).replace(".", ",")}). Veja Ajustes → Gastos.`;
      registrar("gastos", msg);
      try { window.toast && window.toast(msg, true); } catch (e) {}
    }
  } catch (e) {} finally { conferindo = false; }
}
