// Atualização automática das telas e funções (sem reinstalar o app).
// O app lê um "manifesto" (um arquivinho com a versão nova e o link do pacote).
// Etapa 2: o manifesto e o pacote ficam no Supabase; o GitHub publica lá a cada mudança.
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { CapacitorHttp } from "@capacitor/core";
import { config } from "./config.js";
import { ehAndroid, ehPC } from "./plataforma.js";

export const VERSAO = typeof __VERSAO__ !== "undefined" ? __VERSAO__ : "0.0.0";

const maior = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

let avisado = false;
export async function avisarQueAbriu() { if (avisado || !ehAndroid()) return; avisado = true; try { await CapacitorUpdater.notifyAppReady(); } catch (e) { avisado = false; } }

// lê o manifesto pelo lado nativo (o GitHub não libera leitura direta pela tela)
async function lerManifesto(url) {
  if (ehAndroid()) { const r = await CapacitorHttp.get({ url: url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), headers: { "Cache-Control": "no-cache" }, responseType: "text" }); if (r.status && r.status >= 400) throw new Error("manifesto " + r.status); return typeof r.data === "string" ? JSON.parse(r.data) : r.data; }
  if (ehPC()) return window.jarvisPC.lerManifesto(url);
  return (await fetch(url, { cache: "no-store" })).json();
}

// não atualiza no meio de uma conversa (ouvindo, pensando ou falando)
function ocupado() { try { const S = (0, eval)("S"); return !!(S && (S.fase === "ouvindo" || S.fase === "pensando" || S.falando)); } catch (e) { return false; } }

/** Depois de atualizar: o Jarvis apresenta as novidades num holograma e fala. */
export async function apresentarNovidades() {
  let visto = ""; try { visto = localStorage.getItem("jmVersaoVista") || ""; } catch (e) {}
  try { localStorage.setItem("jmVersaoVista", VERSAO); } catch (e) {}
  if (!visto || !maior(VERSAO, visto)) return; // primeira instalação ou mesma versão: nada a apresentar
  let n = {}; try { n = await (await fetch("novidades.json", { cache: "no-store" })).json(); } catch (e) { return; }
  const itens = (n.itens || []).slice(0, 8); if (!itens.length) return;
  setTimeout(() => {
    try { const abrir = (0, eval)("holoAbrir"); if (typeof abrir === "function") abrir({ tipo: "livre", titulo: (n.titulo || "Novidades") + " · " + VERSAO, agente: "JARVIS", itens, texto: "Atualização concluída. Veja o que melhorou:" }); } catch (e) {}
    try { const f = (0, eval)("falar"); if (typeof f === "function") f("Atualização concluída, Adriano. Agora " + itens.slice(0, 3).map((x) => x.split(":")[0].toLowerCase()).join("; ") + ". Os detalhes estão no holograma."); } catch (e) {}
  }, 3500);
}

/* O app quase nunca é fechado de verdade (fica em segundo plano no celular e perto do relógio no PC).
   Por isso a atualização não espera "reabrir": aplica assim que o Jarvis estiver livre (sem ouvir, pensar ou falar). */
let pendente = null;
function aplicarQuandoLivre(versao, anunciar, aplicar) {
  if (pendente) clearInterval(pendente.timer);
  pendente = { versao, livre: 0 };
  const tentar = async () => {
    if (ocupado() || document.visibilityState === "hidden" && !ehPC()) { pendente.livre = 0; return; }
    if (++pendente.livre < 2) return; // livre por uns segundos seguidos
    clearInterval(pendente.timer);
    try { if (document.visibilityState === "visible") await anunciar(); await aplicar(); } catch (e) { pendente = null; }
  };
  pendente.timer = setInterval(tentar, 3000); tentar();
  // voltou para a tela com atualização esperando: tenta na hora
  document.addEventListener("visibilitychange", () => { if (pendente && document.visibilityState === "visible") tentar(); });
}

/** Procura versão nova. Devolve { nova: false } ou { nova: true, versao, aplicada }. */
export async function procurarAtualizacao(aviso) {
  const url = config().urlAtualizacao;
  if (!url) return { nova: false, motivo: "endereço de atualização ainda não configurado (etapa 2)" };
  let m;
  if (!ehAndroid() && !ehPC()) return { nova: false, link: true };
  try { m = await lerManifesto(url); }
  catch (e) { return { nova: false, motivo: "sem internet" }; }
  if (!m || !m.versao || !maior(m.versao, VERSAO)) return { nova: false };
  if (m.zip && !/^https:\/\/github\.com\/maistempodigital-svg\/jarvis-app\/releases\/download\//.test(m.zip)) return { nova: false, motivo: "pacote de origem não permitida" };
  const anunciar = () => new Promise((ok) => {
    const fala = "Adriano, vou aplicar uma atualização de melhoria para o nosso sistema ficar cada vez melhor. Volto em instantes.";
    aviso && aviso("Atualizando o Jarvis para a versão " + m.versao + "…");
    try { const f = (0, eval)("falar"); if (typeof f === "function") f(fala); } catch (e) {}
    setTimeout(ok, 7000);
  });
  if (pendente && pendente.versao === m.versao) return { nova: true, versao: m.versao, aplicada: "assim que o Jarvis terminar de falar" };
  if (ehAndroid() && m.zip) {
    const b = await CapacitorUpdater.download({ url: m.zip, version: m.versao });
    await CapacitorUpdater.next({ id: b.id }); // garante que entra na próxima abertura, mesmo se algo interromper
    aplicarQuandoLivre(m.versao, anunciar, () => CapacitorUpdater.set({ id: b.id }));
    return { nova: true, versao: m.versao, aplicada: "agora" };
  }
  if (ehPC() && m.zip) {
    await window.jarvisPC.atualizarTelas(m.zip, m.versao);
    aplicarQuandoLivre(m.versao, anunciar, () => location.reload());
    return { nova: true, versao: m.versao, aplicada: "agora" };
  }
  return { nova: true, versao: m.versao, aplicada: "o link já abre sempre a versão nova" };
}

/** No link (navegador): limpa o que o navegador guardou e recarrega a página com a versão mais nova. */
export async function recarregarLink(aviso) {
  aviso && aviso("Buscando a versão mais nova do link…");
  try { if (window.caches) for (const k of await caches.keys()) if (!/vozes/.test(k)) await caches.delete(k); } catch (e) {}
  try { if (navigator.serviceWorker) for (const r of await navigator.serviceWorker.getRegistrations()) await r.update(); } catch (e) {}
  const u = new URL(location.href); u.searchParams.set("v", Date.now().toString(36));
  setTimeout(() => location.replace(u.toString()), 600);
}
