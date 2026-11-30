// Microfone: transforma a fala do Adriano em texto. Grátis.
//  - Celular: reconhecimento de voz do próprio Android (Google), em pt-BR.
//  - Navegador (Chrome no notebook): reconhecimento de voz do Chrome.
//  - Programa do Windows: ditado do próprio Windows (tecla Windows + H) numa caixinha.
import { SpeechRecognition } from "@capacitor-community/speech-recognition";
import { ehAndroid, ehPC } from "./plataforma.js";

const finais = new Set();
const emitir = (text) => { text = String(text || "").trim(); if (text) finais.forEach((f) => { try { f({ text }); } catch (e) {} }); };
function erro(code, message) { const e = new Error(message); e.code = code; return e; }

let ultimoParcial = "", reconWeb = null, caixa = null, fimWeb = null, fimPC = null;

async function iniciarAndroid() {
  const p = await SpeechRecognition.checkPermissions().catch(() => ({}));
  if (p.speechRecognition !== "granted") {
    const r = await SpeechRecognition.requestPermissions().catch(() => ({}));
    if (r.speechRecognition !== "granted") throw erro("not_granted", "microfone recusado");
  }
  ultimoParcial = "";
  await SpeechRecognition.removeAllListeners().catch(() => {});
  await SpeechRecognition.addListener("partialResults", (d) => { if (d && d.matches && d.matches[0]) ultimoParcial = d.matches[0]; });
  SpeechRecognition.start({ language: "pt-BR", maxResults: 1, partialResults: true, popup: false })
    .then((r) => { if (r && r.matches && r.matches[0]) ultimoParcial = r.matches[0]; })
    .catch(() => {});
}
async function pararAndroid() {
  await SpeechRecognition.stop().catch(() => {});
  await new Promise((r) => setTimeout(r, 350)); // espera o último pedaço chegar
  emitir(ultimoParcial); ultimoParcial = "";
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
