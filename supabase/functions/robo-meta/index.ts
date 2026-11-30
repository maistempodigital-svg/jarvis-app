// LUNA · robô do Instagram e Facebook (Supabase). Roda sozinho a cada 10 min (relógio pg_cron).
//  1. publica SÓ o que o Adriano aprovou no app (coleção redes/, status "aprovada"), quando chega o horário
//  2. de hora em hora: contas, posts, curtidas, comentários e números de cada Instagram → doc meta/contas
// Regras fixas: nada sai de sexta 15h a sábado 20h · máx. 3 posts por dia por conta e rede · Argos confere a legenda.
// Vídeo: cria o contêiner numa rodada e publica quando a Meta terminar de processar (sem travar).
// Segredo: META_TOKEN. Quem chama: só o relógio do banco (token da tabela robo_token).
import { createClient } from "npm:@supabase/supabase-js@2";

const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })() as string;
const sb = createClient(Deno.env.get("SUPABASE_URL")!, servicoKey());
const API = "https://graph.facebook.com/v24.0/";
const agora = () => new Date().toISOString();
const log: string[] = [];

const REGRAS: [RegExp, string][] = [
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/, "expor CPF"],
  [/\b(idiota|burro|imbecil|ot[aá]rio|vagabund)\w*/i, "ofensa"],
  [/\b(cura|curar|curamos|cur[ae]m)\b[^.!?\n]{0,30}(definitiv|garantid|100|total|para sempre)|\bcura garantida\b/i, "prometer cura"],
  [/\b(resultado|emagrecimento|perda de peso)\s+garantid/i, "prometer resultado garantido"],
  [/\b(perca|emagre[çc]a|elimine)\s+\d+\s*(kg|quilos)/i, "promessa de perda de peso"],
  [/\bvoc[eê]\s+(tem|sofre de|est[aá] com)\s+(depress|ansiedad|diabet|c[aâ]ncer|obesidad|d[ií]vida)/i, "afirmar condição pessoal de quem lê (regra da Meta)"],
  [/\b(ganhe|ganhar)\s+r\$\s*\d+[^.!?\n]{0,20}(por dia|sem fazer nada|f[aá]cil)/i, "promessa de dinheiro fácil"],
  [/(parceir|certificad|recomendad|aprovad|oficial)\w*\s+(d[oa]\s+|pelo\s+)?(google|meta|facebook|instagram)/i, "dizer que é parceiro da Meta"],
];
function argos(t: string) {
  for (const [re, m] of REGRAS) if (re.test(t || "")) return m;
  if ((t.match(/#\w+/g) || []).length > 5) return "mais de 5 hashtags";
  if (t.length > 2200) return "legenda maior que 2.200 letras";
  return null;
}
function sabado() { const sp = new Date(Date.now() - 3 * 3600e3); const d = sp.getUTCDay(), h = sp.getUTCHours(); return (d === 5 && h >= 15) || (d === 6 && h < 20); }

/* ---------- banco ---------- */
let DONO = "";
async function dono() { if (DONO) return DONO; const { data } = await sb.auth.admin.listUsers({ perPage: 10 }); const us = data?.users || []; if (us.length !== 1) throw new Error("esperava 1 conta"); return (DONO = us[0].id); }
async function lista(col: string) { const { data, error } = await sb.from("docs").select("caminho,dados").eq("dono", await dono()).eq("colecao", col).limit(2000); if (error) throw error; const o: Record<string, any> = {}; for (const d of data || []) o[d.caminho.split("/").slice(1).join("/")] = d.dados; return o; }
async function ler(c: string) { const { data } = await sb.from("docs").select("dados").eq("dono", await dono()).eq("caminho", c).maybeSingle(); return data?.dados ?? null; }
async function salvar(c: string, d: unknown) { const { error } = await sb.from("docs").upsert({ dono: await dono(), caminho: c, dados: d }, { onConflict: "dono,caminho" }); if (error) throw error; }
async function mudar(c: string, campos: Record<string, unknown>) { await salvar(c, { ...((await ler(c)) || {}), ...campos, atualizado: agora() }); }
async function avisar(titulo: string, texto: string, tipo = "info") { await salvar("avisos/" + agora().replace(/\D/g, "") + Math.floor(Math.random() * 1000), { titulo, texto, tipo, lido: false, whatsapp: "pendente", criado: agora() }); }

/* ---------- Meta ---------- */
async function g(metodo: "GET" | "POST", caminho: string, tk: string, params: Record<string, unknown> = {}) {
  const p = new URLSearchParams(); for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) p.set(k, typeof v === "string" ? v : JSON.stringify(v));
  p.set("access_token", tk);
  const r = await fetch(API + caminho + (metodo === "GET" ? "?" + p : ""), { method: metodo, body: metodo === "POST" ? p : undefined });
  const d = await r.json().catch(() => ({}));
  if (d.error) throw new Error(String(d.error.error_user_msg || d.error.message || "erro").slice(0, 300));
  return d;
}
let PAGINAS: any[] | null = null;
async function paginas() {
  if (PAGINAS) return PAGINAS;
  const tk = Deno.env.get("META_TOKEN")!; const out: any[] = []; let after: string | undefined;
  for (let i = 0; i < 10; i++) {
    const d = await g("GET", "me/accounts", tk, { fields: "id,name,access_token,picture{url},instagram_business_account{id,username,profile_picture_url,followers_count}", limit: 100, ...(after ? { after } : {}) });
    out.push(...(d.data || [])); after = d.paging?.next ? d.paging?.cursors?.after : undefined; if (!after) break;
  }
  return (PAGINAS = out);
}
const ehVideo = (u: string) => /\.(mp4|mov)(\?|$)/i.test(u || "");

/* um passo por rodada: cria o contêiner → (vídeo processando) → publica */
async function passoIG(ig: string, tk: string, item: any, estado: any) {
  if (!estado.container) {
    const m: string[] = item.midias || [], leg = item.legenda || "";
    let c: any;
    if (item.tipo === "carrossel") {
      const filhos: string[] = [];
      for (const u of m.slice(0, 10)) filhos.push((await g("POST", ig + "/media", tk, { is_carousel_item: "true", ...(ehVideo(u) ? { media_type: "VIDEO", video_url: u } : { image_url: u }) })).id);
      estado.filhos = filhos;
      if (m.some(ehVideo)) return { ...estado, fase: "filhos" }; // espera os vídeos do carrossel processarem
      c = await g("POST", ig + "/media", tk, { media_type: "CAROUSEL", children: filhos.join(","), caption: leg });
    } else if (item.tipo === "reels") c = await g("POST", ig + "/media", tk, { media_type: "REELS", video_url: m[0], caption: leg, share_to_feed: "true", ...(item.ia ? { is_ai_generated: "true" } : {}) });
    else if (item.tipo === "story") c = await g("POST", ig + "/media", tk, { media_type: "STORIES", ...(ehVideo(m[0]) ? { video_url: m[0] } : { image_url: m[0] }) });
    else if (item.tipo === "imagem") c = await g("POST", ig + "/media", tk, { image_url: m[0], caption: leg });
    else throw new Error("o Instagram não aceita post só de texto");
    estado = { ...estado, container: c.id, fase: "processando", desde: agora() };
  }
  if (estado.fase === "filhos") {
    for (const f of estado.filhos) { const s = await g("GET", f, tk, { fields: "status_code" }); if (s.status_code === "ERROR") throw new Error("um vídeo do carrossel não processou"); if (s.status_code !== "FINISHED") return estado; }
    const c = await g("POST", ig + "/media", tk, { media_type: "CAROUSEL", children: estado.filhos.join(","), caption: item.legenda || "" });
    estado = { ...estado, container: c.id, fase: "processando" };
  }
  const st = await g("GET", estado.container, tk, { fields: "status_code,status" });
  if (st.status_code === "ERROR" || st.status_code === "EXPIRED") throw new Error("a Meta não processou: " + (st.status || st.status_code));
  if (st.status_code !== "FINISHED") { if (Date.now() - new Date(estado.desde || agora()).getTime() > 3 * 3600e3) throw new Error("a Meta demorou demais para processar"); return estado; }
  const p = await g("POST", ig + "/media_publish", tk, { creation_id: estado.container });
  const info = await g("GET", p.id, tk, { fields: "permalink" });
  return { ...estado, fase: "ok", id: p.id, link: info.permalink };
}
async function postarFB(page: string, tk: string, item: any) {
  const m: string[] = item.midias || [], leg = item.legenda || ""; let r: any;
  if (item.tipo === "imagem") r = await g("POST", page + "/photos", tk, { url: m[0], message: leg });
  else if (item.tipo === "carrossel") { const fotos = []; for (const u of m.slice(0, 10)) fotos.push({ media_fbid: (await g("POST", page + "/photos", tk, { url: u, published: "false" })).id }); r = await g("POST", page + "/feed", tk, { message: leg, attached_media: fotos }); }
  else if (item.tipo === "reels" || item.tipo === "video") r = await g("POST", page + "/videos", tk, { file_url: m[0], description: leg });
  else if (item.tipo === "texto") r = await g("POST", page + "/feed", tk, { message: leg, ...(item.link ? { link: item.link } : {}) });
  else throw new Error("story do Facebook ainda não é feito pelo robô");
  const id = r.post_id || r.id; return { fase: "ok", id, link: "https://www.facebook.com/" + id };
}

async function publicar() {
  if (sabado()) { log.push("sábado: nada sai"); return; }
  const redes = await lista("redes"); const tk = Deno.env.get("META_TOKEN")!;
  const prontos = Object.entries(redes).filter(([, r]) => ["aprovada", "na_fila"].includes(r.status) && (!r.quando || new Date(r.quando) <= new Date()));
  if (!prontos.length) return;
  const porId: Record<string, any> = {}; for (const p of await paginas()) porId[p.id] = p;
  const feitos = Object.values(redes).flatMap((r: any) => Object.values(r.envios || {}).filter((e: any) => e.fase === "ok" && r.tipo !== "resposta").map((e: any) => ({ ...e, page_id: r.page_id })));
  for (const [id, r] of prontos) {
    const envios: Record<string, any> = { ...(r.envios || {}) };
    try {
      const pg = porId[String(r.page_id)]; if (!pg) throw new Error("a chave da Meta não alcança essa página");
      const motivo = argos(r.legenda || ""); if (motivo) throw new Error("Argos barrou a legenda: " + motivo);
      if (r.tipo === "resposta") {
        const x = await g("POST", r.comentario_id + "/replies", pg.access_token, { message: r.legenda || "" });
        await mudar("redes/" + id, { status: "publicada", envios: { ig: { fase: "ok", id: x.id } }, publicado_em: agora() }); log.push("resposta a comentário " + id); continue;
      }
      for (const rede of (r.redes && r.redes.length ? r.redes : ["ig"])) {
        if (envios[rede]?.fase === "ok") continue;
        const hoje = feitos.filter((e: any) => e.page_id === r.page_id && e.rede === rede && Date.now() - new Date(e.quando).getTime() < 864e5).length;
        if (!envios[rede]?.container && hoje >= 3) { log.push(`adiado (3 por dia) ${id} ${rede}`); continue; }
        if (rede === "ig" || rede === "igs") {
          const ig = pg.instagram_business_account?.id; if (!ig) throw new Error("essa página não tem Instagram profissional ligado");
          envios[rede] = { ...(await passoIG(ig, pg.access_token, rede === "igs" ? { ...r, tipo: "story" } : r, envios[rede] || {})), rede, quando: agora() };
        } else envios[rede] = { ...(await postarFB(pg.id, pg.access_token, r)), rede, quando: agora() };
      }
      const todas = (r.redes && r.redes.length ? r.redes : ["ig"]).every((x: string) => envios[x]?.fase === "ok");
      const link = envios.ig?.link || envios.fb?.link || null;
      await mudar("redes/" + id, { envios, status: todas ? "publicada" : "na_fila", ...(todas ? { publicado_em: agora(), link } : {}) });
      if (todas) log.push("publicado " + id);
    } catch (e) {
      const t = Number(r.tentativas || 0) + 1, msg = String((e as Error).message || e).slice(0, 300);
      await mudar("redes/" + id, { envios, tentativas: t, ultimo_erro: msg, ...(t >= 3 || msg.startsWith("Argos") ? { status: "erro", erro: msg } : {}) });
      if (t >= 3 || msg.startsWith("Argos")) await avisar("Erro ao postar no Instagram/Facebook", msg.slice(0, 180), "erro");
    }
  }
}

/* ---------- canal de cada Instagram (de hora em hora) ---------- */
async function coletar() {
  const tk = Deno.env.get("META_TOKEN")!;
  let expira: string | null = null;
  try { const d = await g("GET", "debug_token", tk, { input_token: tk }); const x = d.data?.expires_at || d.data?.data_access_expires_at; expira = x ? new Date(x * 1000).toISOString() : null; } catch (_) {}
  const contas: any[] = [];
  for (const p of await paginas()) {
    const ig = p.instagram_business_account || {};
    const c: any = { page_id: p.id, nome: (p.name || "").trim(), foto: p.picture?.data?.url || null, ig_id: ig.id || null, ig_user: ig.username || null, ig_foto: ig.profile_picture_url || null, seguidores: ig.followers_count ?? null, posts: [] };
    if (ig.id) {
      try {
        const r = await g("GET", ig.id + "/media", p.access_token, { fields: "id,caption,media_type,media_product_type,thumbnail_url,media_url,permalink,timestamp,like_count,comments_count", limit: 12 });
        for (const [n, m] of (r.data || []).entries()) {
          const tipo = m.media_product_type || m.media_type;
          const item: any = { id: m.id, texto: (m.caption || "").slice(0, 200), tipo, img: m.thumbnail_url || (m.media_type !== "VIDEO" ? m.media_url : null), link: m.permalink, data: (m.timestamp || "").slice(0, 16), curtidas: m.like_count, comentarios: m.comments_count, numeros: {} };
          if (n < 6) {
            try { const met = "reach,saved,shares,total_interactions" + (["REELS", "VIDEO", "FEED"].includes(tipo) ? ",views" : ""); const ins = await g("GET", m.id + "/insights", p.access_token, { metric: met }); for (const x of ins.data || []) item.numeros[x.name] = x.values?.[0]?.value; } catch (_) {}
            if ((m.comments_count || 0) > 0) try { const cm = await g("GET", m.id + "/comments", p.access_token, { fields: "id,text,username,timestamp,like_count,replies{id,text,username,timestamp}", limit: 10 });
              item.lista_comentarios = (cm.data || []).map((x: any) => ({ id: x.id, quem: x.username, texto: (x.text || "").slice(0, 300), data: x.timestamp, curtidas: x.like_count, respostas: (x.replies?.data || []).map((y: any) => ({ quem: y.username, texto: (y.text || "").slice(0, 300), data: y.timestamp })) })); } catch (_) {}
          }
          c.posts.push(item);
        }
      } catch (e) { c.erro = String((e as Error).message || e).slice(0, 160); }
    }
    contas.push(c);
  }
  await salvar("meta/contas", { atualizado: agora(), chave_expira: expira, contas, fonte: "supabase" });
  if (expira && new Date(expira).getTime() - Date.now() < 7 * 864e5) {
    const u = await ler("robo/aviso_meta_expira"); if (!u || Date.now() - new Date(u.quando).getTime() > 864e5) { await salvar("robo/aviso_meta_expira", { quando: agora() }); await avisar("Chave da Meta vencendo", "A chave da Meta vence em menos de 7 dias. Me peça para renovar.", "erro"); }
  }
  log.push("contas lidas: " + contas.length);
}

Deno.serve(async (req) => {
  try {
    const { data: tk } = await sb.from("robo_token").select("token").eq("id", 1).maybeSingle();
    if (!tk?.token || req.headers.get("x-robo") !== tk.token) return new Response("proibido", { status: 403 });
    if (!Deno.env.get("META_TOKEN")) return new Response(JSON.stringify({ ok: true, aguardando: "segredo META_TOKEN" }), { headers: { "Content-Type": "application/json" } });
    await publicar();
    const sp = new Date(Date.now() - 3 * 3600e3), h = sp.getUTCHours(), min = sp.getUTCMinutes();
    let forcar = false;
    try { forcar = !!(await req.json())?.forcar_coleta; } catch (_) {}
    if (forcar || (h >= 7 && h <= 21 && min < 10)) await coletar(); // uma vez por hora (ou quando pedido)
    return new Response(JSON.stringify({ ok: true, log }), { headers: { "Content-Type": "application/json" } });
  } catch (x) {
    const m = String((x as Error).message || x).slice(0, 200);
    try { const u = await ler("robo/ultimo_erro_meta"); if (!u || u.msg !== m || Date.now() - new Date(u.quando).getTime() > 6 * 3600e3) { await salvar("robo/ultimo_erro_meta", { msg: m, quando: agora() }); await avisar("Robô do Instagram/Facebook parou", m, "erro"); } } catch (_) {}
    return new Response(JSON.stringify({ ok: false, erro: m, log }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
