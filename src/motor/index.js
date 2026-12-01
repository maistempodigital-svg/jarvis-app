// MOTOR DO JARVIS — liga a tela do Jarvis (a mesma do painel, com os hologramas) ao app.
// O painel pede as peças com claude.use("db" | "sample" | "tts" | "dictation" | "mcp" | "assets");
// aqui cada peça é entregue pelo app, sem depender do Claude.ai.
import { db } from "./db.js";
import { sample, testarChave } from "./cerebro.js";
import { tts, listaParaPainel, todasPiper, vozBaixada, baixarVoz, falar, precarregar, testarVoz, VOZES_MS } from "./voz.js";
import { disponivelMS, listarGoogle, listarEleven } from "./nuvem.js";
import { registrar, lerRegistro, limparRegistro, textoRegistro } from "./registro.js";
import { ditado } from "./ouvir.js";
import { mcp, arquivos } from "./conexoes.js";
import { lerChave, salvarChave } from "./cofre.js";
import { blocoTimeHTML } from "./time.js";
import { lerBase, salvarBase, adicionarExtra, apagarExtra } from "./empresa.js";
import { iniciarGoogleAds } from "./googleads.js";
import { iniciarLeitorZap, estadoLeitorZap, liberarLeitorZap } from "./zap-leitor.js";
import "./arquivos.js";
import { iniciarClientes } from "./clientes.js";
import { saudeDoPerfil, buscarEmpresas, clientesGoogle, resumoCliente } from "./google.js";
import { config, mudarConfig } from "./config.js";
import { VERSAO, avisarQueAbriu, procurarAtualizacao, apresentarNovidades } from "./atualizar.js";
import { nomePlataforma, ehAndroid } from "./plataforma.js";
import { iniciarSincronia, entrar, criarConta, esqueciSenha, sair, logado, emailLogado, registrarNaNuvem } from "./sincronia.js";
import { aplicarDaNuvem, db as banco } from "./db.js";
import { aoRegistrar } from "./registro.js";
import { ouvirAvisosDaNuvem, iniciarAvisos, estadoPermissoes, liberar, alertaCritico, atualizarSininho, agendarResumo, jarvisFala, Alerta } from "./avisos.js";

const PECAS = { db, sample, tts, dictation: ditado, mcp, assets: arquivos };
window.claude = { use: async (nome) => PECAS[nome] || null };

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const avisar = (t) => { try { window.toast ? window.toast(t, true) : console.log(t); } catch (e) {} };
const confirmarApagar = async (msg) => { try { const c = (0, eval)("confirmar"); if (typeof c === "function") return await c(msg, "Apagar", true); } catch (e) {} return window.confirm(msg) && window.confirm("Confirmação final: tem certeza?"); };
const redesenhar = () => { try { window.render && window.render(); } catch (e) {} };

const situacao = { temChave: false, baixadas: {}, baixando: {}, teste: "", perm: null, chaves: {}, listas: (() => { try { return JSON.parse(localStorage.getItem("jmListasVoz") || "{}"); } catch (e) { return {}; } })() };

let empresa = { base: "", extras: [] }, empresas = [];
async function atualizarSituacao() {
  try { empresa = await lerBase(); } catch (e) {}
  try { const q = await banco.collection("empresas").get(); empresas = q.docs.map((d) => ({ chave: d.id, ...d.data() })).sort((a, b) => String(a.nome).localeCompare(String(b.nome))); } catch (e) {}
  situacao.temChave = !!(await lerChave("anthropic"));
  for (const k of ["google_tts", "elevenlabs", "google_maps"]) situacao.chaves[k] = !!(await lerChave(k));
  for (const v of todasPiper()) situacao.baixadas[v.id] = await vozBaixada(v);
  situacao.perm = await estadoPermissoes();
  try { const z = await estadoLeitorZap(); if (z && situacao.perm) situacao.perm.leitorZap = !!z.permitido; else if (z) situacao.perm = { leitorZap: !!z.permitido }; } catch (e) {}
  redesenhar();
}

function mostrarSaude(r) {
  if (!r.achou) { avisar(r.msg); return; }
  const e = r.empresa, sd = r.saude;
  const itens = sd.itens.map((i) => (i.ok ? "✓ " : "✗ ") + i.texto);
  if (sd.negativasRecentes) itens.push("⚠ " + sd.negativasRecentes + " avaliação(ões) recente(s) de 3 estrelas ou menos");
  try { const abrir = (0, eval)("holoAbrir"); if (typeof abrir === "function") { abrir({ tipo: "livre", titulo: "Google · " + (e.nome || ""), agente: "GOOGLE MEU NEGÓCIO", itens, texto: "Saúde do perfil: " + sd.nota + " de 100 · " + (e.endereco || "") }); return; } } catch (x) {}
  avisar(e.nome + ": " + sd.nota + "/100");
}

