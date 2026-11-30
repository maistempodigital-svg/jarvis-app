// ORION · ligação do app com a Meta (API oficial), sem a chave ficar no aparelho.
// O app chama esta função com o login do Jarvis; ela fala com a Meta usando o segredo META_TOKEN.
// Responde às mesmas "ferramentas" que o painel do artefato usava, no mesmo formato (payload).
// Regras fixas: campanha nova nasce PAUSADA e com R$ 10/dia · ligar anúncio não acontece de sexta 15h a sábado 20h
// · quem confirma é o Adriano na tela do app (o app pede confirmação antes de pausar/ligar/mudar orçamento).
import { createClient } from "npm:@supabase/supabase-js@2";

const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })() as string;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const resp = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const API = "https://graph.facebook.com/v24.0/";
const VALOR_NOVO_CENTAVOS = 1000; // R$ 10/dia em todo anúncio novo
const LIMITE_DIA = Number(Deno.env.get("LIMITE_META_DIA") || "3000");

class ErroMeta extends Error { code: string; constructor(code: string, m: string) { super(m); this.code = code; } }
function sabado() { const sp = new Date(Date.now() - 3 * 3600e3); const d = sp.getUTCDay(), h = sp.getUTCHours(); return (d === 5 && h >= 15) || (d === 6 && h < 20); }

async function g(metodo: "GET" | "POST", caminho: string, params: Record<string, unknown> = {}) {
  const tk = Deno.env.get("META_TOKEN"); if (!tk) throw new ErroMeta("capability_disabled", "falta a chave da Meta (segredo META_TOKEN) no servidor");
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) p.set(k, typeof v === "string" ? v : JSON.stringify(v));
  p.set("access_token", tk);
  const url = API + caminho + (metodo === "GET" ? "?" + p.toString() : "");
  const r = await fetch(url, { method: metodo, body: metodo === "POST" ? p : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) { const e = d.error || {}; throw new ErroMeta("tool_error", String(e.error_user_msg || e.message || "erro " + r.status).slice(0, 300)); }
  return d;
}
async function todas(caminho: string, params: Record<string, unknown>, max = 500) {
  const out: any[] = []; let after: string | undefined;
  for (let i = 0; i < 10 && out.length < max; i++) {
    const d = await g("GET", caminho, { ...params, limit: 100, ...(after ? { after } : {}) });
    out.push(...(d.data || [])); after = d.paging?.next ? d.paging?.cursors?.after : undefined; if (!after) break;
  }
  return out;
}
const act = (id: unknown) => "act_" + String(id || "").replace(/^act_/, "");
const lista = (v: unknown) => Array.isArray(v) ? v : typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return []; } })() : [];

