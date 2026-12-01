// CONECTOR "JARVIS AGK" PARA O CLAUDE (servidor MCP remoto).
// O Adriano adiciona no Claude como conector personalizado: https://<projeto>.supabase.co/functions/v1/mcp
// com o cabeçalho  Authorization: Bearer <senha>  (ou ?k=<senha> no endereço). A senha fica na tabela segredos_servidor (nome "mcp").
// Com ele, o Claude (conversas e rotinas) lê os pedidos do Jarvis, lê as fichas dos clientes e devolve o trabalho pronto
// (vídeos, artes, textos) para o app, sempre para APROVAR. Nada aqui publica, ativa ou gasta.
import { createClient } from "npm:@supabase/supabase-js@2";

const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })();
const sb = createClient(Deno.env.get("SUPABASE_URL")!, servicoKey());
const BUCKET = "midias";

const LER = ["clientes", "empresas", "negocio", "pedidos", "tarefas", "videos", "redes", "sugestoes", "anuncios", "atividades", "avisos", "relatorios", "google", "meta", "agk", "config"];
const GRAVAR = ["pedidos", "tarefas", "videos", "redes", "sugestoes", "anuncios", "atividades", "avisos", "relatorios", "negocio"];
const PROIBIDO = /^(aprovad[ao]|na_fila|publicad[ao]|ativ[ao]|active|enviad[ao])$/i; // só o Adriano aprova

const agora = () => new Date().toISOString();
let DONO = "";
async function dono() { if (DONO) return DONO; const { data } = await sb.auth.admin.listUsers({ perPage: 10 }); const us = data?.users || []; if (us.length !== 1) throw new Error("esperava 1 conta"); return (DONO = us[0].id); }
const colecao = (c: string) => c.split("/")[0];
function caminhoOk(c: string) { return typeof c === "string" && /^[a-z_]+(\/[A-Za-z0-9_.:-]+){1,3}$/.test(c) && !c.includes(".."); }

