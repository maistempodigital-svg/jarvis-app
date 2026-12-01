// Busca no Google Maps (Places API New) SEM a chave ficar no app.
// Só funciona com o login do Jarvis. Limite de segurança por dia (padrão 200 buscas).
// Segredo da função: GOOGLE_MAPS_KEY (Supabase > Edge Functions > Secrets).
import { createClient } from "npm:@supabase/supabase-js@2";
const servicoKey = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || (() => { try { const m = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"); return m.default || Object.values(m)[0]; } catch { return ""; } })() as string;

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const CAMPOS = "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.primaryTypeDisplayName,places.businessStatus,places.rating,places.userRatingCount,places.regularOpeningHours,places.websiteUri,places.nationalPhoneNumber,places.photos,places.editorialSummary,places.reviews,places.location";
const LIMITE_DIA = Number(Deno.env.get("LIMITE_DIA") || "200");
const json = (d: unknown, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "método não permitido" }, 405);
  const url = Deno.env.get("SUPABASE_URL")!, servico = servicoKey();
  const sb = createClient(url, servico);
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return json({ erro: "faça login no Jarvis" }, 401);
  let corpo: { texto?: string; max?: number } = {};
  try { corpo = await req.json(); } catch { return json({ erro: "pedido inválido" }, 400); }
  const texto = String(corpo.texto || "").slice(0, 200).trim();
  if (texto.length < 3) return json({ erro: "escreva o nome da empresa e a cidade" }, 400);
  // contador do dia: tabela "limites" que só o servidor mexe, soma atômica
  const { data: usados, error: eLim } = await sb.rpc("usar_limite", { p_dono: u.user.id, p_nome: "places", p_max: LIMITE_DIA });
  if (eLim) return json({ erro: "não consegui conferir o limite de segurança" }, 500);
  if (usados === -1) return json({ erro: `limite de segurança de ${LIMITE_DIA} buscas por dia atingido` }, 429);
  const chave = Deno.env.get("GOOGLE_MAPS_KEY");
  if (!chave) return json({ erro: "falta a chave do Google Maps nos segredos da função" }, 500);
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": chave, "X-Goog-FieldMask": CAMPOS },
    body: JSON.stringify({ textQuery: texto, languageCode: "pt-BR", regionCode: "BR", maxResultCount: Math.min(10, Number(corpo.max) || 5) }),
  });
  const d = await r.json().catch(() => ({}));
  return json(d, r.status);
});