/* ---------- resultado (como o Gerenciador mostra) ---------- */
const TIPOS_RESULTADO: Record<string, string[]> = {
  OUTCOME_ENGAGEMENT: ["onsite_conversion.messaging_conversation_started_7d", "post_engagement"],
  MESSAGES: ["onsite_conversion.messaging_conversation_started_7d"],
  OUTCOME_LEADS: ["lead", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead", "onsite_conversion.messaging_conversation_started_7d"],
  LEAD_GENERATION: ["lead", "onsite_conversion.lead_grouped"],
  OUTCOME_TRAFFIC: ["link_click", "landing_page_view"], LINK_CLICKS: ["link_click"],
  OUTCOME_SALES: ["offsite_conversion.fb_pixel_purchase", "purchase", "onsite_conversion.messaging_conversation_started_7d"],
  OUTCOME_AWARENESS: ["reach"], REACH: ["reach"], OUTCOME_APP_PROMOTION: ["mobile_app_install"],
};
function resultado(ins: any, objetivo: string) {
  const acts: any[] = ins.actions || [], cpa: any[] = ins.cost_per_action_type || [];
  const tipos = [...(TIPOS_RESULTADO[objetivo] || []), "onsite_conversion.messaging_conversation_started_7d", "lead", "link_click"];
  for (const t of tipos) {
    if (t === "reach" && ins.reach) return { tipo: "reach", n: Number(ins.reach), custo: Number(ins.spend) && Number(ins.reach) ? Number(ins.spend) / Number(ins.reach) * 1000 : null };
    const a = acts.find((x) => x.action_type === t); if (a) { const c = cpa.find((x) => x.action_type === t); return { tipo: t, n: Number(a.value), custo: c ? Number(c.value) : null }; }
  }
  return { tipo: tipos[0] || "result", n: 0, custo: null };
}
function comMetricas(base: any, ins: any, objetivo: string) {
  if (!ins) return { ...base, amount_spent: { value: "0" }, results: { values: [{ value: 0 }], indicator: "" }, impressions: 0, clicks: 0 };
  const r = resultado(ins, objetivo);
  return { ...base, amount_spent: { value: ins.spend || "0" }, results: { values: [{ value: r.n }], indicator: r.tipo },
    cost_per_result: { values: [{ value: r.custo }], conversion_type: r.tipo }, impressions: Number(ins.impressions || 0), reach: Number(ins.reach || 0),
    clicks: Number(ins.clicks || 0), ctr: Number(ins.ctr || 0), cpm: { value: ins.cpm || "0" }, frequency: Number(ins.frequency || 0) };
}
const CAMPOS_OBJ: Record<string, string> = {
  campaign: "id,name,status,effective_status,objective,daily_budget,lifetime_budget,buying_type,special_ad_categories",
  adset: "id,name,status,campaign_id,effective_status,daily_budget,lifetime_budget,targeting,optimization_goal,destination_type,billing_event,promoted_object",
  ad: "id,name,status,campaign_id,adset_id,campaign{name,objective},adset{name},creative{id},effective_status",
};
const METRICAS = ["amount_spent", "results", "cost_per_result", "impressions", "reach", "clicks", "ctr", "cpm", "frequency"];

async function entidades(a: any) {
  let nivel = String(a.level || "campaign").replace("ad_set", "adset");
  const campos: string[] = lista(a.fields);
  // por ids (inclusive "rascunho" do conector antigo)
  if (a.object_ids && lista(a.object_ids).length) {
    const ids = lista(a.object_ids).map(String);
    const d = await g("GET", "", { ids: ids.join(","), fields: CAMPOS_OBJ[nivel] || CAMPOS_OBJ.campaign });
    return { ad_entities: Object.values(d) };
  }
  if (nivel === "ad_account") {
    const d = await g("GET", act(a.ad_account_id) + "/insights", { fields: "spend,impressions,clicks,reach", date_preset: a.date_preset || "last_7d", ...(a.time_increment ? { time_increment: a.time_increment } : {}) });
    return { ad_entities: (d.data || []).map((x: any) => ({ date_start: x.date_start, date_stop: x.date_stop, amount_spent: { value: x.spend || "0" }, impressions: Number(x.impressions || 0), clicks: Number(x.clicks || 0), reach: Number(x.reach || 0) })) };
  }
  const borda = nivel === "campaign" ? "campaigns" : nivel === "adset" ? "adsets" : "ads";
  const filtro = lista(a.filtering);
  const objs = await todas(act(a.ad_account_id) + "/" + borda, { fields: CAMPOS_OBJ[nivel], ...(filtro.length ? { filtering: filtro } : {}) });
  if (!campos.some((c) => METRICAS.includes(c))) return { ad_entities: objs.map(achatar) };
  const ins = await todas(act(a.ad_account_id) + "/insights", { level: nivel, date_preset: a.date_preset || "last_7d",
    fields: `${nivel}_id,objective,spend,impressions,reach,clicks,ctr,cpm,frequency,actions,cost_per_action_type` }, 1000);
  const porId: Record<string, any> = {}; for (const x of ins) porId[x[`${nivel}_id`]] = x;
  return { ad_entities: objs.map((o: any) => comMetricas(achatar(o), porId[o.id], o.objective || o.campaign?.objective || porId[o.id]?.objective || "")) };
}
function achatar(o: any) {
  const x = { ...o };
  if (o.campaign?.name) x.campaign_name = o.campaign.name;
  if (o.adset?.name) x.adset_name = o.adset.name;
  if (o.creative?.id) x.creative_id = o.creative.id;
  delete x.campaign; delete x.adset; delete x.creative; return x;
}

/* ---------- ferramentas ---------- */
const STATUS_CONTA: Record<number, string> = { 1: "ACTIVE", 2: "DISABLED", 3: "UNSETTLED", 7: "PENDING_RISK_REVIEW", 8: "PENDING_SETTLEMENT", 9: "IN_GRACE_PERIOD", 100: "PENDING_CLOSURE", 101: "CLOSED" };
async function ferramenta(t: string, a: any): Promise<unknown> {
  switch (t) {
    case "ads_get_ad_accounts": {
      const cs = await todas("me/adaccounts", { fields: "account_id,name,account_status,currency,disable_reason" });
      return { ad_accounts: cs.map((c: any) => { const st = STATUS_CONTA[c.account_status] || String(c.account_status);
        return { ad_account_id: c.account_id, name: c.name, currency: c.currency, account_status: st, is_ads_mcp_enabled: true,
          is_queryable: !["DISABLED", "CLOSED", "UNSETTLED"].includes(st), not_queryable_reason: st === "UNSETTLED" ? "pagamento pendente" : st === "DISABLED" ? "conta desativada" : null }; }) };
    }
    case "ads_get_ad_entities": return await entidades(a);
    case "ads_update_entity": {
      const campos = typeof a.fields === "string" ? JSON.parse(a.fields) : (a.fields || {});
      const permitidos = ["status", "daily_budget", "lifetime_budget", "targeting", "name", "end_time"];
      const p: Record<string, unknown> = {}; for (const k of permitidos) if (campos[k] !== undefined) p[k] = campos[k];
      if (!Object.keys(p).length) throw new ErroMeta("tool_error", "nada para mudar");
      if (p.status === "ACTIVE" && sabado()) throw new ErroMeta("tool_error", "sexta 15h a sábado 20h: nada é ligado");
      await g("POST", String(a.entity_id), p); return { success: true, entity_id: String(a.entity_id) };
    }
    case "ads_activate_entity": {
      if (sabado()) throw new ErroMeta("tool_error", "sexta 15h a sábado 20h: nada é ligado");
      const id = String(a.entity_id), ids = [id];
      if (a.publish_as_active && (a.entity_type || "campaign") === "campaign") {
        const sets = await todas(id + "/adsets", { fields: "id" }), ads = await todas(id + "/ads", { fields: "id" });
        ids.push(...sets.map((x: any) => x.id), ...ads.map((x: any) => x.id));
      }
      for (const x of ids) await g("POST", x, { status: "ACTIVE" });
      return { success: true, activated: ids };
    }
    case "ads_get_ad_preview": {
      const alvo = a.ad_id ? String(a.ad_id) : String(a.creative_id);
      const d = await g("GET", alvo + "/previews", { ad_format: a.ad_format || "MOBILE_FEED_STANDARD" });
      const body = d.data?.[0]?.body || ""; const m = body.match(/src="([^"]+)"/);
      return { preview_url: m ? m[1].replace(/&amp;/g, "&") : null, previews: d.data || [] };
    }
    case "ads_get_ig_accounts": case "ads_get_ad_account_pages": {
      const ps = await todas("me/accounts", { fields: "id,name,picture{url},instagram_business_account{id,username,profile_picture_url,followers_count}" });
      if (t === "ads_get_ad_account_pages") return { pages: ps.map((p: any) => ({ id: p.id, name: p.name, picture: p.picture?.data?.url })) };
      return { data: ps.filter((p: any) => p.instagram_business_account).map((p: any) => ({ id: p.instagram_business_account.id, username: p.instagram_business_account.username,
        profile_picture_url: p.instagram_business_account.profile_picture_url, followers_count: p.instagram_business_account.followers_count, page_id: p.id })) };
    }
    case "ads_get_ig_media": {
      const d = await g("GET", String(a.ig_account_id) + "/media", { fields: "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count", limit: Math.min(50, Number(a.limit) || 12) });
      return { ig_media: d.data || [] };
    }
    case "ads_create_campaign": {
      const d = await g("POST", act(a.ad_account_id) + "/campaigns", { name: a.campaign_name, objective: a.objective, buying_type: a.buying_type || "AUCTION",
        special_ad_categories: lista(a.special_ad_categories), status: "PAUSED", daily_budget: VALOR_NOVO_CENTAVOS });
      return { campaign_id: d.id, id: d.id, status: "PAUSED", aviso: "campanha nova nasce pausada e com R$ 10/dia" };
    }
    case "ads_create_ad_set": {
      const p: Record<string, unknown> = { name: a.ad_set_name, campaign_id: a.campaign_id, billing_event: a.billing_event || "IMPRESSIONS", optimization_goal: a.optimization_goal,
        targeting: typeof a.targeting === "string" ? JSON.parse(a.targeting) : a.targeting, status: "PAUSED" };
      if (a.destination_type) p.destination_type = a.destination_type;
      if (a.promoted_object) p.promoted_object = typeof a.promoted_object === "string" ? JSON.parse(a.promoted_object) : a.promoted_object;
      if (a.daily_budget) p.daily_budget = Math.min(Number(a.daily_budget), VALOR_NOVO_CENTAVOS);
      const d = await g("POST", act(a.ad_account_id) + "/adsets", p); return { ad_set_id: d.id, id: d.id };
    }
    case "ads_create_creative": {
      const p: Record<string, unknown> = { name: a.name, object_id: a.page_id, instagram_user_id: a.instagram_user_id, source_instagram_media_id: a.source_instagram_media_id };
      if (a.call_to_action_type) p.call_to_action = { type: a.call_to_action_type, value: a.link_url ? { link: a.link_url } : {} };
      const d = await g("POST", act(a.ad_account_id) + "/adcreatives", p); return { creative_id: d.id, id: d.id };
    }
    case "ads_create_ad": {
      const cr = typeof a.creative === "string" ? JSON.parse(a.creative) : a.creative;
      const d = await g("POST", act(a.ad_account_id) + "/ads", { name: a.ad_name, adset_id: a.ad_set_id, creative: cr, status: "PAUSED" }); return { ad_id: d.id, id: d.id };
    }
    case "ads_duplicate_entity": {
      const id = String(lista(a.copy_requests)[0]?.entity_id || a.entity_id);
      const d = await g("POST", id + "/copies", { deep_copy: true, status_option: "PAUSED" });
      const novo = d.copied_campaign_id || d.copied_adset_id || d.copied_ad_id || d.id;
      return { copies: [{ copied_entity_id: novo }] };
    }
    default: throw new ErroMeta("tool_error", `“${t}” ainda não está disponível no app`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return resp({ erro: "método não permitido" }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, servicoKey());
  let corpo: { tool?: string; args?: any } = {};
  try { corpo = await req.json(); } catch { return resp({ code: "tool_error", message: "pedido inválido" }, 400); }
  let dono = "";
  const robo = req.headers.get("x-robo");
  if (robo) {
    // robôs do servidor (conferência e relatórios): só leitura, nunca muda nada na Meta
    const { data: tk } = await sb.from("robo_token").select("token").eq("id", 1).maybeSingle();
    if (!tk?.token || robo !== tk.token || !/^ads_get_/.test(String(corpo.tool || ""))) return resp({ code: "auth", message: "proibido" }, 403);
    const { data: us } = await sb.auth.admin.listUsers({ perPage: 10 }); dono = us?.users?.[0]?.id || "";
  } else {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: u } = await sb.auth.getUser(jwt);
    if (!u?.user) return resp({ code: "auth", message: "faça login no Jarvis" }, 401);
    dono = u.user.id;
  }
  const { data: usados } = await sb.rpc("usar_limite", { p_dono: dono, p_nome: "meta", p_max: LIMITE_DIA });
  if (usados === -1) return resp({ code: "rate_limited", message: "limite de segurança de chamadas à Meta por dia atingido" }, 429);
  try { return resp({ payload: await ferramenta(String(corpo.tool || ""), corpo.args || {}) }); }
  catch (e) { const x = e as ErroMeta; return resp({ code: x.code || "tool_error", message: String(x.message || e).slice(0, 300) }, 200); }
});