/* ---------- ferramentas ---------- */
const FERRAMENTAS = [
  { name: "jarvis_resumo", description: "Visão geral do Jarvis AGK: clientes, pedidos esperando, tarefas ativas e o que está para aprovar. Use primeiro.", inputSchema: { type: "object", properties: {} } },
  { name: "jarvis_cliente", description: "Ficha completa de um cliente (ligações, ficha do negócio com nicho, cores, regras, público, Instagram) pelo id (ex.: quiroleste, anacarla, agk).", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
  { name: "jarvis_listar", description: "Lista documentos de uma coleção (ex.: pedidos, tarefas, videos, redes, clientes, negocio). Filtro opcional por status ou cliente.", inputSchema: { type: "object", properties: { colecao: { type: "string" }, status: { type: "string" }, cliente: { type: "string" }, limite: { type: "number" } }, required: ["colecao"] } },
  { name: "jarvis_ler", description: "Lê um documento pelo caminho (ex.: tarefas/abc123, negocio/gr, meta/contas).", inputSchema: { type: "object", properties: { caminho: { type: "string" } }, required: ["caminho"] } },
  { name: "jarvis_gravar", description: "Grava ou completa um documento (merge). Coleções liberadas: pedidos, tarefas, videos, redes, sugestoes, anuncios, atividades, avisos, relatorios, negocio. Nunca marque como aprovado/publicado/ativo: o Adriano aprova no app. Use status \"para_aprovar\" (vídeos), \"pendente\" (posts) ou \"feito\" (pedidos).", inputSchema: { type: "object", properties: { caminho: { type: "string" }, dados: { type: "object" } }, required: ["caminho", "dados"] } },
  { name: "jarvis_link_envio", description: "Gera um endereço para enviar um arquivo (vídeo, imagem) para a pasta do cliente. Depois envie com: curl -X PUT -H 'Content-Type: <tipo>' --data-binary @arquivo '<url_envio>'. Devolve também o link público final do arquivo.", inputSchema: { type: "object", properties: { cliente: { type: "string" }, nome_arquivo: { type: "string" } }, required: ["cliente", "nome_arquivo"] } },
  { name: "jarvis_arquivos", description: "Lista os arquivos da pasta de um cliente (vídeos e fotos que o cliente mandou, em <cliente>/entrada, e o que já foi feito).", inputSchema: { type: "object", properties: { cliente: { type: "string" }, pasta: { type: "string" } }, required: ["cliente"] } },
  { name: "jarvis_avisar", description: "Manda um aviso para o app do Adriano (aparece no celular). Use para dizer que algo ficou pronto para aprovar ou que deu erro.", inputSchema: { type: "object", properties: { titulo: { type: "string" }, texto: { type: "string" } }, required: ["titulo", "texto"] } },
];

async function listar(col: string, f: { status?: string; cliente?: string; limite?: number }) {
  const { data, error } = await sb.from("docs").select("caminho,dados,atualizado").eq("dono", await dono()).eq("colecao", col).order("atualizado", { ascending: false }).limit(Math.min(Number(f.limite) || 50, 200));
  if (error) throw error;
  return (data || []).filter((d: any) => (!f.status || d.dados?.status === f.status) && (!f.cliente || d.dados?.cliente === f.cliente)).map((d: any) => ({ caminho: d.caminho, atualizado: d.atualizado, ...d.dados }));
}
async function ler(c: string) { const { data } = await sb.from("docs").select("dados,atualizado").eq("dono", await dono()).eq("caminho", c).maybeSingle(); return data ? { ...data.dados, _atualizado: data.atualizado } : null; }
async function gravar(c: string, d: Record<string, unknown>) {
  const atual = (await ler(c)) || {}; delete (atual as any)._atualizado;
  const novo = { ...atual, ...d, atualizado: agora(), por: "Claude (conector)" };
  const { error } = await sb.from("docs").upsert({ dono: await dono(), caminho: c, dados: novo }, { onConflict: "dono,caminho" }); if (error) throw error;
  return novo;
}
const slug = (t: string) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(0, 80);

async function executar(nome: string, a: any) {
  switch (nome) {
    case "jarvis_resumo": {
      const [cl, pe, ta, vi, re] = await Promise.all([listar("clientes", { limite: 200 }), listar("pedidos", { limite: 30 }), listar("tarefas", { limite: 30 }), listar("videos", { limite: 20 }), listar("redes", { limite: 20 })]);
      return { clientes: cl.filter((c: any) => !c.removido).map((c: any) => ({ id: c.caminho.split("/")[1], nome: c.nome })), pedidos_abertos: pe.filter((p: any) => !["feito", "recusado", "cancelado"].includes(p.status)), tarefas_ativas: ta.filter((t: any) => t.status === "ativa").map((t: any) => ({ caminho: t.caminho, titulo: t.titulo, cliente: t.cliente })), videos_para_aprovar: vi.filter((v: any) => v.status === "para_aprovar").length, posts_para_aprovar: re.filter((r: any) => r.status === "pendente").length, regras: "Nada é publicado, enviado ou ativado sem o Adriano aprovar no app. Sexta 15h a sábado 20h: não trabalhar. Respostas em português simples." };
    }
    case "jarvis_cliente": {
      const id = slug(a.id); return { cliente: await ler("clientes/" + id), ficha_do_negocio: await ler("negocio/" + id) };
    }
    case "jarvis_listar": { const col = slug(a.colecao); if (!LER.includes(col)) throw new Error("coleção não liberada"); return await listar(col, a); }
    case "jarvis_ler": { if (!caminhoOk(a.caminho) || !LER.includes(colecao(a.caminho))) throw new Error("caminho não liberado"); return await ler(a.caminho); }
    case "jarvis_gravar": {
      if (!caminhoOk(a.caminho) || !GRAVAR.includes(colecao(a.caminho))) throw new Error("só dá para gravar em: " + GRAVAR.join(", "));
      const d = a.dados || {}; if (typeof d !== "object" || Array.isArray(d)) throw new Error("dados inválidos");
      if (d.status && PROIBIDO.test(String(d.status))) throw new Error("esse status só o Adriano coloca, aprovando no app");
      if (JSON.stringify(d).length > 200000) throw new Error("dados grandes demais");
      return { ok: true, gravado: await gravar(a.caminho, d) };
    }
    case "jarvis_link_envio": {
      const caminho = slug(a.cliente) + "/feito/" + Date.now().toString(36) + "-" + slug(a.nome_arquivo);
      const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(caminho); if (error) throw error;
      const pub = sb.storage.from(BUCKET).getPublicUrl(caminho).data.publicUrl;
      return { url_envio: data.signedUrl, link_publico: pub, caminho, como: "curl -X PUT -H 'Content-Type: video/mp4' --data-binary @arquivo.mp4 '<url_envio>'" };
    }
    case "jarvis_arquivos": {
      const pasta = slug(a.cliente) + "/" + (a.pasta ? slug(a.pasta) : "entrada");
      const { data, error } = await sb.storage.from(BUCKET).list(pasta, { limit: 100, sortBy: { column: "created_at", order: "desc" } }); if (error) throw error;
      return (data || []).filter((f: any) => f.id).map((f: any) => ({ nome: f.name, tamanho: f.metadata?.size, link: sb.storage.from(BUCKET).getPublicUrl(pasta + "/" + f.name).data.publicUrl }));
    }
    case "jarvis_avisar": {
      await gravar("avisos/" + Date.now() + Math.floor(Math.random() * 1000), { titulo: String(a.titulo).slice(0, 120), texto: String(a.texto).slice(0, 600), tipo: "info", lido: false, criado: agora() });
      return { ok: true };
    }
  }
  throw new Error("ferramenta desconhecida");
}

/* ---------- protocolo MCP (HTTP) ---------- */
const json = (d: unknown, s = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(d), { status: s, headers: { "Content-Type": "application/json", ...extra } });
let ESPERADO = "";
async function tokenOk(req: Request) {
  if (!ESPERADO) { const { data } = await sb.from("segredos_servidor").select("valor").eq("nome", "mcp").maybeSingle(); ESPERADO = data?.valor || ""; }
  const esperado = ESPERADO; if (esperado.length < 32) return false;
  const url = new URL(req.url);
  const veio = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "") || url.searchParams.get("k") || "";
  if (veio.length !== esperado.length) return false;
  let dif = 0; for (let i = 0; i < veio.length; i++) dif |= veio.charCodeAt(i) ^ esperado.charCodeAt(i); return dif === 0;
}
async function responder(m: any) {
  const id = m.id;
  if (m.method === "initialize") return { jsonrpc: "2.0", id, result: { protocolVersion: m.params?.protocolVersion || "2025-06-18", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "jarvis-agk", version: "1.0.0" }, instructions: "Conector do Jarvis AGK (agência do Adriano). Comece por jarvis_resumo. Leia a ficha do cliente antes de criar qualquer coisa. Entregue sempre para APROVAR (nunca publique). Português do Brasil simples." } };
  if (m.method === "ping") return { jsonrpc: "2.0", id, result: {} };
  if (m.method === "tools/list") return { jsonrpc: "2.0", id, result: { tools: FERRAMENTAS } };
  if (m.method === "tools/call") {
    try { const r = await executar(m.params?.name, m.params?.arguments || {}); return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(r) }], structuredContent: Array.isArray(r) ? { itens: r } : (r ?? {}) } }; }
    catch (e) { return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text: "Erro: " + String((e as Error).message || e).slice(0, 300) }], isError: true } }; }
  }
  if (id === undefined) return null; // notificação
  return { jsonrpc: "2.0", id, error: { code: -32601, message: "método não suportado" } };
}

Deno.serve(async (req) => {
  if (req.method === "GET") return new Response("Jarvis AGK · conector MCP (use POST)", { status: 405, headers: { Allow: "POST" } });
  if (req.method !== "POST") return new Response("", { status: 405 });
  if (!(await tokenOk(req))) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "não autorizado" } }, 401, { "WWW-Authenticate": "Bearer" });
  const { data: usados } = await sb.rpc("usar_limite", { p_dono: await dono(), p_nome: "mcp", p_max: 5000 });
  if (usados === -1) return json({ jsonrpc: "2.0", id: null, error: { code: -32002, message: "limite diário atingido" } }, 429);
  let corpo: any; try { corpo = await req.json(); } catch { return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }, 400); }
  if (Array.isArray(corpo)) { const rs = (await Promise.all(corpo.map(responder))).filter(Boolean); return rs.length ? json(rs) : new Response(null, { status: 202 }); }
  const r = await responder(corpo);
  return r ? json(r) : new Response(null, { status: 202 });
});
