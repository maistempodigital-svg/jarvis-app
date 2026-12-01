// CLIENTES DO JARVIS: a lista é montada sozinha a partir das conexões + o que o Adriano cadastrar à mão.
// - Google: toda empresa que o robô do Google enxerga (coleção "empresas") vira cliente automaticamente.
// - Meta e Google Ads: as outras páginas/contas NÃO entram sozinhas; ficam como opção para puxar à mão em "+ Adicionar".
// - Manual: "Adicionar cliente" (coleção "clientes"): nome, WhatsApp, Google, página do Facebook/Instagram e contas de anúncio.
// - Tudo sincroniza na nuvem (celular, computador e link). Remover pede confirmação dupla.
import { db } from "./db.js";

const painel = (nome) => { try { return (0, eval)(nome); } catch (e) { return undefined; } };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slug = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 30) || "cliente" + Date.now().toString(36);
const soNumeros = (t) => String(t || "").replace(/\D/g, "");
const ids = (t) => String(t || "").split(/[\s,;]+/).map((x) => x.replace(/^act_/, "").replace(/\D/g, "")).filter((x) => x.length >= 6);

let manuais = {}, empresas = {}, paginas = [];
const norm = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function montar() {
  const lista = [], usados = new Set();
  for (const [id, c] of Object.entries(manuais)) {
    if (c.removido) { if (c.google) usados.add(c.google); continue; }
    lista.push({ id, nome: c.nome || id, google: c.google || null, page: c.page || null, ads: Array.isArray(c.ads) ? c.ads : [], gads: Array.isArray(c.gads) ? c.gads : [], whatsapp: c.whatsapp || null, zap_contatos: c.zap_contatos || "", manual: true });
    if (c.google) usados.add(c.google);
  }
  for (const [chave, e] of Object.entries(empresas)) {
    if (usados.has(chave) || manuais[chave]) continue;
    lista.push({ id: chave, nome: e.nome || chave, google: chave, page: null, ads: [], gads: [], whatsapp: e.whatsapp || null, auto: "google" });
  }
  lista.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const CL = painel("CLIENTES"), CM = painel("CONTAS_META");
  if (!Array.isArray(CL)) { setTimeout(montar, 300); return; } // o painel ainda está carregando
  if (Array.isArray(CL)) { CL.length = 0; CL.push(...lista); }
  if (Array.isArray(CM)) { CM.length = 0; CM.push(...lista.filter((c) => c.ads.length).map((c) => ({ cliente: c.nome, contas: c.ads }))); }
  try { const r = painel("render"); if (typeof r === "function") r(); } catch (e) {}
}

export function iniciarClientes() {
  db.collection("clientes").onSnapshot((q) => { manuais = {}; q.docs.forEach((d) => { manuais[d.id] = d.data(); }); montar(); });
  db.collection("empresas").onSnapshot((q) => { empresas = {}; q.docs.forEach((d) => { empresas[d.id] = d.data(); }); montar(); });
  db.doc("meta/contas").onSnapshot((d) => { const m = d && d.exists ? d.data() : null; paginas = (m && Array.isArray(m.contas)) ? m.contas : []; montar(); });
}

