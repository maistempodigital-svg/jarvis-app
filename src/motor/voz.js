// Voz do Jarvis — todas em português do Brasil, com revezamento automático:
//  1) a voz escolhida; 2) se falhar (sem internet, cota acabou, serviço bloqueou), a próxima que estiver configurada:
//     Microsoft (grátis) → Google (chave) → ElevenLabs (chave) → Piper (offline, sempre funciona).
//  Cada falha vai para o Registro de erros e aparece um aviso curto.
import { VOZES_PIPER, sintetizar, vozBaixada, baixarVoz, precarregar } from "./piper.js";
import { VOZES_MS, vozesMSFuncionando, disponivelMS, falarMicrosoft, falarGoogle, falarEleven } from "./nuvem.js";
import { lerChave } from "./cofre.js";
import { config } from "./config.js";
import { registrar } from "./registro.js";

const ouvintes = new Set();
let estado = "idle";
function mudarEstado(s) { estado = s; ouvintes.forEach((f) => { try { f({ state: s }); } catch (e) {} }); }

/* ---------- lista de vozes ---------- */
export function vozesExtras() { return (config().vozesExtras || []).map((v) => ({ id: "piper:extra:" + v.nome, nome: v.nome, sub: "Voz baixada por link · offline", onnx: v.onnx })); }
export function todasPiper() { return [...VOZES_PIPER, ...vozesExtras()]; }

/** Lista no formato do painel: [id-sem-prefixo, nome, legenda]. */
export function listaParaPainel() { return [...(disponivelMS() ? vozesMSFuncionando() : []), ...todasPiper()].map((v) => [v.id, v.nome, v.sub]); }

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
  const a = audio();
  const buf = a.createBuffer(1, amostras.length, taxa);
  buf.copyToChannel(amostras instanceof Float32Array ? amostras : Float32Array.from(amostras), 0);
  return tocarBuffer(buf, true);
}
async function tocarMp3(bytes) { const a = audio(); const buf = await a.decodeAudioData(bytes.slice(0)); return tocarBuffer(buf, false); }
function tocarBuffer(buf, mudarTom) {
  return new Promise((pronto) => {
    const a = audio();
    const fonte = a.createBufferSource(); fonte.buffer = buf;
    let saida = fonte;
    if (config().efeitoJarvis) {
      if (mudarTom) fonte.playbackRate.value = GRAVE;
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

// o Piper não entende contrações; troca antes de falar
const PIPER_TROCAS = [[/\bpra\b/gi, "para"], [/\bpras\b/gi, "para as"], [/\bpro\b/gi, "para o"], [/\bpros\b/gi, "para os"], [/\btá\b/gi, "está"], [/\btô\b/gi, "estou"], [/\bvc\b/gi, "você"], [/\bR\$\s?/g, "reais "], [/\bok\b/gi, "okei"]];
const paraPiper = (t) => PIPER_TROCAS.reduce((x, [de, para]) => x.replace(de, para), String(t));
const motorDe = (id) => String(id).split(":")[0];

async function falarPiper(id, texto, minha) {
  const voz = todasPiper().find((v) => v.id === id) || VOZES_PIPER[0];
  if (!(await vozBaixada(voz))) throw Object.assign(new Error("voz offline ainda baixando"), { code: "baixando" });
  const partes = frases(paraPiper(texto));
  const vel = config().velocidade / (config().efeitoJarvis ? GRAVE : 1);
  let proxima = partes.length ? sintetizar(voz, partes[0], vel) : null;
  for (let i = 0; i < partes.length; i++) {
    const a = await proxima; if (minha !== geracao) return;
    proxima = i + 1 < partes.length ? sintetizar(voz, partes[i + 1], vel) : null;
    await tocar(a.amostras, a.taxa); if (minha !== geracao) return;
  }
}
async function falarNuvem(id, texto, minha) {
  const m = motorDe(id), nome = String(id).slice(m.length + 1);
  const op = { velocidade: config().velocidade, grave: config().efeitoJarvis };
  const gerar = (t) => (m === "ms" ? falarMicrosoft(nome, t, op) : m === "google" ? falarGoogle(nome, t, op) : falarEleven(nome, t, op));
  // de 2 em 2 frases: começa a falar rápido e gera a próxima enquanto toca
  const fr = frases(texto), blocos = [];
  for (let i = 0; i < fr.length; i += 2) blocos.push(fr.slice(i, i + 2).join(" "));
  let proxima = blocos.length ? gerar(blocos[0]) : null;
  for (let i = 0; i < blocos.length; i++) {
    const bytes = await proxima; if (minha !== geracao) return;
    proxima = i + 1 < blocos.length ? gerar(blocos[i + 1]) : null;
    if (proxima) proxima.catch(() => {});
    await tocarMp3(bytes); if (minha !== geracao) return;
  }
}

/** Ordem de revezamento: a escolhida primeiro, depois as outras que estiverem prontas. */
async function ordemDeVozes(escolhida) {
  const c = config(), lista = [escolhida];
  if (c.revezar !== false) {
    if (disponivelMS()) { const ms = vozesMSFuncionando().map((v) => v.id); lista.push(ms.includes(c.vozMs) ? c.vozMs : "ms:pt-BR-AntonioNeural"); }
    if (c.vozGoogle && (await lerChave("google_tts"))) lista.push(c.vozGoogle);
    if (c.vozEleven && (await lerChave("elevenlabs"))) lista.push(c.vozEleven);
    lista.push("piper:faber");
  }
  return [...new Set(lista)];
}

let ultimoAviso = 0;
export async function falar(texto, opcoes = {}) {
  const id = String(opcoes.voice || "piper:faber");
  calar(); const minha = ++geracao;
  mudarEstado("speaking");
  try {
    const ordem = await ordemDeVozes(id);
    for (let i = 0; i < ordem.length; i++) {
      const v = ordem[i];
      try {
        if (motorDe(v) === "piper") await falarPiper(v, texto, minha);
        else await falarNuvem(v, texto, minha);
        return;
      } catch (e) {
        if (minha !== geracao) return;
        if (!(e && e.code === "baixando")) registrar("voz", `${v} falhou: ${(e && e.message) || e}`, e);
        if (i + 1 < ordem.length && Date.now() - ultimoAviso > 60000 && !(e && e.code === "baixando")) {
          ultimoAviso = Date.now();
          try { window.toast && window.toast("A voz escolhida falhou; usando outra. Veja Ajustes → Registro de erros.", true); } catch (x) {}
        }
      }
    }
  } finally { if (minha === geracao) mudarEstado("idle"); }
}

/** Ouvir uma voz específica (botão ▶ nos Ajustes), sem revezar: mostra o erro se falhar. */
export async function testarVoz(id, texto) {
  calar(); const minha = ++geracao; mudarEstado("speaking");
  try { if (motorDe(id) === "piper") await falarPiper(id, texto, minha); else await falarNuvem(id, texto, minha); }
  catch (e) { registrar("voz", `${id} falhou no teste: ${(e && e.message) || e}`, e); throw e; }
  finally { if (minha === geracao) mudarEstado("idle"); }
}

/** Objeto no formato que o painel espera de claude.use("tts"). */
export const tts = {
  speak: (t, o) => falar(t, o),
  stop: () => calar(),
  onState: (f) => { ouvintes.add(f); return () => ouvintes.delete(f); },
  get state() { return estado; },
};

export { VOZES_PIPER, VOZES_MS, vozBaixada, baixarVoz, precarregar };