/* ---------- login (Supabase): e-mail + senha ---------- */
const login = { modo: "entrar", email: "", erro: "", info: "", ocupado: false };
function telaLogin() {
  let el = document.getElementById("jmLogin");
  if (!el) { el = document.createElement("div"); el.id = "jmLogin"; el.className = "jm-login"; document.body.appendChild(el); }
  const criar = login.modo === "criar";
  el.innerHTML = `<div class="jm-login-c">
    <div class="jm-login-orb"></div>
    <div class="orbi" style="letter-spacing:.3em;color:var(--red);font-size:12px">J.A.R.V.I.S · AGK</div>
    <h2 style="margin:6px 0 4px">${criar ? "Criar sua conta" : "Entrar no Jarvis"}</h2>
    <div class="pq">${criar ? "Uma vez só. Depois é só entrar em cada aparelho." : "Com login, tudo fica igual no celular, no computador e no link."}</div>
    <input id="jmLoginEmail" type="email" inputmode="email" autocomplete="email" placeholder="seu@email.com" value="${esc(login.email)}">
    <input id="jmLoginSenha" type="password" autocomplete="${criar ? "new-password" : "current-password"}" placeholder="${criar ? "crie uma senha (mín. 8)" : "sua senha"}">
    <button class="btn pri" id="jmLoginOk" ${login.ocupado ? "disabled" : ""}>${login.ocupado ? "Aguarde…" : criar ? "Criar conta" : "Entrar"}</button>
    ${login.info ? `<div class="pq" style="color:var(--ok)">${esc(login.info)}</div>` : ""}
    ${login.erro ? `<div class="pq" style="color:var(--red)">${esc(login.erro)}</div>` : ""}
    <button class="btn" id="jmLoginTroca">${criar ? "Já tenho conta: entrar" : "Primeira vez? Criar conta"}</button>
    ${criar ? "" : '<button class="btn" id="jmLoginEsqueci" style="opacity:.8">Esqueci a senha</button>'}
    <button class="btn" id="jmLoginDepois" style="opacity:.7">Agora não (usar só neste aparelho)</button></div>`;
  setTimeout(() => { const i = document.getElementById(login.email ? "jmLoginSenha" : "jmLoginEmail"); i && i.focus(); }, 50);
}
const fecharLogin = () => { const el = document.getElementById("jmLogin"); el && el.remove(); };
document.addEventListener("click", async (e) => {
  const b = e.target.closest("#jmLogin button, [data-jm-entrar], [data-jm-sair]"); if (!b) return;
  const val = (id) => (document.getElementById(id) || {}).value || "";
  if (b.dataset.jmEntrar !== undefined) { login.modo = "entrar"; login.erro = login.info = ""; telaLogin(); return; }
  if (b.dataset.jmSair !== undefined) { await sair(); avisar("Você saiu. Os dados continuam só neste aparelho."); redesenhar(); return; }
  if (b.id === "jmLoginDepois") { try { localStorage.setItem("jmSemLogin", "1"); } catch (x) {} fecharLogin(); return; }
  login.email = val("jmLoginEmail").trim() || login.email;
  if (b.id === "jmLoginTroca") { login.modo = login.modo === "criar" ? "entrar" : "criar"; login.erro = login.info = ""; telaLogin(); return; }
  if (b.id === "jmLoginEsqueci") {
    if (!/^\S+@\S+\.\S+$/.test(login.email)) { login.erro = "Digite o seu e-mail primeiro."; telaLogin(); return; }
    try { await esqueciSenha(login.email); login.info = "Mandei um e-mail para trocar a senha."; login.erro = ""; } catch (x) { login.erro = x.message; }
    telaLogin(); return;
  }
  if (b.id === "jmLoginOk") {
    const trava = Number(localStorage.getItem("jmLoginTrava") || 0);
    if (Date.now() < trava) { login.erro = "Muitas tentativas. Espere " + Math.ceil((trava - Date.now()) / 60000) + " min e tente de novo."; telaLogin(); return; }
    const senha = val("jmLoginSenha");
    if (!/^\S+@\S+\.\S+$/.test(login.email)) { login.erro = "Coloque um e-mail válido."; telaLogin(); return; }
    if (senha.length < 8) { login.erro = "A senha precisa ter pelo menos 8 caracteres."; telaLogin(); return; }
    login.ocupado = true; login.erro = login.info = ""; telaLogin();
    try {
      if (login.modo === "criar") {
        const r = await criarConta(login.email, senha);
        if (r.precisaConfirmar) { login.modo = "entrar"; login.info = "Conta criada! Abra o e-mail do Supabase, clique no link de confirmação e depois toque em Entrar."; }
        else { fecharLogin(); avisar("Conta criada e conectada."); redesenhar(); return; }
      } else { await entrar(login.email, senha); localStorage.removeItem("jmLoginErros"); localStorage.removeItem("jmLoginTrava"); fecharLogin(); avisar("Pronto! Jarvis conectado à nuvem."); redesenhar(); return; }
    } catch (x) {
      login.erro = x.message; if (!/incorretos|confirmar|8 caracteres/.test(x.message)) registrar("login", x.message, x);
      // proteção contra robô: 5 erros seguidos → espera 5 min (dobra a cada novo bloqueio, até 1 h)
      const n = Number(localStorage.getItem("jmLoginErros") || 0) + 1; localStorage.setItem("jmLoginErros", String(n));
      if (n % 5 === 0) { const min = Math.min(60, 5 * Math.pow(2, n / 5 - 1)); localStorage.setItem("jmLoginTrava", String(Date.now() + min * 60000)); login.erro = "Muitas tentativas erradas. Por segurança, espere " + min + " min."; }
    }
    login.ocupado = false; telaLogin();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest && e.target.closest("#jmLogin input")) document.getElementById("jmLoginOk")?.click(); });

