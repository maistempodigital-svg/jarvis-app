// Voz do Jarvis. Três tipos de voz, todas grátis e só do Brasil (pt-BR):
//  - "piper:*"    vozes offline que rodam dentro do app (padrão: Faber, estilo Jarvis)
//  - "pc:*"       vozes do Windows/navegador (o painel já cuida dessas)
// O "estilo Jarvis" (grave, pausado, leve efeito metálico) é aplicado nas vozes offline.
import { VOZES_PIPER, sintetizar, vozBaixada, baixarVoz, precarregar } from "./piper.js";
import { config } from "./config.js";
import { ehAndroid } from "./plataforma.js";

const ouvintes = new Set();
let estado = "idle";
function mudarEstado(s) { estado = s; ouvintes.forEach((f) => { try { f({ state: s }); } catch (e) {} }); }

/* ---------- lista de vozes ---------- */
export function vozesExtras() { return (config().vozesExtras || []).map((v) => ({ id: "piper:extra:" + v.nome, nome: v.nome, sub: "Voz baixada por link · offline", onnx: v.onnx })); }
export function todasPiper() { return [...VOZES_PIPER, ...vozesExtras()]; }

/** Lista no formato do painel: [id-sem-prefixo, nome, legenda]. Só a voz do Jarvis (outras: combinar com o Claude). */
export function listaParaPainel() { return todasPiper().map((v) => [v.id, v.nome, v.sub]); }

/* ---------- efeito "estilo Jarvis" ---------- */
let ctx = null;
function audio() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === "suspended") ctx.resume(); return ctx; }

// Estilo Jarvis: voz mais grave sem ficar lenta (gera um pouco mais rápido e toca mais grave),
// presença de "computador" (eco metálico bem curto) e uma sala discreta (reverberação leve).
const GRAVE = 0.88;
let sala = null;
function impulsoSala(a) {
  if (sala) return sala;
  const dur = 0.45, n = Math.floor(a.sampleRate * dur), buf = a.createBuffer(2, n, a.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2); }
  return (sala = buf);
}
function tocar(amostras, taxa) {
  return new Promise((pronto) => {
    const a = audio();
    const buf = a.createBuffer(1, amostras.length, taxa);
    buf.copyToChannel(amostras instanceof Float32Array ? amostras : Float32Array.from(amostras), 0);
    const fonte = a.createBufferSource(); fonte.buffer = buf;
    let saida = fonte;
    if (config().efeitoJarvis) {
      fonte.playbackRate.value = GRAVE;
      const limpa = a.createBiquadFilter(); limpa.type = "highpass"; limpa.frequency.value = 85;
      const corpo = a.createBiquadFilter(); corpo.type = "lowshelf"; corpo.frequency.value = 220; corpo.gain.value = 3;
      const presenca = a.createBiquadFilter(); presenca.type = "peaking"; presenca.frequency.value = 2600; presenca.Q.value = 0.9; presenca.gain.value = 3.5;
      fonte.connect(limpa); limpa.connect(corpo); corpo.connect(presenca);
      const soma = a.createGain();
      const seco = a.createGain(); seco.gain.value = 0.9; presenca.connect(seco); seco.connect(soma);
      const atraso = a.createDelay(); atraso.delayTime.value = 0.0075;
      const volta = a.createGain(); volta.gain.value = 0.22;
      const metal = a.createGain(); metal.gain.value = 0.16;
      presenca.connect(atraso); atraso.connect(volta); volta.connect(atraso); atraso.connect(metal); metal.connect(soma);
      const rev = a.createConvolver(); rev.buffer = impulsoSala(a);
      const ambiente = a.createGain(); ambiente.gain.value = 0.14;
      presenca.connect(rev); rev.connect(ambiente); ambiente.connect(soma);
      const limite = a.createDynamicsCompressor(); limite.threshold.value = -10; limite.ratio.value = 4;
      soma.connect(limite); saida = limite;
    }
    saida.connect(a.destination);
    fonte.onended = () => setTimeout(pronto, 60);
    atual = fonte;
    fonte.start();
  });
}

/* ---------- fala ---------- */
let atual = null, geracao = 0;
const frases = (t) => (String(t).replace(/\s+/g, " ").match(/[^.!?;:]+[.!?;:]*/g) || []).map((s) => s.trim()).filter(Boolean);

export function calar() { geracao++; try { atual && atual.stop(); } catch (e) {} atual = null; try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (e) {} mudarEstado("idle"); }

export async function falar(texto, opcoes = {}) {
  const id = String(opcoes.voice || "piper:faber");
  calar(); const minha = ++geracao;
  mudarEstado("speaking");
  try {
    const voz = todasPiper().find((v) => v.id === id) || VOZES_PIPER[0];
    // voz do Jarvis ainda baixando: a resposta fica só por escrito (não troca para outra voz)
    if (!(await vozBaixada(voz))) return;
    const partes = frases(texto);
    try {
      // gera a próxima frase enquanto a atual toca (começa a falar mais rápido)
      const vel = config().velocidade / (config().efeitoJarvis ? GRAVE : 1); // compensa o "mais grave" para não ficar arrastado
    let proxima = partes.length ? sintetizar(voz, partes[0], vel) : null;
      for (let i = 0; i < partes.length; i++) {
        const a = await proxima; if (minha !== geracao) return;
        proxima = i + 1 < partes.length ? sintetizar(voz, partes[i + 1], vel) : null;
        await tocar(a.amostras, a.taxa); if (minha !== geracao) return;
      }
    } catch (e) {
      console.warn("voz do Jarvis falhou:", e); // a resposta continua na tela
    }
  } finally { if (minha === geracao) mudarEstado("idle"); }
}

/** Objeto no formato que o painel espera de claude.use("tts"). */
export const tts = {
  speak: (t, o) => falar(t, o),
  stop: () => calar(),
  onState: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
  get state() { return estado; },
};

export { VOZES_PIPER, vozBaixada, baixarVoz, precarregar };
