// Microfone: transforma a fala do Adriano em texto. Grátis.
//  - Celular: "Ouvido" próprio (plugins/ouvido): ouve enquanto o botão está apertado,
//    sem bipe e sem cortar nas pausas, mostrando o texto ao vivo.
//  - Navegador (Chrome no notebook): reconhecimento de voz do Chrome.
//  - Programa do Windows: gravador próprio — segura o microfone, fala, solta; o próprio PC entende
//    (Whisper offline, grátis), mostrando o texto ao vivo enquanto você fala.
import { Ouvido } from "capacitor-ouvido-agk";
import { ehAndroid, ehPC } from "./plataforma.js";
import { config } from "./config.js";

const finais = new Set();
const emitir = (text) => { text = String(text || "").trim(); if (text) finais.forEach((f) => { try { f({ text }); } catch (e) {} }); };
function erro(code, message) { const e = new Error(message); e.code = code; return e; }

let ultimoParcial = "", reconWeb = null, caixa = null, fimWeb = null, fimPC = null;

/* legenda ao vivo do que o Adriano está falando */
let legenda = null;
function mostrarLegenda(t) {
  if (config().legendaVoz === false) return; // desligada em Ajustes
  if (!legenda) { legenda = document.createElement("div"); legenda.className = "jm-legenda"; document.body.appendChild(legenda); }
  /* escrita discreta logo acima da barra de digitar (igual ao ditado do Claude) */
  try { const cx = document.getElementById("cmd"); const r = cx && cx.getBoundingClientRect(); if (r && r.width) { legenda.style.left = r.left + "px"; legenda.style.width = r.width + "px"; legenda.style.transform = "none"; legenda.style.bottom = (window.innerHeight - r.top + 6) + "px"; } } catch (e) {}
  legenda.textContent = t || "Pode falar…";
}
function tirarLegenda() { if (legenda) { legenda.remove(); legenda = null; } }

let ouvintesAndroid = [];
async function iniciarAndroid() {
  ouvintesAndroid.forEach((h) => h.remove && h.remove()); ouvintesAndroid = [];
  ouvintesAndroid.push(await Ouvido.addListener("parcial", (d) => mostrarLegenda(d && d.texto)));
  ouvintesAndroid.push(await Ouvido.addListener("erro", () => mostrarLegenda("Não entendi, pode repetir…")));
  mostrarLegenda("");
  try { await Ouvido.iniciar(); }
  catch (e) { tirarLegenda(); throw erro(e.code === "not_granted" || /recusado/.test(e.message || "") ? "not_granted" : "sem_microfone", e.message); }
}
async function pararAndroid() {
  let texto = "";
  try { texto = ((await Ouvido.parar()) || {}).texto || ""; } catch (e) {}
  tirarLegenda();
  ouvintesAndroid.forEach((h) => h.remove && h.remove()); ouvintesAndroid = [];
  emitir(texto);
}

function iniciarWeb() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) throw erro("sem_microfone", "este navegador não reconhece voz");
  reconWeb = new R(); reconWeb.lang = "pt-BR"; reconWeb.continuous = true; reconWeb.interimResults = false;
  let texto = "";
  reconWeb.onresult = (ev) => { for (let i = ev.resultIndex; i < ev.results.length; i++) if (ev.results[i].isFinal) texto += " " + ev.results[i][0].transcript; };
  reconWeb.onend = () => { emitir(texto); texto = ""; const f = fimWeb; fimWeb = null; f && f(); };
  reconWeb.onerror = (ev) => { if (ev.error === "not-allowed") emitir(""); };
  reconWeb.start();
}

/* ---------- gravador do computador ---------- */
let pc = null; // { fluxo, ctx, no, pedacos, total, timer, ocupado }
const juntar = (pedacos, total) => { const out = new Float32Array(total); let o = 0; for (const p of pedacos) { out.set(p, o); o += p.length; } return out; };
async function iniciarPC() {
  const est = await window.jarvisPC.ouvidoEstado().catch(() => ({}));
  let fluxo;
  try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
  catch (e) { throw erro("not_granted", "microfone bloqueado (Windows → Configurações → Privacidade → Microfone)"); }
  const ctx = new AudioContext({ sampleRate: 16000 });
  const fonte = ctx.createMediaStreamSource(fluxo);
  const no = ctx.createScriptProcessor(4096, 1, 1);
  pc = { fluxo, ctx, no, pedacos: [], total: 0, ocupado: false, timer: null, ultimoParcial: "" };
  no.onaudioprocess = (ev) => { if (!pc) return; const d = new Float32Array(ev.inputBuffer.getChannelData(0)); pc.pedacos.push(d); pc.total += d.length; };
  fonte.connect(no); no.connect(ctx.destination);
  mostrarLegenda(est.pronto ? "" : "Pode falar… (preparando o ouvido na primeira vez)");
  // texto ao vivo: a cada 2,5 s entende o que já foi falado
  pc.timer = setInterval(async () => {
    if (!pc || pc.ocupado || pc.total < 16000) return;
    pc.ocupado = true;
    try { const r = await window.jarvisPC.ouvidoTranscrever(juntar(pc.pedacos, pc.total)); if (pc && r.texto) { pc.ultimoParcial = r.texto; mostrarLegenda(r.texto); } } catch (e) {}
    if (pc) pc.ocupado = false;
  }, 2500);
}
async function pararPC() {
  if (!pc) return;
  const g = pc; pc = null;
  clearInterval(g.timer);
  try { g.no.disconnect(); g.fluxo.getTracks().forEach((t) => t.stop()); await g.ctx.close(); } catch (e) {}
  if (g.total < 16000 * 0.4) { tirarLegenda(); emitir(""); return; } // menos de meio segundo: nada falado
  mostrarLegenda((g.ultimoParcial ? g.ultimoParcial + " " : "") + "· entendendo…");
  let texto = "";
  try { texto = (await window.jarvisPC.ouvidoTranscrever(juntar(g.pedacos, g.total))).texto || ""; }
  catch (e) { texto = g.ultimoParcial || ""; }
  tirarLegenda();
  emitir(texto);
}
if (ehPC() && window.jarvisPC.ouvidoAoPreparar) {
  window.jarvisPC.ouvidoAoPreparar((d) => { if (legenda && d && !d.pronto && d.progresso) legenda.textContent = "Preparando o ouvido (só na primeira vez)… " + Math.round(d.progresso * 100) + "%"; });
}

/** Objeto no formato que o painel espera de claude.use("dictation"). */
export const ditado = {
  async start() { if (ehAndroid()) return iniciarAndroid(); if (ehPC()) return iniciarPC(); return iniciarWeb(); },
  async stop() {
    if (ehAndroid()) return pararAndroid();
    if (ehPC()) return pararPC();
    if (!reconWeb) return;
    const fim = new Promise((ok) => { fimWeb = ok; setTimeout(ok, 2500); });
    try { reconWeb.stop(); } catch (e) {}
    await fim; reconWeb = null;
  },
  onFinal(f) { finais.add(f); return () => finais.delete(f); },
};
