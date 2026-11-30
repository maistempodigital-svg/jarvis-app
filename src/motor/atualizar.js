// Atualização automática das telas e funções (sem reinstalar o app).
// O app lê um "manifesto" (um arquivinho com a versão nova e o link do pacote).
// Etapa 2: o manifesto e o pacote ficam no Supabase; o GitHub publica lá a cada mudança.
import { CapacitorUpdater } from "@capgo/capacitor-updater";
import { CapacitorHttp } from "@capacitor/core";
import { config } from "./config.js";
import { ehAndroid, ehPC } from "./plataforma.js";

export const VERSAO = typeof __VERSAO__ !== "undefined" ? __VERSAO__ : "0.0.0";

const maior = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };

export async function avisarQueAbriu() { if (ehAndroid()) { try { await CapacitorUpdater.notifyAppReady(); } catch (e) {} } }

// lê o manifesto pelo lado nativo (o GitHub não libera leitura direta pela tela)
async function lerManifesto(url) {
  if (ehAndroid()) { const r = await CapacitorHttp.get({ url, headers: { "Cache-Control": "no-cache" } }); return typeof r.data === "string" ? JSON.parse(r.data) : r.data; }
  if (ehPC()) return window.jarvisPC.lerManifesto(url);
  return (await fetch(url, { cache: "no-store" })).json();
}

/** Procura versão nova. Devolve { nova: false } ou { nova: true, versao, aplicada }. */
export async function procurarAtualizacao(aviso) {
  const url = config().urlAtualizacao;
  if (!url) return { nova: false, motivo: "endereço de atualização ainda não configurado (etapa 2)" };
  let m;
  try { m = await lerManifesto(url); }
  catch (e) { return { nova: false, motivo: "sem internet" }; }
  if (!m || !m.versao || !maior(m.versao, VERSAO)) return { nova: false };
  if (m.zip && !/^https:\/\/github\.com\/maistempodigital-svg\/jarvis-app\/releases\/download\//.test(m.zip)) return { nova: false, motivo: "pacote de origem não permitida" };
  if (ehAndroid() && m.zip) {
    const b = await CapacitorUpdater.download({ url: m.zip, version: m.versao });
    await CapacitorUpdater.next({ id: b.id }); // entra quando o app for aberto de novo
    aviso && aviso(`Jarvis ${m.versao} baixado. Feche e abra o app para usar.`);
    return { nova: true, versao: m.versao, aplicada: "ao reabrir" };
  }
  if (ehPC() && m.zip) {
    await window.jarvisPC.atualizarTelas(m.zip, m.versao);
    aviso && aviso(`Jarvis ${m.versao} instalado. Recarregando…`);
    setTimeout(() => location.reload(), 1500);
    return { nova: true, versao: m.versao, aplicada: "agora" };
  }
  return { nova: true, versao: m.versao, aplicada: "o link já abre sempre a versão nova" };
}
