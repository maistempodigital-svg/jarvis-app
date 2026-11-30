// Voz offline (Piper): roda dentro do app, sem internet depois de baixada, grátis.
// Aceita qualquer voz Piper por link (.onnx + .onnx.json) — é assim que a voz treinada do Adriano vai entrar.

const HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR";
export const VOZES_PIPER = [
  { id: "piper:faber", nome: "Jarvis (Faber)", sub: "Masculina · offline · estilo Jarvis", onnx: `${HF}/faber/medium/pt_BR-faber-medium.onnx` },
];

const CACHE = "jarvis-vozes-v1";
const base = () => new URL(".", document.baseURI).href;


async function doCache(url) {
  try { const c = await caches.open(CACHE); const r = await c.match(url); return r ? await r.blob() : null; } catch (e) { return null; }
}
async function baixar(url, progresso) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("não consegui baixar a voz (" + r.status + ")");
  const total = +(r.headers.get("content-length") || 0);
  const leitor = r.body && r.body.getReader();
  const pedacos = []; let lido = 0;
  if (leitor) for (;;) { const { done, value } = await leitor.read(); if (done) break; pedacos.push(value); lido += value.length; progresso && progresso(total ? lido / total : 0); }
  const blob = leitor ? new Blob(pedacos) : await r.blob();
  try { const c = await caches.open(CACHE); await c.put(url, new Response(blob)); } catch (e) {}
  return blob;
}
async function pegar(url, progresso) { return (await doCache(url)) || (await baixar(url, progresso)); }

export async function vozBaixada(voz) { return !!(await doCache(voz.onnx)) && !!(await doCache(voz.onnx + ".json")); }
export async function baixarVoz(voz, progresso) { await pegar(voz.onnx + ".json"); await pegar(voz.onnx, progresso); }
export async function apagarVoz(voz) { try { const c = await caches.open(CACHE); await c.delete(voz.onnx); await c.delete(voz.onnx + ".json"); } catch (e) {} trabalho && trabalho.terminate(); trabalho = null; }

// A voz é gerada num "trabalhador" em segundo plano (voz-trabalho.js): a tela nunca trava.
let trabalho = null, seq = 0;
const esperando = new Map();
function trabalhador() {
  if (trabalho) return trabalho;
  trabalho = new Worker(base() + "voz-trabalho.js");
  trabalho.onmessage = (ev) => { const d = ev.data || {}; const p = esperando.get(d.id); if (!p) return; esperando.delete(d.id); d.ok ? p.ok(d) : p.falha(new Error(d.erro)); };
  trabalho.onerror = (e) => { esperando.forEach((p) => p.falha(new Error("voz: " + (e.message || "erro")))); esperando.clear(); trabalho = null; };
  return trabalho;
}
function pedir(msg) { return new Promise((ok, falha) => { const id = ++seq; esperando.set(id, { ok, falha }); trabalhador().postMessage({ ...msg, id }); }); }
const so = (voz) => ({ id: voz.id, onnx: voz.onnx });

/** Deixa a voz carregada (a primeira fala sai rápida). */
export async function precarregar(voz) { if (!(await vozBaixada(voz))) return false; await pedir({ tipo: "precarregar", voz: so(voz) }); return true; }

/** Transforma texto em áudio (Float32 + taxa). velocidade < 1 = mais pausado. */
export async function sintetizar(voz, texto, velocidade = 1) {
  const r = await pedir({ tipo: "sintetizar", voz: so(voz), texto: String(texto), velocidade });
  return { amostras: r.amostras, taxa: r.taxa };
}
