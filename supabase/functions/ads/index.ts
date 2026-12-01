// VEGA · ponte do Google Ads (script dentro de cada conta) com o Jarvis.
// O script "Jarvis AGK" roda de hora em hora em cada conta do Google Ads e chama esta função:
//   numeros  → grava os números dos últimos 90 dias em googleads/<conta>
//   pedidos  → devolve as campanhas que o Adriano APROVOU no app para esta conta
//   resultado→ marca o pedido como criado (sempre PAUSADA) ou com erro
// Cada conta tem a sua senha (token = HMAC do número da conta com o segredo do servidor).
import { createClient } from "npm:@supabase/supabase-js@2";

const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })();
const sb = createClient(Deno.env.get("SUPABASE_URL")!, servicoKey());
const resp = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json" } });
const agora = () => new Date().toISOString();

let DONO = "";
async function dono() { if (DONO) return DONO; const { data } = await sb.auth.admin.listUsers({ perPage: 10 }); const us = data?.users || []; if (us.length !== 1) throw new Error("esperava 1 conta"); return (DONO = us[0].id); }
async function ler(c: string) { const { data } = await sb.from("docs").select("dados").eq("dono", await dono()).eq("caminho", c).maybeSingle(); return data?.dados ?? null; }
async function salvar(c: string, d: unknown) { const { error } = await sb.from("docs").upsert({ dono: await dono(), caminho: c, dados: d }, { onConflict: "dono,caminho" }); if (error) throw error; }

async function tokenDaConta(conta: string) {
  const { data } = await sb.from("segredos_servidor").select("valor").eq("nome", "ads").maybeSingle();
  if (!data?.valor) return "";
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(data.valor), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(conta)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function igual(a: string, b: string) { if (!a || a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

Deno.serve(async (req) => {
  if (req.method !== "POST") return resp({ erro: "use POST" }, 405);
  let b: any; try { b = await req.json(); } catch { return resp({ erro: "JSON inválido" }, 400); }
  const conta = String(b.conta || "").replace(/\D/g, "");
  if (conta.length !== 10 || !igual(String(b.token || ""), await tokenDaConta(conta))) return resp({ erro: "não autorizado" }, 401);
  const { data: usados } = await sb.rpc("usar_limite", { p_dono: await dono(), p_nome: "ads:" + conta, p_max: 500 });
  if (usados === -1) return resp({ erro: "limite diário" }, 429);

  if (b.acao === "numeros") {
    const linhas = Array.isArray(b.linhas) ? b.linhas.slice(0, 5000) : [];
    const total = (dias: number) => { const ini = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10); const t = { gasto: 0, cliques: 0, impressoes: 0, conversoes: 0 }; for (const l of linhas) if (l[3] === "TOTAL" && l[0] >= ini) { t.gasto += +l[4] || 0; t.cliques += +l[5] || 0; t.impressoes += +l[6] || 0; t.conversoes += +l[7] || 0; } t.gasto = Math.round(t.gasto * 100) / 100; return t; };
    const conv: Record<string, number> = {}; const ini30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    for (const l of linhas) if (l[3] !== "TOTAL" && l[3] !== "CONTA" && l[0] >= ini30) conv[l[3]] = (conv[l[3]] || 0) + (+l[7] || 0);
    await salvar("googleads/" + conta, { conta, nome: String(b.nome || "").slice(0, 80), atualizado: agora(), hoje: total(1), dias7: total(7), dias30: total(30), conversoes_30d_por_tipo: conv, campanhas: Array.isArray(b.campanhas) ? b.campanhas.slice(0, 100) : [], linhas });
    return resp({ ok: true });
  }

  if (b.acao === "pedidos") {
    const { data } = await sb.from("docs").select("caminho,dados").eq("dono", await dono()).eq("colecao", "gads_pedidos").limit(50);
    const meus = (data || []).filter((d: any) => String(d.dados?.conta || "").replace(/\D/g, "") === conta && d.dados?.status === "aprovado").map((d: any) => ({ id: d.caminho.split("/")[1], ...d.dados }));
    for (const p of meus) await salvar("gads_pedidos/" + p.id, { ...p, id: undefined, status: "criando", pego_em: agora() });
    return resp({ pedidos: meus });
  }

  if (b.acao === "resultado") {
    const id = String(b.id || "").replace(/[^A-Za-z0-9_-]/g, ""); const atual = await ler("gads_pedidos/" + id);
    if (!atual || String(atual.conta).replace(/\D/g, "") !== conta) return resp({ erro: "pedido não encontrado" }, 404);
    await salvar("gads_pedidos/" + id, { ...atual, status: b.ok ? "criada_pausada" : "erro", campanha: b.campanha || null, erro: b.ok ? null : String(b.erro || "erro").slice(0, 500), feito_em: agora() });
    await salvar("avisos/" + Date.now() + Math.floor(Math.random() * 1000), { titulo: b.ok ? "Campanha do Google criada (pausada)" : "Campanha do Google deu erro", texto: (atual.nome || "Campanha") + (b.ok ? " foi criada PAUSADA. Confira e ative quando quiser." : ": " + String(b.erro || "").slice(0, 200)), tipo: b.ok ? "info" : "erro", lido: false, criado: agora() });
    return resp({ ok: true });
  }
  return resp({ erro: "ação desconhecida" }, 400);
});
