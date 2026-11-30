// Voz offline (Piper): roda dentro do app, sem internet depois de baixada, grátis.
// Aceita qualquer voz Piper por link (.onnx + .onnx.json) — é assim que a voz treinada do Adriano vai entrar.
import * as ort from "onnxruntime-web/wasm";
import { createPiperPhonemize } from "../vendor/piper_phonemize.mjs";

const HF = "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR";
export const VOZES_PIPER = [
  { id: "piper:faber", nome: "Faber", sub: "Masculina · offline · estilo Jarvis", onnx: `${HF}/faber/medium/pt_BR-faber-medium.onnx` },
  { id: "piper:cadu", nome: "Cadu", sub: "Masculina · offline", onnx: `${HF}/cadu/medium/pt_BR-cadu-medium.onnx` },
  { id: "piper:jeff", nome: "Jeff", sub: "Masculina · offline", onnx: `${HF}/jeff/medium/pt_BR-jeff-medium.onnx` },
  { id: "piper:edresson", nome: "Edresson", sub: "Masculina · offline · leve", onnx: `${HF}/edresson/low/pt_BR-edresson-low.onnx` },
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

let fonemizador = null;
async function fonemas(texto, vozEspeak) {
  if (!fonemizador) fonemizador = createPiperPhonemize;
  return new Promise(async (ok, falha) => {
    try {
      const m = await fonemizador({
        print: (l) => { try { ok(JSON.parse(l).phoneme_ids); } catch (e) { falha(e); } },
        printErr: (l) => { if (!/^\s*$/.test(l)) console.warn("piper:", l); },
        locateFile: (f) => base() + "piper/" + f.split("/").pop(),
      });
      m.callMain(["-l", vozEspeak, "--input", JSON.stringify([{ text: texto }]), "--espeak_data", "/espeak-ng-data"]);
    } catch (e) { falha(e); }
  });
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
