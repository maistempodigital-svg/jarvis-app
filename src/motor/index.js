// MOTOR DO JARVIS — liga a tela do Jarvis (a mesma do painel, com os hologramas) ao app.
// O painel pede as peças com claude.use("db" | "sample" | "tts" | "dictation" | "mcp" | "assets");
// aqui cada peça é entregue pelo app, sem depender do Claude.ai.
import { db } from "./db.js";
import { sample, testarChave } from "./cerebro.js";
import { tts, listaParaPainel, todasPiper, vozBaixada, baixarVoz, falar, precarregar } from "./voz.js";
import { ditado } from "./ouvir.js";
import { mcp, arquivos } from "./conexoes.js";
import { lerChave, salvarChave } from "./cofre.js";
import { config, mudarConfig } from "./config.js";
import { VERSAO, avisarQueAbriu, procurarAtualizacao } from "./atualizar.js";
import { nomePlataforma, ehAndroid } from "./plataforma.js";
import { iniciarAvisos, estadoPermissoes, liberar, alertaCritico, atualizarSininho, agendarResumo, jarvisFala, Alerta } from "./avisos.js";

const PECAS = { db, sample, tts, dictation: ditado, mcp, assets: arquivos };
window.claude = { use: async (nome) => PECAS[nome] || null };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const avisar = (t) => { try { window.toast ? window.toast(t, true) : console.log(t); } catch (e) {} };
const redesenhar = () => { try { window.render && window.render(); } catch (e) {} };

const situacao = { temChave: false, baixadas: {}, baixando: {}, teste: "", perm: null };

async function atualizarSituacao() {
  situacao.temChave = !!(await lerChave("anthropic"));
  for (const v of todasPiper()) situacao.baixadas[v.id] = await vozBaixada(v);
  situacao.perm = await estadoPermissoes();
  redesenhar();
}