/* ---------- bloco "Motor do Jarvis" dentro de Ajustes ---------- */
function blocoAjustes() {
  const c = config();
  const linhaVoz = (v) => {
    const b = situacao.baixando[v.id];
    const estado = b != null ? `Baixando ${Math.round(b * 100)}%` : situacao.baixadas[v.id] ? "Baixada ✓" : "Não baixada";
    return `<div class="card jm-linha"><div style="flex:1"><b>${esc(v.nome)}</b><div class="pq">${esc(v.sub)} · ${estado}</div></div>${situacao.baixadas[v.id] ? (vozAtual() === v.id ? '<span class="jm-ok">em uso</span>' : `<button class="btn" data-jm-usar="${esc(v.id)}">Usar</button>`) : `<button class="btn pri" data-jm-baixar="${esc(v.id)}" ${b != null ? "disabled" : ""}>Baixar</button>`}</div>`;
  };
  const jarvis = todasPiper()[0], extras = todasPiper().slice(1);
  const emUso = (id) => vozAtual() === id;
  const linhaNuvem = (v) => `<div class="card jm-linha"><div style="flex:1"><b>${esc(v.nome)}</b><div class="pq">${esc(v.sub)}</div></div><button class="btn" data-jm-ouvir="${esc(v.id)}" aria-label="Ouvir">▶</button>${emUso(v.id) ? '<span class="jm-ok">em uso</span>' : `<button class="btn" data-jm-usar="${esc(v.id)}">Usar</button>`}</div>`;
  const campoChave = (nome, rotulo, exemplo) => `<b>${rotulo}</b> ${situacao.chaves[nome] ? '<span class="jm-ok">guardada ✓</span>' : '<span class="jm-falta">opcional</span>'}
      <div class="jm-fila"><input type="password" id="jmChave_${nome}" placeholder="${situacao.chaves[nome] ? "•••••••• (já guardada)" : exemplo}" autocomplete="off"><button class="btn pri" data-jm-salvar-chave="${nome}">Salvar</button>${situacao.chaves[nome] ? `<button class="btn" data-jm-apagar-chave="${nome}">Apagar</button>` : ""}</div>`;
  const P = situacao.perm;
  const linhaPerm = (tipo, nome, expl) => `<div class="card jm-linha"><div style="flex:1"><b>${nome}</b><div class="pq">${expl}</div></div>${P && P[tipo] ? '<span class="jm-ok">liberado ✓</span>' : `<button class="btn pri" data-jm-liberar="${tipo}">Liberar</button>`}</div>`;
  const hora = (id, v) => `<input type="time" id="${id}" value="${esc(v)}" style="max-width:120px">`;
  return `<div class="rot">Motor do Jarvis · ${esc(nomePlataforma())} · versão ${esc(VERSAO)}</div>
  <div class="sec card jm-caixa"><b>Conta na nuvem</b> ${logado() ? `<span class="jm-ok">conectado ✓</span><div class="pq">${esc(emailLogado())} · dados iguais em todos os aparelhos</div><button class="btn" data-jm-sair>Sair desta conta</button>` : `<span class="jm-falta">não conectado</span><div class="pq">Entre para sincronizar celular, computador e link.</div><button class="btn pri" data-jm-entrar>Entrar</button>`}</div>
  <div class="sec card jm-caixa"><b>Sobre a AGK</b> <span class="jm-ok">o Jarvis lê isso sempre</span>
    <div class="pq">O que a sua empresa faz. Edite à vontade e toque em Salvar.</div>
    <textarea id="jmEmpresaBase" rows="9" style="width:100%;margin-top:8px;border-radius:12px;border:1px solid var(--borda);background:var(--bg);color:var(--txt);padding:10px;font:13px/1.45 inherit">${esc(empresa.base)}</textarea>
    <div class="jm-fila"><button class="btn pri" data-jm-empresa-salvar>Salvar</button></div>
    <b style="display:block;margin-top:12px">Ensinar mais</b>
    <div class="pq">Cole um texto (serviços, preços, cases, método) ou um link do seu site. Ele aprende e usa nas conversas e na prospecção.</div>
    <textarea id="jmEmpresaExtra" rows="3" placeholder="Cole aqui um texto ou um link…" style="width:100%;margin-top:8px;border-radius:12px;border:1px solid var(--borda);background:var(--bg);color:var(--txt);padding:10px;font:13px/1.45 inherit"></textarea>
    <div class="jm-fila"><button class="btn pri" data-jm-empresa-add>Ensinar</button></div>
    ${empresa.extras.map((x) => `<div class="card jm-linha"><div style="flex:1"><b style="font-size:13px">${esc(x.fonte.length > 48 ? x.fonte.slice(0, 48) + "…" : x.fonte)}</b><div class="pq">${esc(x.texto.slice(0, 110))}…</div></div><button class="btn" data-jm-empresa-apagar="${esc(x.id)}">Apagar</button></div>`).join("")}</div>
  <div class="sec card jm-caixa"><b>Aprovação e modo automático</b>
    <div class="pq">Regra: tudo espera a sua aprovação na aba Aprovar. Só a empresa com o Modo automático ligado publica sem perguntar (respostas de 4 e 5 estrelas; nota baixa sempre passa por você). Mesmo no automático, você recebe aviso de tudo que sair. Nada sai de sexta 15h a sábado 20h.</div>
    ${empresas.length ? empresas.map((e) => `<div class="card jm-linha"><div style="flex:1"><b style="font-size:14px">${esc(e.nome || e.chave)}</b><div class="pq">${e.auto ? "Automático: publica e te avisa" : "Pede aprovação"}${e.aprovadas_sem_mudar ? " · " + e.aprovadas_sem_mudar + " aprovadas sem mudar" : ""}</div></div><button class="btn ${e.auto ? "pri" : ""}" data-jm-auto="${esc(e.chave)}">${e.auto ? "Automático ✓" : "Ligar automático"}</button></div>`).join("") : '<div class="pq" style="margin-top:6px">As empresas aparecem aqui depois da primeira rodada do robô do Google com o app conectado.</div>'}</div>
  <div class="sec card jm-caixa"><b>Conexões do Google</b>
    <div class="pq">${logado() ? "Com login, a busca no Google Maps passa pelo servidor do Jarvis: a chave fica guardada lá (Supabase → Edge Functions → Secrets → GOOGLE_MAPS_KEY) e nunca no aparelho. Limite de segurança: 200 buscas por dia." : "Entre na sua conta para a chave ficar protegida no servidor. Sem login, dá para colar a chave aqui (fica só neste aparelho)."}</div>
    ${logado() ? "" : campoChave("google_maps", "Chave do Google Maps", "AIza...")}
    <button class="btn" data-jm-testar-google style="margin-top:8px">Testar a busca no Google</button></div>
  <div class="sec card jm-caixa">
    <b>Chave da API do Claude</b> ${situacao.temChave ? '<span class="jm-ok">guardada no cofre ✓</span>' : '<span class="jm-falta">falta colar</span>'}
    <div class="pq">Criptografada no aparelho e, com login, no seu cofre da nuvem: cola uma vez e vale no celular, no computador e no link. Pegue em console.anthropic.com → API Keys.</div>
    <div class="jm-fila"><input type="password" id="jmChave" placeholder="${situacao.temChave ? "•••••••• (já guardada)" : "sk-ant-..."}" autocomplete="off"><button class="btn pri" id="jmSalvarChave">Salvar</button></div>
    <div class="jm-fila"><button class="btn" id="jmTestar" ${situacao.temChave ? "" : "disabled"}>Testar o cérebro</button>${situacao.temChave ? '<button class="btn" id="jmApagarChave">Apagar chave</button>' : ""}</div>
    ${situacao.teste ? `<div class="pq">${esc(situacao.teste)}</div>` : ""}
  </div>
  <div class="rot">Voz do Jarvis · em uso: ${esc(nomeVoz(vozAtual()))}</div>
  <div class="sec lista" style="margin-top:0">
    <div class="card jm-caixa"><label class="jm-chave"><input type="checkbox" id="jmLegendaVoz" ${c.legendaVoz !== false ? "checked" : ""}> <span><b>Mostrar o que eu falo</b> · escrita discreta acima da barra de digitar</span></label></div>
    <div class="card jm-caixa"><label class="jm-chave"><input type="checkbox" id="jmEfeito" ${c.efeitoJarvis ? "checked" : ""}> <span><b>Estilo Jarvis</b> · mais grave, com leve efeito de computador</span></label>
      <label class="pq">Velocidade da fala <input type="range" id="jmVelocidade" min="0.8" max="1.2" step="0.02" value="${c.velocidade}"></label>
      <label class="jm-chave"><input type="checkbox" data-jm-cfg="revezar" ${c.revezar !== false ? "checked" : ""}> <span><b>Revezar</b>: se a voz escolhida falhar ou a cota acabar, usa a próxima (Microsoft → Google → ElevenLabs → offline)</span></label>
      <button class="btn" id="jmOuvirJarvis">▶ Ouvir a voz em uso</button></div>
    ${disponivelMS() ? `<div class="pq" style="margin:6px 4px 0"><b>Microsoft</b> · grátis, sem chave, precisa de internet</div>${VOZES_MS.map(linhaNuvem).join("")}` : '<div class="card jm-caixa pq">As vozes da Microsoft funcionam no app do celular e do computador.</div>'}
    <div class="pq" style="margin:10px 4px 0"><b>Google</b> · cota grátis por mês (as "Chirp HD" são as mais naturais)</div>
    <div class="card jm-caixa">${campoChave("google_tts", "Chave do Google (Text-to-Speech)", "AIza...")}
      <button class="btn" id="jmListarGoogle" ${situacao.chaves.google_tts ? "" : "disabled"}>Carregar vozes do Google</button></div>
    ${(situacao.listas.google || []).map(linhaNuvem).join("")}
    <div class="pq" style="margin:10px 4px 0"><b>ElevenLabs</b> · a mais expressiva; cota grátis pequena</div>
    <div class="card jm-caixa">${campoChave("elevenlabs", "Chave da ElevenLabs", "sk_...")}
      <button class="btn" id="jmListarEleven" ${situacao.chaves.elevenlabs ? "" : "disabled"}>Carregar vozes da ElevenLabs</button></div>
    ${(situacao.listas.eleven || []).map(linhaNuvem).join("")}
    <div class="pq" style="margin:10px 4px 0"><b>Offline</b> · funciona sem internet (reserva)</div>
    ${linhaVoz(jarvis)}${extras.map(linhaVoz).join("")}
    <div class="card jm-caixa"><b>Adicionar voz por link</b><div class="pq">Para uma voz nova (ex.: a sua voz treinada): cole o link do arquivo .onnx.</div>
      <div class="jm-fila"><input id="jmVozNome" placeholder="Nome (ex.: Minha voz)"><input id="jmVozLink" placeholder="https://…/voz.onnx"></div><button class="btn" id="jmVozAdd">Adicionar e baixar</button></div>
  </div>
  <div class="rot">Registro de erros</div>
  <div class="sec card jm-caixa">${(() => { const l = lerRegistro(); return l.length ? `<div class="pq">${l.length} erro(s) anotado(s). Os mais recentes:</div><div class="jm-registro">${l.slice(0, 8).map((r) => `<div><span class="pq">${esc(new Date(r.quando).toLocaleString("pt-BR"))} · ${esc(r.onde)}</span><br>${esc(r.msg)}</div>`).join("")}</div>` : '<div class="pq">Nenhum erro anotado. 👍</div>'; })()}
    <div class="jm-fila"><button class="btn" id="jmCopiarRegistro">Copiar tudo</button><button class="btn" id="jmLimparRegistro">Limpar</button></div></div>
  <div class="rot">Avisos</div>
  <div class="sec lista" style="margin-top:0">
    ${ehAndroid() ? linhaPerm("leitorZap", "Ler o WhatsApp dos clientes", "Só o WhatsApp: quando um cliente cadastrado manda mensagem, o Jarvis te pergunta se precisa de ação") + linhaPerm("notificacoes", "Notificações", "Sininho, lembretes e resumo do dia") + linhaPerm("sobreApps", "Aparecer sobre outros apps", "O Jarvis abre na frente quando for crítico") + linhaPerm("telaCheia", "Alertas em tela cheia", "Aviso crítico mesmo com a tela bloqueada") + linhaPerm("bateria", "Não economizar bateria", "Para o Jarvis não dormir") : '<div class="card jm-caixa pq">No computador os avisos aparecem no próprio programa.</div>'}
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
  } else if (b.id === "jmApagarChave") { if (!(await confirmarApagar("Apagar a chave do Claude? Com login, ela some de todos os aparelhos e o Jarvis para de pensar até você colar de novo."))) return; await salvarChave("anthropic", ""); situacao.teste = ""; await atualizarSituacao(); avisar("Chave apagada."); }
  else if (b.id === "jmTestar") {
    situacao.teste = "Testando…"; redesenhar();
    try { const t = await testarChave(); situacao.teste = "Funcionando: " + t; falar("Jarvis online.", { voice: (localStorage.getItem("agkVoz") || "claude:piper:faber").replace(/^claude:/, "") }).catch(() => {}); }
    catch (x) { situacao.teste = "Não funcionou: " + (x.message || x.code); }
    redesenhar();
  } else if (b.dataset.jmBaixar) { const v = todasPiper().find((x) => x.id === b.dataset.jmBaixar); if (v) baixarComProgresso(v); }
  else if (b.id === "jmLegendaVoz") { mudarConfig({ legendaVoz: b.checked }); }
  else if (b.id === "jmEfeito") { mudarConfig({ efeitoJarvis: b.checked }); }
  else if (b.dataset.jmOuvir) { const id = b.dataset.jmOuvir; avisar("Gerando a voz…"); testarVoz(id, "Olá, Adriano. Eu sou o Jarvis. Para te ajudar, preciso de dois minutos. Está tudo pronto por aqui.").catch((x) => avisar("Essa voz falhou: " + ((x && x.message) || x))); }
  else if (b.dataset.jmTestarGoogle !== undefined) {
    avisar("Testando com o Google…");
    try { const l = await buscarEmpresas("AGK Vendas São Paulo", 1); avisar(l.length ? "Chave do Google funcionando ✓" : "A chave funciona, mas a busca de teste não achou nada."); }
    catch (x) { avisar(x.message); }
  }
  else if (b.dataset.jmAuto) {
    const e = empresas.find((x) => x.chave === b.dataset.jmAuto); if (!e) return;
    if (!e.auto) {
      let ok = false; try { const c = (0, eval)("confirmar"); ok = await c(`Ligar o Modo automático de ${e.nome}?\n\nO Atlas vai publicar as respostas de 4 e 5 estrelas sem perguntar. Notas baixas continuam esperando você, e você recebe aviso de tudo que sair.`, "Ligar automático"); } catch (x) { ok = window.confirm("Ligar o modo automático?"); }
      if (!ok) return;
    }
    await banco.doc("empresas/" + e.chave).set({ auto: !e.auto, auto_mudado_em: new Date().toISOString() }, { merge: true });
    await atualizarSituacao(); avisar(e.auto ? "Modo automático desligado: tudo volta a pedir aprovação." : "Modo automático ligado. Vou te avisar de tudo que sair.");
  }
  else if (b.dataset.jmEmpresaSalvar !== undefined) { await salvarBase(val("jmEmpresaBase")); await atualizarSituacao(); avisar("Pronto, o Jarvis já sabe."); }
  else if (b.dataset.jmEmpresaAdd !== undefined) {
    avisar("Aprendendo…");
    try { await adicionarExtra(val("jmEmpresaExtra")); await atualizarSituacao(); avisar("Aprendido ✓"); } catch (x) { avisar(x.message); }
  }
  else if (b.dataset.jmEmpresaApagar) { if (!(await confirmarApagar("Apagar esta informação da base da AGK?"))) return; await apagarExtra(b.dataset.jmEmpresaApagar); await atualizarSituacao(); avisar("Apagado."); }
  else if (b.dataset.jmGmnClientes !== undefined) {
    avisar("Lendo o Google dos clientes…");
    try {
      const d = await clientesGoogle(); const abrir = (0, eval)("holoAbrir");
      const quando = d.atualizado ? new Date(d.atualizado).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
      const itens = (d.clientes || []).filter((c) => c.ativo).map((c) => { const r = resumoCliente(c); return `${r.nome}: saúde ${r.saude ?? "–"}/100 · nota ${r.nota ?? "–"} · ${r.avaliacoes} avaliações` + (r.semResposta ? ` · ${r.semResposta} sem resposta` : "") + (r.problemas[0] ? ` · falta: ${r.problemas[0]}` : ""); });
      abrir({ tipo: "livre", titulo: "Google dos clientes", agente: "GOOGLE MEU NEGÓCIO", itens: itens.length ? itens : ["Nenhum cliente ativo no robô do Google."], texto: "Leitura do robô em " + quando + (d.doCache ? " (sem internet: última leitura guardada)" : "") });
    } catch (x) { avisar(x.message); }
  }
  else if (b.dataset.jmGmn !== undefined) {
    const q = val("jmGmnBusca").trim(); if (!q) { avisar("Digite o nome da empresa e a cidade."); return; }
    avisar("Consultando o Google…");
    try { mostrarSaude(await saudeDoPerfil(q)); } catch (x) { avisar(x.message); }
  }
  else if (b.dataset.jmSalvarChave) { const n = b.dataset.jmSalvarChave, k = val("jmChave_" + n).trim(); if (!k) { avisar("Cole a chave primeiro."); return; } await salvarChave(n, k); await atualizarSituacao(); avisar("Chave guardada no cofre."); }
  else if (b.dataset.jmApagarChave) { if (!(await confirmarApagar("Apagar esta chave? Com login, ela some de todos os aparelhos."))) return; await salvarChave(b.dataset.jmApagarChave, ""); await atualizarSituacao(); avisar("Chave apagada."); }
  else if (b.id === "jmListarGoogle" || b.id === "jmListarEleven") {
    const g = b.id === "jmListarGoogle"; avisar("Buscando as vozes…");
    try { situacao.listas[g ? "google" : "eleven"] = await (g ? listarGoogle() : listarEleven()); try { localStorage.setItem("jmListasVoz", JSON.stringify(situacao.listas)); } catch (x) {} redesenhar(); avisar("Vozes carregadas. Toque em ▶ para ouvir."); }
    catch (x) { registrar("voz", (g ? "Google" : "ElevenLabs") + ": não listou as vozes: " + x.message, x); avisar("Não consegui: " + x.message); }
  }
  else if (b.id === "jmCopiarRegistro") { try { await navigator.clipboard.writeText(textoRegistro()); avisar("Registro copiado. Cole aqui no Claude para eu corrigir."); } catch (x) { avisar("Não consegui copiar."); } }
  else if (b.id === "jmLimparRegistro") { limparRegistro(); redesenhar(); avisar("Registro limpo."); }
  else if (b.dataset.jmUsar) { const u = b.dataset.jmUsar; mudarConfig(u.startsWith("ms:") ? { vozMs: u } : u.startsWith("google:") ? { vozGoogle: u } : u.startsWith("eleven:") ? { vozEleven: u } : {}); try { localStorage.setItem("agkVoz", "claude:" + b.dataset.jmUsar); } catch (x) {} try { (0, eval)('VOZ = "claude:' + b.dataset.jmUsar.replace(/[^\w:.-]/g, "") + '"'); } catch (x) {} redesenhar(); testarVoz(b.dataset.jmUsar, "Pronto, Adriano. Vou falar assim agora.").catch((x) => avisar("Essa voz falhou: " + x.message)); }
  else if (b.id === "jmVozAdd") {
    const nome = val("jmVozNome").trim(), link = val("jmVozLink").trim();
    if (!nome || !/^https:\/\/.+\.onnx$/i.test(link)) { avisar("Coloque um nome e um link https terminando em .onnx."); return; }
    mudarConfig({ vozesExtras: [...(config().vozesExtras || []).filter((v) => v.nome !== nome), { nome, onnx: link }] });
    const v = todasPiper().find((x) => x.id === "piper:extra:" + nome); if (v) baixarComProgresso(v);
  }
  else if (b.dataset.jmLiberar === "leitorZap") { await liberarLeitorZap(); setTimeout(atualizarSituacao, 1500); }
  else if (b.dataset.jmLiberar) { await liberar(b.dataset.jmLiberar); setTimeout(atualizarSituacao, 1500); }
  else if (b.dataset.jmCfg) { mudarConfig({ [b.dataset.jmCfg]: b.checked }); if (b.dataset.jmCfg === "resumoLigado") agendarResumo(); if (b.dataset.jmCfg === "sininho") atualizarSininho(); }
  else if (b.id === "jmTesteSininho") { try { await Alerta.sininho({ quantidade: 2, texto: "Teste: 1 item para aprovar, 1 tarefa hoje. Toque para o Jarvis te contar." }); avisar("Olhe a barra do celular."); } catch (x) { avisar("Libere as notificações primeiro."); } }
  else if (b.id === "jmTesteCritico") { avisar("Em 5 segundos chega o alerta. Pode sair do app para ver."); setTimeout(() => alertaCritico("Teste: informação crítica", "Exemplo: avaliação negativa de 1 estrela. Toque para o Jarvis te contar.", true), 5000); }
  else if (b.id === "jmTour") { try { (0, eval)("tour")(0); } catch (x) {} }
  else if (b.id === "jmOuvirJarvis") { falar("Olá, Adriano. Eu sou o Jarvis. Todos os sistemas estão funcionando. Pra começar, é só me chamar.", { voice: vozAtual() }).catch(() => {}); }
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

function nomeVoz(id) { const v = [...VOZES_MS, ...todasPiper(), ...(situacao.listas.google || []), ...(situacao.listas.eleven || [])].find((x) => x.id === id); return v ? v.nome : id; }
function vozPadrao() { return disponivelMS() ? "ms:pt-BR-AntonioNeural" : "piper:faber"; }
function vozAtual() { try { const v = String(localStorage.getItem("agkVoz") || "").replace(/^claude:/, ""); return v && !/^(buttery|rounded|glassy|airy)$/.test(v) ? v : vozPadrao(); } catch (e) { return vozPadrao(); } }
/** O Jarvis fala um texto pronto (tour, avisos) com a voz offline — não gasta crédito. */
function narrar(texto) { if (config().tourFalado === false || texto == null || !String(texto).trim()) return; falar(String(texto || ""), { voice: vozAtual() }).catch(() => {}); }

window.JARVIS_MOTOR = { blocoTime: () => blocoTimeHTML({ claude: situacao.temChave, google_maps: logado() || !!situacao.chaves.google_maps }, esc), versao: VERSAO, vozes: listaParaPainel, blocoAjustes, botaoDigitar, narrar, jarvisFala };

/* ---------- ao abrir ---------- */
window.addEventListener("jm-chaves", () => atualizarSituacao());
try { banco.collection("empresas").onSnapshot(() => atualizarSituacao()); ouvirAvisosDaNuvem(banco); iniciarClientes(); iniciarGoogleAds(); iniciarLeitorZap(); } catch (e) {}
// avisa o atualizador JÁ: se demorar (login/internet), o Android desfaz a atualização e volta para a versão velha
avisarQueAbriu().catch(() => {});
(async () => {
  aoRegistrar(registrarNaNuvem);
  try { const ok = await iniciarSincronia(aplicarDaNuvem); if (!ok && !localStorage.getItem("jmSemLogin")) setTimeout(telaLogin, 1200); }
  catch (e) { registrar("nuvem", "não conectou: " + (e.message || e), e); }
  await avisarQueAbriu();
  await atualizarSituacao();
  // primeira vez: baixa a voz padrão (Faber) em segundo plano
  const padrao = todasPiper()[0];
  if (!situacao.baixadas[padrao.id]) baixarComProgresso(padrao);
  else setTimeout(() => precarregar(padrao).catch(() => {}), 1500); // deixa a voz pronta na memória
  if (!situacao.temChave) setTimeout(() => avisar("Para o Jarvis pensar, cole a chave do Claude em Ajustes → Motor do Jarvis."), 2500);
  apresentarNovidades().catch(() => {});
  setTimeout(() => procurarAtualizacao(avisar).catch((e) => registrar("atualizacao", "falhou: " + (e && e.message || e), e)), 8000);
  // confere de novo a cada 30 minutos e sempre que o app volta para a tela
  setInterval(() => procurarAtualizacao(avisar).catch(() => {}), 30 * 60e3);
  let ultimaConf = Date.now();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && Date.now() - ultimaConf > 5 * 60e3) { ultimaConf = Date.now(); procurarAtualizacao(avisar).catch(() => {}); } });
  iniciarAvisos().catch(() => {});
  try {
    // 1ª vez com as vozes novas: troca a Faber (robótica) pela Microsoft Antônio, se disponível
    if (!localStorage.getItem("jmMigrouVoz")) { localStorage.setItem("jmMigrouVoz", "1"); if (/piper:faber$/.test(localStorage.getItem("agkVoz") || "")) localStorage.removeItem("agkVoz"); }
    if (!localStorage.getItem("agkVoz")) (0, eval)('VOZ = "claude:' + vozPadrao() + '"');
  } catch (e) {}
})();
