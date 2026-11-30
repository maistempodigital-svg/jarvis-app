// Trabalhador da voz: roda a voz do Jarvis FORA da tela (em segundo plano),
// para o app não travar enquanto ele pensa no áudio.
import * as ort from "onnxruntime-web/wasm";
import { createPiperPhonemize } from "../vendor/piper_phonemize.mjs";

const CACHE = "jarvis-vozes-v1";
const base = () => new URL(".", self.location.href).href;
ort.env.wasm.wasmPaths = base() + "ort/";
ort.env.wasm.numThreads = 1;
ort.env.wasm.simd = true;

async function pegar(url) {
  const c = await caches.open(CACHE); const r = await c.match(url);
  if (r) return r.blob();
  const n = await fetch(url); if (!n.ok) throw new Error("voz não baixada (" + n.status + ")");
  const b = await n.blob(); try { await c.put(url, new Response(b)); } catch (e) {} return b;
}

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
async function sessao(voz) {
  if (sessoes.has(voz.onnx)) return sessoes.get(voz.onnx);
  const cfg = JSON.parse(await (await pegar(voz.onnx + ".json")).text());
  const modelo = await (await pegar(voz.onnx)).arrayBuffer();
  const s = { cfg, ses: await ort.InferenceSession.create(modelo) };
  sessoes.set(voz.onnx, s);
  return s;
}



/** Transforma texto em áudio (Float32 + taxa). velocidade < 1 = mais pausado. */
async function sintetizar(voz, texto, velocidade = 1) {
  const { cfg, ses } = await sessao(voz);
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

self.onmessage = async (ev) => {
  const { id, tipo, voz, texto, velocidade } = ev.data || {};
  try {
    if (tipo === "precarregar") { await fonemizador(); await sessao(voz); self.postMessage({ id, ok: true }); return; }
    const r = await sintetizar(voz, texto, velocidade);
    const amostras = r.amostras instanceof Float32Array ? r.amostras : Float32Array.from(r.amostras);
    self.postMessage({ id, ok: true, amostras, taxa: r.taxa }, [amostras.buffer]);
  } catch (e) { self.postMessage({ id, ok: false, erro: String((e && e.message) || e) }); }
};