/* ---------- bloco "Motor do Jarvis" dentro de Ajustes ---------- */
function blocoAjustes() {
  const c = config();
  const linhaVoz = (v) => {
    const b = situacao.baixando[v.id];
    const estado = b != null ? `Baixando ${Math.round(b * 100)}%` : situacao.baixadas[v.id] ? "Baixada ✓" : "Não baixada";
    return `<div class="card jm-linha"><div style="flex:1"><b>${esc(v.nome)}</b><div class="pq">${esc(v.sub)} · ${estado}</div></div>${situacao.baixadas[v.id] ? (vozAtual() === v.id ? '<span class="jm-ok">em uso</span>' : `<button class="btn" data-jm-usar="${esc(v.id)}">Usar</button>`) : `<button class="btn pri" data-jm-baixar="${esc(v.id)}" ${b != null ? "disabled" : ""}>Baixar</button>`}</div>`;
  };
  const jarvis = todasPiper()[0], extras = todasPiper().slice(1);
  const P = situacao.perm;
  const linhaPerm = (tipo, nome, expl) => `<div class="card jm-linha"><div style="flex:1"><b>${nome}</b><div class="pq">${expl}</div></div>${P && P[tipo] ? '<span class="jm-ok">liberado ✓</span>' : `<button class="btn pri" data-jm-liberar="${tipo}">Liberar</button>`}</div>`;
  const hora = (id, v) => `<input type="time" id="${id}" value="${esc(v)}" style="max-width:120px">`;
  return `<div class="rot">Motor do Jarvis · ${esc(nomePlataforma())} · versão ${esc(VERSAO)}</div>
  <div class="sec card jm-caixa">
    <b>Chave da API do Claude</b> ${situacao.temChave ? '<span class="jm-ok">guardada no cofre ✓</span>' : '<span class="jm-falta">falta colar</span>'}
    <div class="pq">Fica só neste aparelho, criptografada. Pegue em console.anthropic.com → API Keys.</div>
    <div class="jm-fila"><input type="password" id="jmChave" placeholder="${situacao.temChave ? "•••••••• (já guardada)" : "sk-ant-..."}" autocomplete="off"><button class="btn pri" id="jmSalvarChave">Salvar</button></div>
    <div class="jm-fila"><button class="btn" id="jmTestar" ${situacao.temChave ? "" : "disabled"}>Testar o cérebro</button>${situacao.temChave ? '<button class="btn" id="jmApagarChave">Apagar chave</button>' : ""}</div>
    ${situacao.teste ? `<div class="pq">${esc(situacao.teste)}</div>` : ""}
  </div>
  <div class="rot">Voz do Jarvis</div>
  <div class="sec lista" style="margin-top:0">${linhaVoz(jarvis)}${extras.map(linhaVoz).join("")}
    <div class="card jm-caixa"><label class="jm-chave"><input type="checkbox" id="jmEfeito" ${c.efeitoJarvis ? "checked" : ""}> <span><b>Estilo Jarvis</b> · grave, calma, com leve efeito de computador</span></label>
      <label class="pq">Velocidade da fala <input type="range" id="jmVelocidade" min="0.8" max="1.2" step="0.02" value="${c.velocidade}"></label>
      <button class="btn" id="jmOuvirJarvis">▶ Ouvir o Jarvis</button></div>
    <div class="card jm-caixa"><b>Adicionar voz por link</b><div class="pq">Para uma voz nova (ex.: a sua voz treinada): cole o link do arquivo .onnx.</div>
      <div class="jm-fila"><input id="jmVozNome" placeholder="Nome (ex.: Minha voz)"><input id="jmVozLink" placeholder="https://…/voz.onnx"></div><button class="btn" id="jmVozAdd">Adicionar e baixar</button></div>
  </div>
  <div class="rot">Avisos</div>
  <div class="sec lista" style="margin-top:0">
    ${ehAndroid() ? linhaPerm("notificacoes", "Notificações", "Sininho, lembretes e resumo do dia") + linhaPerm("sobreApps", "Aparecer sobre outros apps", "O Jarvis abre na frente quando for crítico") + linhaPerm("telaCheia", "Alertas em tela cheia", "Aviso crítico mesmo com a tela bloqueada") + linhaPerm("bateria", "Não economizar bateria", "Para o Jarvis não dormir") : '<div class="card jm-caixa pq">No computador os avisos aparecem no próprio programa.</div>'}
    <div class="card jm-caixa">
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="sininho" ${c.sininho !== false ? "checked" : ""}> <span><b>Sininho</b> na barra quando houver pendências</span></label>
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="lembretes" ${c.lembretes !== false ? "checked" : ""}> <span><b>Lembrar</b> se eu não vir (até 3 vezes, a cada ${Number(c.lembreteMin || 30)} min)</span></label>
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="resumoLigado" ${c.resumoLigado !== false ? "checked" : ""}> <span><b>Resumo do dia</b> às</span> ${hora("jmResumoHora", c.resumoHora || "08:00")}</label>
      <label class="jm-chave"><span><b>Silêncio</b> das</span> ${hora("jmSilIni", c.silencioInicio || "22:00")} <span>às</span> ${hora("jmSilFim", c.silencioFim || "07:00")}</label>
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="silencioSabado" ${c.silencioSabado !== false ? "checked" : ""}> <span>Silêncio de <b>sexta 15h a sábado 20h</b></span></label>
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="criticoNoSilencio" ${c.criticoNoSilencio !== false ? "checked" : ""}> <span><b>Críticos</b> avisam mesmo no silêncio</span></label>
      <div class="jm-fila"><button class="btn" id="jmTesteSininho">Testar sininho</button><button class="btn" id="jmTesteCritico">Testar alerta crítico</button></div>
    </div>
  </div>
  <div class="rot">Ajuda</div>
  <div class="sec card jm-caixa"><button class="btn pri" id="jmTour">Fazer o tour com o Jarvis</button>
    <label class="jm-chave"><input type="checkbox" data-jm-cfg="tourFalado" ${c.tourFalado !== false ? "checked" : ""}> <span>O Jarvis <b>fala</b> o tour (não gasta crédito)</span></label></div>
  <div class="sec card jm-caixa"><div class="pq">Atualizações chegam sozinhas ao abrir o app.</div><button class="btn" id="jmProcurar">Procurar atualização agora</button></div>`;
}

async function baixarComProgresso(v) {
  situacao.baixando[v.id] = 0; redesenhar();
  let ultimo = 0;
  try {
    await baixarVoz(v, (p) => { situacao.baixando[v.id] = p; if (p - ultimo > 0.05) { ultimo = p; redesenhar(); } });
    situacao.baixadas[v.id] = true; avisar("Voz do Jarvis pronta."); precarregar(v).catch(() => {});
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
  else if (b.id === "jmEfeito") { mudarConfig({ efeitoJarvis: b.checked }); }
  else if (b.dataset.jmUsar) { try { localStorage.setItem("agkVoz", "claude:" + b.dataset.jmUsar); } catch (x) {} try { (0, eval)('VOZ = "claude:' + b.dataset.jmUsar.replace(/[^\w:.-]/g, "") + '"'); } catch (x) {} redesenhar(); falar("Pronto, Adriano. Vou falar assim agora.", { voice: b.dataset.jmUsar }).catch(() => {}); }
  else if (b.id === "jmVozAdd") {
    const nome = val("jmVozNome").trim(), link = val("jmVozLink").trim();
    if (!nome || !/^https:\/\/.+\.onnx$/i.test(link)) { avisar("Coloque um nome e um link https terminando em .onnx."); return; }
    mudarConfig({ vozesExtras: [...(config().vozesExtras || []).filter((v) => v.nome !== nome), { nome, onnx: link }] });
    const v = todasPiper().find((x) => x.id === "piper:extra:" + nome); if (v) baixarComProgresso(v);
  }
  else if (b.dataset.jmLiberar) { await liberar(b.dataset.jmLiberar); setTimeout(atualizarSituacao, 1500); }
  else if (b.dataset.jmCfg) { mudarConfig({ [b.dataset.jmCfg]: b.checked }); if (b.dataset.jmCfg === "resumoLigado") agendarResumo(); if (b.dataset.jmCfg === "sininho") atualizarSininho(); }
  else if (b.id === "jmTesteSininho") { try { await Alerta.sininho({ quantidade: 2, texto: "Teste: 1 item para aprovar, 1 tarefa hoje. Toque para o Jarvis te contar." }); avisar("Olhe a barra do celular."); } catch (x) { avisar("Libere as notificações primeiro."); } }
  else if (b.id === "jmTesteCritico") { avisar("Em 5 segundos chega o alerta. Pode sair do app para ver."); setTimeout(() => alertaCritico("Teste: informação crítica", "Exemplo: avaliação negativa de 1 estrela. Toque para o Jarvis te contar.", true), 5000); }
  else if (b.id === "jmTour") { try { (0, eval)("tour")(0); } catch (x) {} }
  else if (b.id === "jmOuvirJarvis") { falar("Olá, Adriano. Eu sou o Jarvis. Todos os sistemas estão funcionando.", { voice: todasPiper()[0].id }).catch(() => {}); }
  else if (b.id === "jmProcurar") {
    const r = await procurarAtualizacao(avisar); if (!r.nova) avisar(r.motivo ? "Sem atualização: " + r.motivo : "Você já está na versão mais nova.");
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "jmVelocidade") mudarConfig({ velocidade: Number(t.value) });
  else if (t.id === "jmResumoHora") { mudarConfig({ resumoHora: t.value }); agendarResumo(); }
  else if (t.id === "jmSilIni") mudarConfig({ silencioInicio: t.value });
  else if (t.id === "jmSilFim") mudarConfig({ silencioFim: t.value });
});

