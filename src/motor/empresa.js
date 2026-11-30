// BASE "SOBRE A AGK": o que a empresa do Adriano faz. O Jarvis e todos os agentes leem isso antes de responder.
// Fica no banco (sincroniza celular, computador e link). O Adriano pode colar mais textos ou links.
import { db } from "./db.js";
import { CapacitorHttp } from "@capacitor/core";
import { ehAndroid } from "./plataforma.js";
import { registrar } from "./registro.js";

const CAMINHO = "agk/conhecimento";
export const BASE_PADRAO = `AGK Vendas (agkvendas.com) — agência de marketing focada em VENDAS, de São Paulo, atendendo todo o Brasil (presencial em São Paulo quando precisar). Dono: Adriano, gestor de marketing focado em vendas.
Método: estratégia desenhada → anúncios → leads chegando → conversão em venda.
Público: pequenos, médios e grandes empresários — com atenção especial a quem ainda não se adaptou à tecnologia.
Serviços:
- Estratégia de marketing
- Tráfego pago: Meta (Facebook/Instagram), Google e YouTube
- Sites modernos com motion (movimento), feitos para vender
- Gestão do Google Meu Negócio (atualizações, posts e respostas estratégicas às avaliações)
- CRM com IA que atende o cliente automaticamente
- Automações de processos da empresa (não só marketing), em recorrência
- Gerência de marketing (a AGK atua como o gerente de marketing do cliente)
- Mentoria/consultoria online para o cliente aprender a fazer os próprios anúncios e atrair clientes (ou geral: site, Google, Instagram, Facebook, CRM)`;

export async function lerBase() {
  const s = await db.doc(CAMINHO).get();
  const d = s.exists ? s.data() : null;
  return { base: (d && d.base) || BASE_PADRAO, extras: (d && d.extras) || [] };
}
async function gravar(dados) { await db.doc(CAMINHO).set({ ...(await lerBase()), ...dados, atualizado: new Date().toISOString() }); }
export async function salvarBase(texto) { await gravar({ base: String(texto || "").trim() || BASE_PADRAO }); }
export async function apagarExtra(id) { const b = await lerBase(); await gravar({ extras: b.extras.filter((x) => x.id !== id) }); }

/** Cola um texto ou um link. Link: o app baixa a página e guarda só o texto. */
export async function adicionarExtra(entrada) {
  let texto = String(entrada || "").trim(); if (!texto) throw new Error("Cole um texto ou um link primeiro.");
  let fonte = "texto colado";
  if (/^https?:\/\/\S+$/i.test(texto)) {
    fonte = texto;
    try { texto = paginaParaTexto(await baixar(texto)); } catch (e) { registrar("empresa", "não li o link " + fonte + ": " + e.message, e); throw new Error("Não consegui abrir esse link. Copie o texto da página e cole aqui."); }
    if (texto.length < 40) throw new Error("A página não tinha texto que eu conseguisse ler. Copie o texto e cole aqui.");
  }
  const b = await lerBase();
  const item = { id: Date.now().toString(36), fonte, texto: texto.slice(0, 12000), quando: new Date().toISOString() };
  await gravar({ extras: [item, ...b.extras].slice(0, 30) });
  return item;
}
async function baixar(url) {
  if (ehAndroid()) { const r = await CapacitorHttp.get({ url, responseType: "text" }); if (r.status >= 400) throw new Error("erro " + r.status); return String(r.data || ""); }
  const r = await fetch(url); if (!r.ok) throw new Error("erro " + r.status); return r.text();
}
function paginaParaTexto(html) {
  const d = new DOMParser().parseFromString(html, "text/html");
  d.querySelectorAll("script,style,noscript,svg,iframe,nav,footer").forEach((e) => e.remove());
  return (d.body ? d.body.innerText || d.body.textContent || "" : "").replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
}

/** Texto que vai junto com toda conversa do Jarvis. */
export async function textoParaJarvis() {
  try {
    const b = await lerBase();
    let t = "SOBRE A EMPRESA DO ADRIANO (use para conversar, prospectar e cruzar o que um cliente precisa com o serviço certo da AGK):\n" + b.base;
    let resto = 15000;
    for (const x of b.extras) { const p = "\n\n[Informação extra · " + x.fonte + "]\n" + x.texto; if (p.length > resto) break; t += p; resto -= p.length; }
    return t;
  } catch (e) { return ""; }
}