/* ---------- formulário: adicionar / editar ---------- */
function formulario(id) {
  const CL = painel("CLIENTES") || [];
  const atual = id ? CL.find((c) => c.id === id) : null;
  const usadosGoogle = new Set(CL.filter((c) => c.google && c.id !== id).map((c) => c.google));
  const opcoesG = Object.entries(empresas).filter(([k]) => !usadosGoogle.has(k))
    .map(([k, e]) => `<option value="${esc(k)}" ${atual && atual.google === k ? "selected" : ""}>${esc(e.nome || k)}</option>`).join("");
  const campo = (rot, html, dica) => `<label style="display:block;text-align:left;margin-top:10px"><span class="pq" style="font-weight:700">${rot}</span>${html}${dica ? `<div class="pq" style="opacity:.75">${dica}</div>` : ""}</label>`;
  const inp = (idc, val, ph, extra = "") => `<input id="${idc}" value="${esc(val || "")}" placeholder="${esc(ph)}" ${extra} style="width:100%;height:44px;border-radius:12px;border:1px solid var(--borda);background:var(--bg);color:var(--txt);padding:0 12px;margin-top:4px">`;
  let el = document.getElementById("jmCliForm");
  if (!el) { el = document.createElement("div"); el.id = "jmCliForm"; el.className = "jm-login"; document.body.appendChild(el); }
  el.innerHTML = `<div class="jm-login-c" style="max-height:92vh;overflow:auto">
    <h2 style="margin:0 0 4px">${atual ? "Editar cliente" : "Adicionar cliente"}</h2>
    <div class="pq">${atual && atual.auto ? "Este cliente veio sozinho do Google. Complete as outras ligações." : "Ligue o que o cliente tiver. O resto aparece sozinho quando a conexão existir."}</div>
    ${campo("Nome da empresa *", inp("jmCliNome", atual ? atual.nome : "", "Ex.: Clínica Sorriso"))}
    ${campo("WhatsApp da empresa", inp("jmCliZap", atual ? atual.whatsapp : "", "11 99999-9999", 'inputmode="tel"'), "Só para mandar resumo, resultado e cobrança desse cliente (cada um só recebe o que é dele).")}
    ${campo("Google Meu Negócio", `<select id="jmCliGoogle" style="width:100%;height:44px;border-radius:12px;border:1px solid var(--borda);background:var(--bg);color:var(--txt);margin-top:4px"><option value="">— não ligar —</option>${opcoesG}</select>`, Object.keys(empresas).length ? "Lista dos perfis que a sua conta do Google administra." : "Nenhum perfil do Google encontrado ainda.")}
    ${campo("Página do Facebook / Instagram", `<select id="jmCliPageSel" style="width:100%;height:44px;border-radius:12px;border:1px solid var(--borda);background:var(--bg);color:var(--txt);margin-top:4px"><option value="">— escolher da sua Meta —</option>${paginas.filter((p) => !CL.some((c) => c.page === p.page_id && c.id !== id) || (atual && atual.page === p.page_id)).map((p) => `<option value="${esc(p.page_id)}" ${atual && atual.page === p.page_id ? "selected" : ""}>${esc(p.nome)}${p.ig_user ? " (@" + esc(p.ig_user) + ")" : ""}</option>`).join("")}</select>` + inp("jmCliPage", atual ? atual.page : "", "ou cole o ID da página", 'inputmode="numeric"'), "Com a página ligada, o Instagram dela aparece na aba Postagem.")}
    ${campo("Como aparece no seu WhatsApp", inp("jmCliZapContatos", atual ? (atual.zap_contatos || "") : "", "Ex.: Dr. Marcos Quiro, 11 98888-7777"), "Nomes ou outros números desse cliente no seu WhatsApp (separe por vírgula). O Jarvis usa para reconhecer as mensagens dele.")}
    ${campo("Contas do Google Ads", inp("jmCliGads", atual ? (atual.gads || []).join(", ") : "", "Ex.: 321-358-8409", 'inputmode="numeric"'), "Precisa ter o script Jarvis AGK instalado na conta. Se tiver mais de uma, separe por vírgula.")}
    ${campo("Contas de anúncio da Meta", inp("jmCliAds", atual ? (atual.ads || []).join(", ") : "", "Ex.: 1241216923333395", 'inputmode="numeric"'), "Se tiver mais de uma, separe por vírgula.")}
    ${!atual && Object.entries(manuais).some(([, c]) => c.removido) ? `<div style="text-align:left;margin-top:14px"><span class="pq" style="font-weight:700">Ou traga de volta um que você tirou:</span><div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${Object.entries(manuais).filter(([, c]) => c.removido).map(([k, c]) => `<button class="btn" style="height:34px;font-size:13px;padding:0 10px" data-jm-cli-voltar="${esc(k)}">↩ ${esc(c.nome || k)}</button>`).join("")}</div></div>` : ""}
    <button class="btn pri" id="jmCliSalvar" data-id="${esc(id || "")}" style="margin-top:14px">Salvar</button>
    ${atual ? `<button class="btn" id="jmCliRemover" data-id="${esc(id)}" style="color:var(--red)">Remover cliente</button>` : ""}
    <button class="btn" id="jmCliFechar">Cancelar</button></div>`;
  setTimeout(() => document.getElementById("jmCliNome")?.focus(), 50);
}
export const abrirCliente = (id) => formulario(id || null);

