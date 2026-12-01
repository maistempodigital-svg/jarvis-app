// VEGA · GOOGLE ADS no app.
// - Lê os números que o script "Jarvis AGK" (dentro de cada conta do Google Ads) manda de hora em hora (coleção googleads/).
// - O Jarvis monta RASCUNHOS de campanha de Pesquisa no padrão da AGK (coleção gads_pedidos/, status "pendente").
// - Só o Adriano aprova (status "aprovado"); o script cria a campanha SEMPRE PAUSADA e avisa.
import { db } from "./db.js";
import { buscarEmpresas } from "./google.js";

const painel = (nome) => { try { return (0, eval)(nome); } catch (e) { return undefined; } };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const brl = (v) => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const so = (v) => String(v || "").replace(/\D/g, "");
const fmtConta = (c) => { const d = so(c); return d.length === 10 ? d.slice(0, 3) + "-" + d.slice(3, 6) + "-" + d.slice(6) : d; };

export const G = { contas: {}, pedidos: {} };
function rerender() { try { const r = painel("render"); if (typeof r === "function") r(); } catch (e) {} }
export function iniciarGoogleAds() {
  db.collection("googleads").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => { o[d.id] = d.data(); }); G.contas = o; rerender(); });
  db.collection("gads_pedidos").onSnapshot((q) => { const o = {}; q.docs.forEach((d) => { o[d.id] = { id: d.id, ...d.data() }; }); G.pedidos = o; rerender(); });
}
const cliPor = (txt) => { const CL = painel("CLIENTES") || []; const q = String(txt || "").toLowerCase(); return CL.find((c) => c.id === txt) || CL.find((c) => (c.nome || "").toLowerCase().includes(q)); };

