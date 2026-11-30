// Voz do Jarvis. Três tipos de voz, todas grátis e só do Brasil (pt-BR):
//  - "piper:*"    vozes offline que rodam dentro do app (padrão: Faber, estilo Jarvis)
//  - "aparelho:*" vozes do Google já instaladas no Android (Configurações → Voz do Google)
//  - "pc:*"       vozes do Windows/navegador (o painel já cuida dessas)
// O "estilo Jarvis" (grave, pausado, leve efeito metálico) é aplicado nas vozes offline.
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { VOZES_PIPER, sintetizar, vozBaixada, baixarVoz } from "./piper.js";
import { config } from "./config.js";
import { ehAndroid } from "./plataforma.js";

const ouvintes = new Set();
let estado = "idle";
function mudarEstado(s) { estado = s; ouvintes.forEach((f) => { try { f({ state: s }); } catch (e) {} }); }

/* ---------- lista de vozes ---------- */
let vozesAparelho = [];
export async function carregarVozesAparelho() {
  if (!ehAndroid()) return [];
  try {
    const { voices } = await TextToSpeech.getSupportedVoices();
    vozesAparelho = (voices || []).map((v, i) => ({ ...v, indice: i })).filter((v) => /^pt[-_]BR$/i.test(v.lang || ""));
  } catch (e) { vozesAparelho = []; }
  return vozesAparelho;
}

export function vozesExtras() { return (config().vozesExtras || []).map((v) => ({ id: "piper:extra:" + v.nome, nome: v.nome, sub: "Voz baixada por link · offline", onnx: v.onnx })); }
export function todasPiper() { return [...VOZES_PIPER, ...vozesExtras()]; }

/** Lista no formato do painel: [id-sem-prefixo, nome, legenda]. O painel guarda como "claude:" + id. */
export function listaParaPainel() {
  const l = todasPiper().map((v) => [v.id, v.nome, v.sub]);
  vozesAparelho.forEach((v) => {
    const nome = String(v.name || v.voiceURI || "Voz do Google").replace(/^pt-br-x-/i, "Google ").replace(/-(local|network)$/i, "");
    l.push(["aparelho:" + (v.voiceURI || v.name), nome, "Voz do Google no celular" + (v.localService === false ? " · precisa de internet" : " · offline")]);
  });
  return l;
}

/* ---------- efeito "estilo Jarvis" ---------- */
let ctx = null;
function audio() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); return ctx; }

function tocar(amostras, taxa) {
  return new Promise((pronto) => {
    const a = audio();
    const buf = a.createBuffer(1, amostras.length, taxa);
    buf.copyToChannel(amostras instanceof Float32Array ? amostras : Float32Array.from(amostras), 0);
    const fonte = a.createBufferSource(); fonte.buffer = buf;
    let saida = fonte;
    if (config().efeitoJarvis) {
      fonte.playbackRate.value = 0.96; // um pouco mais grave
      const seco = a.createGain(); seco.gain.value = 0.85;
      // "metálico": eco muito curto com realimentação (filtro pente)
      const atraso = a.createDelay(); atraso.delayTime.value = 0.011;
      const volta = a.createGain(); volta.gain.value = 0.32;
      const molhado = a.createGain(); molhado.gain.value = 0.28;
      const brilho = a.createBiquadFilter(); brilho.type = "highshelf"; brilho.frequency.value = 3200; brilho.gain.value = 3;
      const corpo = a.createBiquadFilter(); corpo.type = "lowshelf"; corpo.frequency.value = 180; corpo.gain.value = 2;
      fonte.connect(seco); fonte.connect(atraso); atraso.connect(volta); volta.connect(atraso); atraso.connect(molhado);
      const soma = a.createGain(); seco.connect(soma); molhado.connect(soma);
      soma.connect(corpo); corpo.connect(brilho); saida = brilho;
    }
    saida.connect(a.destination);
    fonte.onended = () => pronto();
    atual = fonte;
    fonte.start();
  });
}

/* ---------- fala ---------- */
let atual = null, geracao = 0;
const frases = (t) => (String(t).replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]*/g) || []).map((s) => s.trim()).filter(Boolean);

export function calar() { geracao++; try { atual && atual.stop(); } catch (e) {} atual = null; if (ehAndroid()) TextToSpeech.stop().catch(() => {}); try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {} mudarEstado("idle"); }

export async function falar(texto, opcoes = {}) {
  const id = String(opcoes.voice || "piper:faber");
  calar(); const minha = ++geracao;
  mudarEstado("speaking");
  try {
    if (id.startsWith("aparelho:")) {
      const uri = id.slice(9); if (!vozesAparelho.length) await carregarVozesAparelho();
      const v = vozesAparelho.find((x) => (x.voiceURI || x.name) === uri);
      await TextToSpeech.speak({ text: String(texto), lang: "pt-BR", rate: config().velocidade, pitch: config().efeitoJarvis ? 0.9 : 1, voice: v ? v.indice : undefined, category: "playback" });
      return;
    }
    const voz = todasPiper().find((v) => v.id === id) || VOZES_PIPER[0];
    // voz offline ainda baixando: fala já com a voz do aparelho (não deixa o Adriano esperando em silêncio)
    if (!(await vozBaixada(voz))) { await falarReserva(texto); return; }
    const partes = frases(texto);
    try {
      // gera a próxima frase enquanto a atual toca (começa a falar mais rápido)
      let proxima = partes.length ? sintetizar(voz, partes[0], config().velocidade) : null;
      for (let i = 0; i < partes.length; i++) {
        const a = await proxima; if (minha !== geracao) return;
        proxima = i + 1 < partes.length ? sintetizar(voz, partes[i + 1], config().velocidade) : null;
        await tocar(a.amostras, a.taxa); if (minha !== geracao) return;
      }
    } catch (e) {
      // voz offline ainda não baixada ou falhou: fala com a voz do aparelho para nunca ficar mudo
      console.warn("voz offline falhou, usando a do aparelho:", e);
      if (minha !== geracao) return;
      await falarReserva(texto);
    }
  } finally { if (minha === geracao) mudarEstado("idle"); }
}

async function falarReserva(texto) {
  if (ehAndroid()) { await TextToSpeech.speak({ text: String(texto), lang: "pt-BR", rate: config().velocidade, pitch: 0.9, category: "playback" }).catch(() => {}); return; }
  await new Promise((ok) => {
    try {
      const s = window.speechSynthesis; if (!s) return ok();
      const u = new SpeechSynthesisUtterance(String(texto)); u.lang = "pt-BR";
      const v = s.getVoices().find((x) => /^pt[-_]br/i.test(x.lang)); if (v) u.voice = v;
      u.onend = ok; u.onerror = ok; s.speak(u);
    } catch (e) { ok(); }
  });
}

/** Objeto no formato que o painel espera de claude.use("tts"). */
export const tts = {
  speak: (t, o) => falar(t, o),
  stop: () => calar(),
  onState: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
  get state() { return estado; },
};

export { VOZES_PIPER, vozBaixada, baixarVoz };
export const instalarVozesGoogle = () => (ehAndroid() ? TextToSpeech.openInstall() : Promise.resolve());
