// Voz offline (Piper): roda dentro do app, sem internet depois de baixada, grátis.
// Aceita qualquer voz Piper por link (.onnx + .onnx.json) — é assim que a voz treinada do Adriano vai entrar.
import * as ort from "onnxruntime-web/wasm";
import { createPiperPhonemize } from "../vendor/piper_phonemize.mjs";

const HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR";
export const VOZES_PIPER = [
  { id: "piper:faber", nome: "Jarvis (Faber)", sub: "Masculina · offline · estilo Jarvis", onnx: `${HF}/faber/medium/pt_BR-faber-medium.onnx` },
];

const CACHE = "jarvis-vozes-v1";
const base = () => new URL(".", document.baseURI).href;

ort.env.wasm.wasmPaths = base() + "ort/";
ort.env.wasm.numThreads = 1; // WebView do Android não libera várias threads
ort.env.wasm.simd = true;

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
export async function apagarVoz(voz) { try { const c = await caches.open(CACHE); await c.delete(voz.onnx); await c.delete(voz.onnx + ".json"); } catch (e) {} sessoes.delete(voz.onnx); }

// O "tradutor de texto para sons" é carregado UMA vez e reaproveitado em todas as frases (antes recarregava a cada frase).
let modulo = null, fila = Promise.resolve(), resposta = null;
async function fonemizador() {
  if (!modulo) modulo = createPiperPhonemize({
    noExitRuntime: true,
    print: (l) => { try { const ids = JSON.parse(l).phoneme_ids; const r = resposta; resposta = null; r && r.ok(ids); } catch (e) { const r = resposta; resposta = null; r && r.falha(e); } },
    printErr: (l) => { if (!/^\s*$/.test(l)) console.warn("piper:", l); },
    locateFile: (f) => base() + "piper/" + f.split("/").pop(),
  });
  return modulo;
}
function fonemas(texto, vozEspeak) {
  // uma frase por vez (o tradutor responde pela mesma saída)
  const tarefa = fila.then(async () => {
    const m = await fonemizador();
    return new Promise((ok, falha) => {
      resposta = { ok, falha };
      try { m.callMain(["-l", vozEspeak, "--input", JSON.stringify([{ text: texto }]), "--espeak_data", "/espeak-ng-data"]); }
      catch (e) { resposta = null; falha(e); }
      setTimeout(() => { if (resposta && resposta.ok === ok) { resposta = null; falha(new Error("tradutor de voz não respondeu")); } }, 8000);
    });
  });
  fila = tarefa.catch(() => {});
  return tarefa;
}

const sessoes = new Map();
async function sessao(voz, progresso) {
  if (sessoes.has(voz.onnx)) return sessoes.get(voz.onnx);
  const cfg = JSON.parse(await (await pegar(voz.onnx + ".json")).text());
  const modelo = await (await pegar(voz.onnx, progresso)).arrayBuffer();
  const s = { cfg, ses: await ort.InferenceSession.create(modelo) };
  sessoes.set(voz.onnx, s);
  return s;
}

/** Deixa a voz carregada na memória (a primeira fala sai rápida). */
export async function precarregar(voz) { if (!(await vozBaixada(voz))) return false; await fonemizador(); await sessao(voz); return true; }

/** Transforma texto em áudio (Float32 + taxa). velocidade < 1 = mais pausado. */
export async function sintetizar(voz, texto, velocidade = 1, progresso) {
  const { cfg, ses } = await sessao(voz, progresso);
  const ids = await fonemas(String(texto).trim(), (cfg.espeak && cfg.espeak.voice) || "pt-br");
  const inf = cfg.inference || {};
  const entradas = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor("float32", Float32Array.from([inf.noise_scale ?? 0.667, (inf.length_scale ?? 1) / velocidade, inf.noise_w ?? 0.8]), [3]),
  };
  if (cfg.speaker_id_map && Object.keys(cfg.speaker_id_map).length) entradas.sid = new ort.Tensor("int64", BigInt64Array.from([0n]), [1]);
  const saida = await ses.run(entradas);
  return { amostras: saida.output.data, taxa: cfg.audio.sample_rate };
}
