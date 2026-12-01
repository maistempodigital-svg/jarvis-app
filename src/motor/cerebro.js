// Cérebro do Jarvis: conversa com a API do Claude usando a chave guardada no cofre.
// Faz o "vai e volta" das ferramentas: o Claude pede uma ferramenta, o Jarvis executa e devolve o resultado.
import { lerChave } from "./cofre.js";
import { config } from "./config.js";
import { ferramentasGoogle, ferramentasClientesGoogle } from "./google.js";
import { ferramentasGoogleAds } from "./googleads.js";
import { textoParaJarvis } from "./empresa.js";
import { logado } from "./sincronia.js";
import { contarClaude } from "./gastos.js";

const API = "https://api.anthropic.com/v1/messages";
/** Últimos tempos de resposta do Claude (para achar demora). window.JARVIS_TEMPOS no console. */
export const tempos = [];
try { window.JARVIS_TEMPOS = tempos; } catch (e) {}

function erro(code, message) { const e = new Error(message); e.code = code; return e; }

async function chamar(corpo, chave) {
  let r;
  try {
    r = await fetch(API, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": chave,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(corpo),
    });
  } catch (e) { throw erro("sem_internet", "Sem internet para falar com o Claude"); }
  const j = await r.json().catch(() => ({}));
  if (r.ok) return j;
  const msg = (j.error && j.error.message) || "erro " + r.status;
  if (r.status === 401) throw erro("chave_invalida", "A chave do Claude está errada ou foi desativada (Ajustes → Motor do Jarvis)");
  if (r.status === 429) throw erro("rate_limited", msg);
  if (r.status === 529 || r.status >= 500) throw erro("claude_ocupado", "O Claude está ocupado agora");
  if (/credit|billing|balance/i.test(msg)) throw erro("sem_credito", "Acabou o crédito da API do Claude");
  throw erro("api_" + r.status, msg);
}

/** Mesmo formato do "sample" do painel: sample(mensagens, { tools, modelTier, system }) → { text } */
export async function sample(mensagens, opcoes = {}) {
  const chave = await lerChave("anthropic");
  if (!chave) throw erro("sem_chave", "Falta colar a chave do Claude em Ajustes → Motor do Jarvis");
  const cfg = config();
  const modelo = opcoes.modelTier === "quick" ? cfg.modeloRapido : cfg.modeloCompleto;
  const ferramentas = (opcoes.tools || []).filter((t) => t && t.name);
  // ferramentas do próprio app (agentes): entram quando a conexão delas existe
  if (opcoes.modelTier !== "quick") for (const t of ferramentasClientesGoogle) if (!ferramentas.some((x) => x.name === t.name)) ferramentas.push(t);
  if (opcoes.modelTier !== "quick" && logado()) for (const t of ferramentasGoogleAds) if (!ferramentas.some((x) => x.name === t.name)) ferramentas.push(t);
  if (opcoes.modelTier !== "quick" && (logado() || (await lerChave("google_maps")))) for (const t of ferramentasGoogle) if (!ferramentas.some((x) => x.name === t.name)) ferramentas.push(t);
  const defs = ferramentas.map((t) => ({ name: t.name, description: String(t.description || "").slice(0, 1024), input_schema: t.inputSchema || t.input_schema || { type: "object", properties: {} } }));
  const msgs = mensagens.map((m) => ({ role: m.role, content: m.content }));
  const baseEmpresa = opcoes.modelTier !== "quick" ? await textoParaJarvis() : "";
  let texto = "";
  for (let volta = 0; volta < 10; volta++) {
    const corpo = { model: modelo, max_tokens: opcoes.maxTokens || 1500, messages: msgs };
    const sistema = [opcoes.system, opcoes.modelTier !== "quick" ? baseEmpresa : ""].filter(Boolean).join("\n\n");
    /* cache: o texto fixo (sistema + ferramentas) fica guardado no Claude por alguns minutos → resposta mais rápida e mais barata */
    if (sistema) corpo.system = [{ type: "text", text: sistema, cache_control: { type: "ephemeral" } }];
    if (defs.length) corpo.tools = defs.map((d, i) => (i === defs.length - 1 ? { ...d, cache_control: { type: "ephemeral" } } : d));
    const t0 = Date.now();
    const r = await chamar(corpo, chave);
    contarClaude(modelo, r.usage);
    try { tempos.push({ quando: new Date().toISOString(), modelo, volta, ms: Date.now() - t0, entrada: r.usage && r.usage.input_tokens, cache: r.usage && r.usage.cache_read_input_tokens }); if (tempos.length > 30) tempos.shift(); } catch (e) {}
    const partes = r.content || [];
    texto = partes.filter((p) => p.type === "text").map((p) => p.text).join("\n").trim();
    const usos = partes.filter((p) => p.type === "tool_use");
    if (r.stop_reason !== "tool_use" || !usos.length) return { text: texto, model: r.model, usage: r.usage };
    msgs.push({ role: "assistant", content: partes });
    const resultados = [];
    for (const u of usos) {
      const f = ferramentas.find((t) => t.name === u.name);
      let saida, falhou = false;
      try {
        if (!f || typeof f.execute !== "function") throw new Error("ferramenta não existe neste app");
        saida = await f.execute(u.input || {});
      } catch (e) { falhou = true; saida = { ok: false, motivo: (e && (e.message || e.code)) || "falhou" }; }
      let conteudo;
      try { conteudo = typeof saida === "string" ? saida : JSON.stringify(saida ?? null); } catch (e) { conteudo = String(saida); }
      resultados.push({ type: "tool_result", tool_use_id: u.id, content: conteudo.slice(0, 60000), is_error: falhou });
    }
    msgs.push({ role: "user", content: resultados });
  }
  return { text: texto || "Fiz várias consultas e não cheguei numa resposta. Tenta pedir de um jeito mais direto." };
}

/** Testa a chave com uma pergunta curtinha. */
export async function testarChave() {
  const r = await sample([{ role: "user", content: "Responda só: Jarvis online." }], { modelTier: "quick", maxTokens: 20 });
  return r.text;
}
