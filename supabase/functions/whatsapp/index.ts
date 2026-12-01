// ECO · ligação do app com o WhatsApp (WhatsMCP), sem a chave ficar no aparelho.
// O app chama esta função com o login do Jarvis; ela fala com https://api.whatsmcp.com/mcp usando o segredo WHATSMCP_KEY.
// Regras fixas: só leitura + envio para o número central do Adriano (5511971648120).
// Mensagem para outros números (prospecção do Cometa) fica para depois, com regras próprias.
import { createClient } from "npm:@supabase/supabase-js@2";

const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })();
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const URL_MCP = "https://api.whatsmcp.com/mcp";
const NUMERO_ADRIANO = "5511971648120";
const LIMITE_DIA = Number(Deno.env.get("LIMITE_ZAP_DIA") || "1500");
const LEITURA = ["wa_list_accounts", "wa_get_plan", "wa_list_chats", "wa_get_chat", "wa_list_messages", "wa_get_message"];

function sabado() { const sp = new Date(Date.now() - 3 * 3600e3); const d = sp.getUTCDay(), h = sp.getUTCHours(); return (d === 5 && h >= 15) || (d === 6 && h < 20); }
const soDig = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/* ---------- conversa MCP (HTTP) ---------- */
async function lerResposta(r: Response) {
  const tipo = r.headers.get("content-type") || "";
  const txt = await r.text();
  if (tipo.includes("text/event-stream")) {
    const linhas = txt.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter(Boolean);
    for (let i = linhas.length - 1; i >= 0; i--) { try { const j = JSON.parse(linhas[i]); if (j.result || j.error) return j; } catch { /* segue */ } }
    return {};
  }
  try { return JSON.parse(txt); } catch { return {}; }
}
async function chamarMCP(ferramenta: string, args: Record<string, unknown>) {
  const chave = (Deno.env.get("WHATSMCP_KEY") || "").replace(/^\s*(valor:|value:)?\s*(bearer\s+)?["']?/i, "").replace(/["']?\s*$/, "") || undefined;
  if (!chave) return { code: "capability_disabled", message: "falta a chave do WhatsApp (segredo WHATSMCP_KEY) no servidor" };
  const base: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: "Bearer " + chave };
  const ini = await fetch(URL_MCP, { method: "POST", headers: base, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "jarvis-agk", version: "1" } } }) });
  if (ini.status === 401 || ini.status === 403) return { code: "needs_reauth", message: "a chave do WhatsApp foi recusada" };
  const sessao = ini.headers.get("mcp-session-id");
  await lerResposta(ini);
  const h = { ...base, ...(sessao ? { "Mcp-Session-Id": sessao } : {}) };
  await fetch(URL_MCP, { method: "POST", headers: h, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).then((r) => r.text()).catch(() => "");
  const r = await fetch(URL_MCP, { method: "POST", headers: h, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: ferramenta, arguments: args } }) });
  const j: any = await lerResposta(r);
  if (j.error) return { code: "tool_error", message: String(j.error.message || "erro").slice(0, 300) };
  const res = j.result || {};
  let payload: unknown = res.structuredContent;
  if (payload === undefined) { const t = (res.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n"); try { payload = JSON.parse(t); } catch { payload = t; } }
  if (res.isError) return { code: "tool_error", message: String(typeof payload === "string" ? payload : JSON.stringify(payload)).slice(0, 300) };
  return { payload };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp({ erro: "método não permitido" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, servicoKey());
  let corpo: { tool?: string; args?: any } = {};
  try { corpo = await req.json(); } catch { return resp({ code: "tool_error", message: "pedido inválido" }, 400); }
  const tool = String(corpo.tool || ""), args = (corpo.args && typeof corpo.args === "object") ? corpo.args : {};
  // quem chama: o app (login do Jarvis) ou os robôs do servidor (token x-robo)
  let dono = "";
  const robo = req.headers.get("x-robo");
  if (robo) {
    const { data: tk } = await sb.from("robo_token").select("token").eq("id", 1).maybeSingle();
    if (!tk?.token || robo !== tk.token) return resp({ code: "auth", message: "proibido" }, 403);
    const { data: us } = await sb.auth.admin.listUsers({ perPage: 10 }); dono = us?.users?.[0]?.id || "";
  } else {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return resp({ code: "auth", message: "faça login no Jarvis" }, 401);
    dono = u.user.id;
  }
  // só estas ferramentas
  if (!LEITURA.includes(tool) && tool !== "wa_send_message") return resp({ code: "tool_error", message: "essa ação do WhatsApp não é liberada no app" });
  if (tool === "wa_send_message") {
    const para = soDig(args.to);
    if (para !== NUMERO_ADRIANO) return resp({ code: "tool_error", message: "por segurança o Jarvis só manda mensagem para o seu número central" });
    if (sabado()) return resp({ code: "tool_error", message: "de sexta 15h a sábado 20h nada é enviado" });
    const texto = String(args.text ?? args.message ?? "").trim();
    if (!texto || texto.length > 4000) return resp({ code: "tool_error", message: "mensagem vazia ou grande demais" });
    args.to = NUMERO_ADRIANO;
  }
  const { data: usados } = await sb.rpc("usar_limite", { p_dono: dono, p_nome: "whatsapp", p_max: LIMITE_DIA });
  if (usados === -1) return resp({ code: "rate_limited", message: "limite de segurança de chamadas ao WhatsApp por dia atingido" }, 429);
  try { return resp(await chamarMCP(tool, args)); }
  catch (e) { return resp({ code: "server_unavailable", message: String((e as Error).message || e).slice(0, 200) }); }
});