/* ---------- cartão dentro do cliente (aba Anúncios) ---------- */
const ST = { pendente: ["c-warn", "Para aprovar"], aprovado: ["c-ok", "Aprovada · o script cria em até 1 hora"], criando: ["c-ok", "Criando…"], criada_pausada: ["c-ok", "Criada PAUSADA"], erro: ["c-crit", "Erro"], recusado: ["c-cinza", "Recusada"] };
export function cartaoGoogleAds(cl) {
  const contas = (cl.gads || []).map(so).filter(Boolean);
  if (!contas.length) return "";
  const blocos = contas.map((c) => {
    const d = G.contas[c];
    if (!d) return `<div class="card"><b>Google Ads ${fmtConta(c)}</b><div class="pq">Esperando o primeiro envio do script "Jarvis AGK" desta conta (roda de hora em hora).</div></div>`;
    const t7 = d.dias7 || {}, t30 = d.dias30 || {};
    const camps = (d.campanhas || []).filter((x) => x.status === "ENABLED" || x.gasto > 0).slice(0, 8);
    return `<div class="card"><div style="display:flex;gap:8px;align-items:center"><b style="flex:1">Google Ads · ${esc(d.nome || fmtConta(c))}</b><span class="pq">${d.atualizado ? new Date(d.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
        <div><div class="pq">7 dias</div><b>${brl(t7.gasto)}</b><div class="pq">${t7.cliques || 0} cliques · ${Math.round((t7.conversoes || 0) * 10) / 10} conversões</div></div>
        <div><div class="pq">30 dias</div><b>${brl(t30.gasto)}</b><div class="pq">${t30.cliques || 0} cliques · ${Math.round((t30.conversoes || 0) * 10) / 10} conversões${t30.conversoes ? " · " + brl(t30.gasto / t30.conversoes) + " cada" : ""}</div></div>
      </div>
      ${Object.keys(d.conversoes_30d_por_tipo || {}).length ? `<div class="pq" style="margin-top:6px">${Object.entries(d.conversoes_30d_por_tipo).map(([k, v]) => esc(k) + ": " + Math.round(v)).join(" · ")}</div>` : ""}
      ${camps.length ? `<div style="margin-top:8px">${camps.map((x) => `<div class="pq">${x.status === "ENABLED" ? "🟢" : "⏸"} ${esc(x.nome)} · ${brl(x.gasto)} · ${x.cliques} cliques · ${Math.round(x.conversoes)} conv.</div>`).join("")}</div>` : ""}</div>`;
  }).join("");
  const peds = Object.values(G.pedidos).filter((p) => p.cliente === cl.id && p.status !== "recusado").sort((a, b) => String(b.criado).localeCompare(String(a.criado))).slice(0, 5);
  const cartaoPed = (p) => { const st = ST[p.status] || ["c-cinza", p.status];
    return `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="chip c-red">Campanha Google</span><span class="chip ${st[0]}">${st[1]}</span></div>
      <b style="display:block;margin-top:6px">${esc(p.nome)}</b>
      <div class="pq">${brl(p.orcamento_dia)}/dia · raio ${esc(p.local?.raio_km || 5)} km · conta ${fmtConta(p.conta)} · só Rede de Pesquisa</div>
      <div class="pq" style="margin-top:4px"><b>Palavras:</b> ${esc((p.palavras || []).map((k) => typeof k === "string" ? k : k.texto).slice(0, 20).join(", "))}</div>
      <div class="pq"><b>Negativas:</b> ${esc((p.negativas || []).slice(0, 25).join(", "))}</div>
      ${(p.anuncios || []).map((a, i) => `<div class="pq" style="margin-top:4px"><b>Anúncio ${i + 1}:</b> ${esc((a.titulos || []).join(" | "))}<br>${esc((a.descricoes || []).join(" | "))}</div>`).join("")}
      ${p.erro ? `<div class="pq" style="color:var(--crit)">${esc(p.erro)}</div>` : ""}
      ${p.status === "pendente" ? `<div style="display:grid;grid-template-columns:2fr 1fr;gap:8px;margin-top:10px"><button class="btn ok" data-gads-ok="${esc(p.id)}">Aprovar (cria PAUSADA)</button><button class="btn" data-gads-nao="${esc(p.id)}">Recusar</button></div>` : ""}</div>`; };
  return `<div class="rot">Google Ads</div><div class="sec lista" style="margin-top:0">${blocos}${peds.map(cartaoPed).join("")}</div>`;
}
window.JARVIS_GADS = cartaoGoogleAds;

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-gads-ok],[data-gads-nao]"); if (!b) return;
  const id = b.dataset.gadsOk || b.dataset.gadsNao, p = G.pedidos[id]; if (!p) return;
  const toast = (t) => { try { painel("toast")(t, true); } catch (x) {} };
  if (b.dataset.gadsOk) {
    let ok = false; try { ok = await painel("confirmar")(`Aprovar a campanha "${p.nome}" (${brl(p.orcamento_dia)}/dia)?\n\nO script cria ela PAUSADA em até 1 hora. Nada é gasto até você ativar no Google Ads.`, "Aprovar"); } catch (x) {}
    if (!ok) return;
    await db.doc("gads_pedidos/" + id).set({ status: "aprovado", aprovado_em: new Date().toISOString() }, { merge: true });
    toast("Aprovada. O script cria pausada em até 1 hora.");
  } else { await db.doc("gads_pedidos/" + id).set({ status: "recusado" }, { merge: true }); toast("Campanha recusada."); }
});

