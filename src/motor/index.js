// MOTOR DO JARVIS — liga a tela do Jarvis (a mesma do painel, com os hologramas) ao app.
// O painel pede as peças com claude.use("db" | "sample" | "tts" | "dictation" | "mcp" | "assets");
// aqui cada peça é entregue pelo app, sem depender do Claude.ai.
import { db } from "./db.js";
import { sample, testarChave } from "./cerebro.js";
import { tts, listaParaPainel, carregarVozesAparelho, todasPiper, vozBaixada, baixarVoz, instalarVozesGoogle, falar } from "./voz.js";
import { ditado } from "./ouvir.js";
import { mcp, arquivos } from "./conexoes.js";
import { lerChave, salvarChave } from "./cofre.js";
import { config, mudarConfig } from "./config.js";
import { VERSAO, avisarQueAbriu, procurarAtualizacao } from "./atualizar.js";
import { nomePlataforma, ehAndroid } from "./plataforma.js";
import { apagarVoz } from "./piper.js";

const PECAS = { db, sample, tts, dictation: ditado, mcp, assets: arquivos };
window.claude = { use: async (nome) => PECAS[nome] || null };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const avisar = (t) => { try { window.toast ? window.toast(t, true) : console.log(t); } catch (e) {} };
const redesenhar = () => { try { window.render && window.render(); } catch (e) {} };

const situacao = { temChave: false, baixadas: {}, baixando: {}, teste: "" };

async function atualizarSituacao() {
  situacao.temChave = !!(await lerChave("anthropic"));
  for (const v of todasPiper()) situacao.baixadas[v.id] = await vozBaixada(v);
  redesenhar();
}

/* ---------- bloco "Motor do Jarvis" dentro de Ajustes ---------- */
function blocoAjustes() {
  const c = config();
  const linhaVoz = (v) => {
    const b = situacao.baixando[v.id];
    const estado = b != null ? `Baixando ${Math.round(b * 100)}%` : situacao.baixadas[v.id] ? "Baixada ✓" : "Não baixada";
    return `<div class="card jm-linha"><div style="flex:1"><b>${esc(v.nome)}</b><div class="pq">${esc(v.sub)} · ${estado}</div></div>${situacao.baixadas[v.id] ? `<button class="btn" data-jm-apagar="${esc(v.id)}">Apagar</button>` : `<button class="btn pri" data-jm-baixar="${esc(v.id)}" ${b != null ? "disabled" : ""}>Baixar</button>`}</div>`;
  };
  return `<div class="rot">Motor do Jarvis · ${esc(nomePlataforma())} · versão ${esc(VERSAO)}</div>
  <div class="sec card jm-caixa">
    <b>Chave da API do Claude</b> ${situacao.temChave ? '<span class="jm-ok">guardada no cofre ✓</span>' : '<span class="jm-falta">falta colar</span>'}
    <div class="pq">Fica só neste aparelho, criptografada. Pegue em console.anthropic.com → API Keys.</div>
    <div class="jm-fila"><input type="password" id="jmChave" placeholder="${situacao.temChave ? "•••••••• (já guardada)" : "sk-ant-..."}" autocomplete="off"><button class="btn pri" id="jmSalvarChave">Salvar</button></div>
    <div class="jm-fila"><button class="btn" id="jmTestar" ${situacao.temChave ? "" : "disabled"}>Testar o cérebro</button>${situacao.temChave ? '<button class="btn" id="jmApagarChave">Apagar chave</button>' : ""}</div>
    ${situacao.teste ? `<div class="pq">${esc(situacao.teste)}</div>` : ""}
    <div class="jm-fila"><label class="pq">Modelo rápido <input id="jmModeloRapido" value="${esc(c.modeloRapido)}"></label><label class="pq">Modelo completo <input id="jmModeloCompleto" value="${esc(c.modeloCompleto)}"></label></div>
  </div>
  <div class="rot">Vozes offline (Brasil, grátis)</div>
  <div class="sec lista" style="margin-top:0">${todasPiper().map(linhaVoz).join("")}
    <div class="card jm-caixa"><b>Estilo Jarvis</b> <label class="jm-chave"><input type="checkbox" id="jmEfeito" ${c.efeitoJarvis ? "checked" : ""}> voz grave, pausada e com leve efeito metálico</label>
      <label class="pq">Velocidade da fala <input type="range" id="jmVelocidade" min="0.75" max="1.25" step="0.01" value="${c.velocidade}"> ${Number(c.velocidade).toFixed(2)}</label></div>
    ${ehAndroid() ? '<button class="btn" id="jmVozesGoogle" style="width:100%">Baixar mais vozes do Google no celular</button>' : ""}
    <div class="card jm-caixa"><b>Adicionar voz por link</b><div class="pq">Para a sua voz treinada ou outra voz Piper em português do Brasil (link do arquivo .onnx).</div>
      <div class="jm-fila"><input id="jmVozNome" placeholder="Nome (ex.: Minha voz)"><input id="jmVozLink" placeholder="https://…/voz.onnx"></div><button class="btn" id="jmVozAdd">Adicionar</button></div>
  </div>
  <div class="rot">Atualizações</div>
  <div class="sec card jm-caixa"><div class="pq">As telas e funções novas chegam sozinhas ao abrir o app.</div>
    <div class="jm-fila"><input id="jmUrlAtual" placeholder="Endereço de atualização (etapa 2)" value="${esc(c.urlAtualizacao)}"><button class="btn" id="jmProcurar">Procurar agora</button></div></div>`;
}