/* ---------- botão "escrever": mostra ou esconde a barra de digitar ---------- */
const temDigitar = () => { try { return localStorage.getItem("jmDigitar") !== "0"; } catch (e) { return true; } };
function aplicarDigitar() { document.documentElement.classList.toggle("jm-sem-digitar", !temDigitar()); document.querySelectorAll("#jmDigitar").forEach((b) => { b.classList.toggle("on", temDigitar()); b.setAttribute("aria-pressed", temDigitar() ? "true" : "false"); }); }
function botaoDigitar() {
  return `<button class="bt-ic jm-bt-digitar ${temDigitar() ? "on" : ""}" id="jmDigitar" aria-pressed="${temDigitar()}" aria-label="Mostrar ou esconder a barra de escrever" title="Escrever para o Jarvis"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg></button>`;
}
document.addEventListener("click", (e) => {
  if (!e.target.closest("#jmDigitar")) return;
  try { localStorage.setItem("jmDigitar", temDigitar() ? "0" : "1"); } catch (x) {}
  aplicarDigitar();
  if (temDigitar()) setTimeout(() => { const c = document.getElementById("cmd"); c && c.focus(); }, 50);
});

/* ---------- barra de escrever sempre logo acima do menu de baixo, em qualquer celular ---------- */
function medirMenu() {
  const nav = document.querySelector("nav.menu");
  const vis = nav && getComputedStyle(nav).display !== "none";
  const raiz = document.documentElement;
  raiz.classList.toggle("jm-menu-baixo", !!vis);
  if (vis) raiz.style.setProperty("--jm-menu", Math.ceil(nav.getBoundingClientRect().height) + "px");
}
let agendado = false;
new MutationObserver(() => { if (agendado) return; agendado = true; requestAnimationFrame(() => { agendado = false; aplicarDigitar(); medirMenu(); }); }).observe(document.documentElement, { childList: true, subtree: true });
window.addEventListener("resize", medirMenu);

function vozAtual() { try { return String(localStorage.getItem("agkVoz") || "claude:piper:faber").replace(/^claude:/, ""); } catch (e) { return "piper:faber"; } }
/** O Jarvis fala um texto pronto (tour, avisos) com a voz offline — não gasta crédito. */
function narrar(texto) { if (config().tourFalado === false || texto == null || !String(texto).trim()) return; falar(String(texto || ""), { voice: vozAtual() }).catch(() => {}); }

window.JARVIS_MOTOR = { versao: VERSAO, vozes: listaParaPainel, blocoAjustes, botaoDigitar, narrar, jarvisFala };

/* ---------- ao abrir ---------- */
(async () => {
  await avisarQueAbriu();
  await atualizarSituacao();
  // primeira vez: baixa a voz padrão (Faber) em segundo plano
  const padrao = todasPiper()[0];
  if (!situacao.baixadas[padrao.id]) baixarComProgresso(padrao);
  else setTimeout(() => precarregar(padrao).catch(() => {}), 1500); // deixa a voz pronta na memória
  if (!situacao.temChave) setTimeout(() => avisar("Para o Jarvis pensar, cole a chave do Claude em Ajustes → Motor do Jarvis."), 2500);
  procurarAtualizacao(avisar).catch(() => {});
  iniciarAvisos().catch(() => {});
})();
