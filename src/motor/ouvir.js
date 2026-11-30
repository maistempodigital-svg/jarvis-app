// Microfone: transforma a fala do Adriano em texto. Grátis.
//  - Celular: "Ouvido" próprio (plugins/ouvido): ouve enquanto o botão está apertado,
//    sem bipe e sem cortar nas pausas, mostrando o texto ao vivo.
//  - Navegador (Chrome no notebook): reconhecimento de voz do Chrome.
//  - Programa do Windows: ditado do próprio Windows (tecla Windows + H) numa caixinha.
import { Ouvido } from "capacitor-ouvido-agk";
import { ehAndroid, ehPC } from "./plataforma.js";

const finais = new Set();
const emitir = (text) => { text = String(text || "").trim(); if (text) finais.forEach((f) => { try { f({ text }); } catch (e) {} }); };
function erro(code, message) { const e = new Error(message); e.code = code; return e; }

let ultimoParcial = "", reconWeb = null, caixa = null, fimWeb = null, fimPC = null;

/* legenda ao vivo do que o Adriano está falando */
let legenda = null;
function mostrarLegenda(t) {
  if (!legenda) { legenda = document.createElement("div"); legenda.className = "jm-legenda"; document.body.appendChild(legenda); }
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

function iniciarPC() {
  // O ditado do Windows (Windows + H) escreve em qualquer caixa de texto.
  caixa = document.createElement("div");
  caixa.className = "jm-ditado";
  caixa.innerHTML = `<div class="jm-ditado-c"><b>Fale com o Jarvis</b><div class="jm-pq">Aperte <kbd>Windows</kbd> + <kbd>H</kbd> e fale. Depois solte o botão do Jarvis ou toque em Pronto.</div><textarea rows="3" placeholder="O que você falar aparece aqui…"></textarea><button type="button">Pronto</button></div>`;
  document.body.appendChild(caixa);
  const ta = caixa.querySelector("textarea"); setTimeout(() => ta.focus(), 50);
  caixa.querySelector("button").onclick = () => fecharPC();
}
function fecharPC() { if (!caixa) return; const t = caixa.querySelector("textarea").value; caixa.remove(); caixa = null; emitir(t); const f = fimPC; fimPC = null; f && f(); }
/* soltar o botão não fecha a caixa: espera o Adriano tocar em Pronto (o ditado do Windows é mais lento) */
function pararPC() { if (!caixa) return Promise.resolve(); return new Promise((ok) => { fimPC = ok; }); }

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