async function baixarComProgresso(v) {
  situacao.baixando[v.id] = 0; redesenhar();
  let ultimo = 0;
  try {
    await baixarVoz(v, (p) => { situacao.baixando[v.id] = p; if (p - ultimo > 0.05) { ultimo = p; redesenhar(); } });
    situacao.baixadas[v.id] = true; avisar(`Voz ${v.nome} pronta.`);
  } catch (e) { avisar("Não consegui baixar a voz: " + (e.message || e)); }
  delete situacao.baixando[v.id]; redesenhar();
}

document.addEventListener("click", async (e) => {
  const b = e.target.closest("button, input[type=checkbox]"); if (!b) return;
  const val = (id) => (document.getElementById(id) || {}).value || "";
  if (b.id === "jmSalvarChave") {
    const k = val("jmChave").trim();
    if (!/^sk-ant-/.test(k)) { avisar("Essa não parece uma chave do Claude (começa com sk-ant-)."); return; }
    await salvarChave("anthropic", k); situacao.teste = ""; await atualizarSituacao(); avisar("Chave guardada no cofre.");
  } else if (b.id === "jmApagarChave") { await salvarChave("anthropic", ""); situacao.teste = ""; await atualizarSituacao(); avisar("Chave apagada deste aparelho."); }
  else if (b.id === "jmTestar") {
    situacao.teste = "Testando…"; redesenhar();
    try { const t = await testarChave(); situacao.teste = "Funcionando: " + t; falar("Jarvis online.", { voice: (localStorage.getItem("agkVoz") || "claude:piper:faber").replace(/^claude:/, "") }).catch(() => {}); }
    catch (x) { situacao.teste = "Não funcionou: " + (x.message || x.code); }
    redesenhar();
  } else if (b.dataset.jmBaixar) { const v = todasPiper().find((x) => x.id === b.dataset.jmBaixar); if (v) baixarComProgresso(v); }
  else if (b.dataset.jmApagar) { const v = todasPiper().find((x) => x.id === b.dataset.jmApagar); if (v) { await apagarVoz(v); situacao.baixadas[v.id] = false; redesenhar(); } }
  else if (b.id === "jmEfeito") { mudarConfig({ efeitoJarvis: b.checked }); }
  else if (b.id === "jmVozesGoogle") { await instalarVozesGoogle(); setTimeout(() => carregarVozesAparelho().then(redesenhar), 4000); }
  else if (b.id === "jmVozAdd") {
    const nome = val("jmVozNome").trim(), link = val("jmVozLink").trim();
    if (!nome || !/^https:\/\/.+\.onnx$/i.test(link)) { avisar("Coloque um nome e um link https terminando em .onnx."); return; }
    mudarConfig({ vozesExtras: [...(config().vozesExtras || []).filter((v) => v.nome !== nome), { nome, onnx: link }] });
    const v = todasPiper().find((x) => x.id === "piper:extra:" + nome); if (v) baixarComProgresso(v);
  } else if (b.id === "jmProcurar") {
    mudarConfig({ urlAtualizacao: val("jmUrlAtual").trim() });
    const r = await procurarAtualizacao(avisar); if (!r.nova) avisar(r.motivo ? "Sem atualização: " + r.motivo : "Você já está na versão mais nova.");
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "jmVelocidade") { mudarConfig({ velocidade: Number(t.value) }); redesenhar(); }
  else if (t.id === "jmModeloRapido" || t.id === "jmModeloCompleto") mudarConfig({ [t.id === "jmModeloRapido" ? "modeloRapido" : "modeloCompleto"]: t.value.trim() });
});

window.JARVIS_MOTOR = { versao: VERSAO, vozes: listaParaPainel, blocoAjustes };

/* ---------- ao abrir ---------- */
(async () => {
  await avisarQueAbriu();
  await carregarVozesAparelho();
  await atualizarSituacao();
  // primeira vez: baixa a voz padrão (Faber) em segundo plano
  const padrao = todasPiper()[0];
  if (!situacao.baixadas[padrao.id]) baixarComProgresso(padrao);
  if (!situacao.temChave) setTimeout(() => avisar("Para o Jarvis pensar, cole a chave do Claude em Ajustes → Motor do Jarvis."), 2500);
  procurarAtualizacao(avisar).catch(() => {});
})();