document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-jm-cli-novo], [data-jm-cli-editar], [data-jm-cli-voltar], #jmCliSalvar, #jmCliRemover, #jmCliFechar"); if (!b) return;
  const toast = (t) => { try { painel("toast")(t, true); } catch (x) {} };
  const fechar = () => document.getElementById("jmCliForm")?.remove();
  if (b.dataset.jmCliNovo !== undefined) { e.stopPropagation(); formulario(null); return; }
  if (b.dataset.jmCliEditar) { e.stopPropagation(); formulario(b.dataset.jmCliEditar); return; }
  if (b.id === "jmCliFechar") { fechar(); return; }
  if (b.dataset.jmCliVoltar) { const id = b.dataset.jmCliVoltar; await db.doc("clientes/" + id).set({ removido: false, voltou_em: new Date().toISOString() }, { merge: true }); fechar(); toast((manuais[id]?.nome || "Cliente") + " voltou para a lista."); return; }
  const val = (i) => (document.getElementById(i) || {}).value || "";
  if (b.id === "jmCliSalvar") {
    const nome = val("jmCliNome").trim().slice(0, 80);
    if (nome.length < 2) { toast("Coloque o nome da empresa."); return; }
    const zap = soNumeros(val("jmCliZap"));
    if (zap && (zap.length < 10 || zap.length > 13)) { toast("O WhatsApp parece errado. Use DDD + número."); return; }
    const page = soNumeros(val("jmCliPage")) || soNumeros(val("jmCliPageSel"));
    const gads = String(val("jmCliGads")).split(/[\s,;]+/).map(soNumeros).filter((x) => x.length === 10);
    const dados = { nome, whatsapp: zap ? (zap.length <= 11 ? "55" + zap : zap) : null, google: val("jmCliGoogle") || null, page: page || null, ads: ids(val("jmCliAds")), gads, zap_contatos: String(val("jmCliZapContatos") || "").slice(0, 500), removido: false, atualizado: new Date().toISOString() };
    let id = b.dataset.id;
    if (!id) { id = slug(nome); const CL = painel("CLIENTES") || []; if (CL.some((c) => c.id === id)) id = id + Date.now().toString(36).slice(-4); dados.criado = new Date().toISOString(); }
    await db.doc("clientes/" + id).set(dados, { merge: true });
    fechar(); toast(b.dataset.id ? "Cliente atualizado." : "Cliente adicionado.");
    return;
  }
  if (b.id === "jmCliRemover") {
    const id = b.dataset.id, cl = (painel("CLIENTES") || []).find((c) => c.id === id); if (!cl) return;
    let ok = false;
    try { ok = await painel("confirmar")(`Remover ${cl.nome} da lista de clientes?\n\nO histórico fica guardado e dá para adicionar de novo depois.`, "Remover", true); } catch (x) {}
    if (!ok) return;
    await db.doc("clientes/" + id).set({ nome: cl.nome, google: cl.google || null, page: cl.page || null, ads: cl.ads || [], removido: true, removido_em: new Date().toISOString() }, { merge: true });
    fechar(); try { const S = painel("S"); if (S && S.cli === id) { S.cli = null; painel("ir")("clientes"); } } catch (x) {}
    toast("Cliente removido da lista.");
  }
});