/* ---------- ferramentas do Jarvis (Vega) ---------- */
export const ferramentasGoogleAds = [
  {
    name: "google_ads_numeros",
    description: "Vega · Google Ads: números reais das contas do Google Ads dos clientes (gasto, cliques, conversões em 7 e 30 dias, conversões por tipo e campanhas), enviados pelo script de cada conta. Só leitura.",
    inputSchema: { type: "object", properties: { cliente: { type: "string", description: "Nome ou id do cliente (opcional)" } } },
    execute: async ({ cliente } = {}) => {
      const CL = (painel("CLIENTES") || []).filter((c) => (c.gads || []).length && (!cliente || c === cliPor(cliente)));
      return { clientes: CL.map((c) => ({ cliente: c.nome, contas: (c.gads || []).map((k) => { const d = G.contas[so(k)]; return d ? { conta: fmtConta(k), atualizado: d.atualizado, dias7: d.dias7, dias30: d.dias30, conversoes_por_tipo: d.conversoes_30d_por_tipo, campanhas: d.campanhas } : { conta: fmtConta(k), aviso: "script ainda não enviou números" }; }) })) };
    },
  },
  {
    name: "google_ads_rascunho_campanha",
    description: "Vega · Google Ads: monta o RASCUNHO de uma campanha de Pesquisa no padrão da AGK para o Adriano aprovar no app (cliente → Anúncios). Padrão: só Rede de Pesquisa; raio (padrão 5 km) no endereço do Google Meu Negócio do cliente; palavras-chave específicas; lista de negativas do nicho; 2 anúncios: o do Adriano (3 títulos até 30 letras e 2 descrições até 90) e o do Claude (até 15 títulos e 4 descrições); orçamento por dia em reais. A campanha só é criada (PAUSADA) depois da aprovação.",
    inputSchema: { type: "object", properties: {
      cliente: { type: "string" }, nome: { type: "string" }, orcamento_dia: { type: "number" }, raio_km: { type: "number" },
      endereco: { type: "string", description: "Endereço ou nome+cidade do Google Meu Negócio para achar o ponto no mapa" },
      url: { type: "string", description: "Site ou link do WhatsApp para onde o anúncio leva" },
      palavras: { type: "array", items: { type: "string" } }, negativas: { type: "array", items: { type: "string" } },
      anuncios: { type: "array", items: { type: "object", properties: { titulos: { type: "array", items: { type: "string" } }, descricoes: { type: "array", items: { type: "string" } } } } },
    }, required: ["cliente", "nome", "orcamento_dia", "palavras", "anuncios", "url"] },
    execute: async (a) => {
      const cl = cliPor(a.cliente); if (!cl) return { ok: false, motivo: "cliente não encontrado" };
      const conta = so((cl.gads || [])[0]); if (!conta) return { ok: false, motivo: "este cliente não tem conta do Google Ads ligada (Editar ligações)" };
      const anuncios = (a.anuncios || []).map((x) => ({ titulos: (x.titulos || []).map((t) => String(t).slice(0, 30)).slice(0, 15), descricoes: (x.descricoes || []).map((t) => String(t).slice(0, 90)).slice(0, 4) })).filter((x) => x.titulos.length >= 3 && x.descricoes.length >= 2);
      if (!anuncios.length) return { ok: false, motivo: "cada anúncio precisa de pelo menos 3 títulos e 2 descrições" };
      let local = null;
      try { const r = await buscarEmpresas(a.endereco || cl.nome, 1); const p = r && r[0]; if (p && p.lat && p.lng) local = { lat: p.lat, lng: p.lng, endereco: p.endereco, raio_km: Number(a.raio_km) || 5 }; } catch (e) {}
      if (!local) return { ok: false, motivo: "não achei o endereço no Google Maps; passe o endereço completo do Google Meu Negócio" };
      const id = "g" + Date.now().toString(36);
      const ped = { cliente: cl.id, conta, nome: String(a.nome).slice(0, 120), orcamento_dia: Math.max(1, Math.min(Number(a.orcamento_dia) || 10, 300)), local, url: a.url, palavras: (a.palavras || []).slice(0, 200), negativas: (a.negativas || []).slice(0, 500), anuncios, status: "pendente", criado: new Date().toISOString(), por: "Vega (Jarvis)" };
      await db.doc("gads_pedidos/" + id).set(ped);
      return { ok: true, diga_ao_adriano: "rascunho pronto para aprovar em " + cl.nome + " → Anúncios; depois de aprovado o script cria PAUSADA em até 1 hora", endereco_usado: local.endereco };
    },
  },
];
