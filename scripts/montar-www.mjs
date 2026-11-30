// Monta a pasta www/ (o que vai dentro do app do celular, do programa do PC e do link):
//  1) copia a tela do Jarvis (src/painel.html — a MESMA do painel, com os hologramas)
//  2) liga o motor (src/motor) no lugar das peças do Claude.ai
//  3) copia os arquivos da voz offline
// Se alguma troca não encontrar o trecho esperado, PARA com erro (melhor parar do que montar quebrado).
import { build } from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const www = path.join(raiz, "www");
const pac = JSON.parse(fs.readFileSync(path.join(raiz, "package.json"), "utf8"));
const versao = process.env.VERSAO || pac.version;

fs.rmSync(www, { recursive: true, force: true });
fs.mkdirSync(path.join(www, "ort"), { recursive: true });
fs.mkdirSync(path.join(www, "piper"), { recursive: true });

await build({
  entryPoints: [path.join(raiz, "src/motor/index.js")],
  bundle: true, format: "iife", target: ["chrome100"], minify: true, sourcemap: false,
  outfile: path.join(www, "motor.js"),
  define: { __VERSAO__: JSON.stringify(versao) },
  logLevel: "warning",
  external: ["fs", "path", "url", "worker_threads", "crypto"], // só usados quando roda no Node (nunca no app)
});
await build({ // trabalhador da voz (roda em segundo plano, a tela não trava)
  entryPoints: [path.join(raiz, "src/motor/voz-trabalho.js")],
  bundle: true, format: "iife", target: ["chrome100"], minify: true, sourcemap: false,
  outfile: path.join(www, "voz-trabalho.js"), logLevel: "warning",
  external: ["fs", "path", "url", "worker_threads", "crypto"],
});
fs.copyFileSync(path.join(raiz, "src/motor/motor.css"), path.join(www, "motor.css"));
fs.copyFileSync(path.join(raiz, "recursos/www-extra/config-legado.json"), path.join(www, "config-legado.json"));

const nm = (p) => path.join(raiz, "node_modules", p);
for (const f of ["ort-wasm-simd.wasm"]) /* celulares e PCs atuais têm SIMD: app mais leve */ fs.copyFileSync(nm("onnxruntime-web/dist/" + f), path.join(www, "ort", f));
for (const f of ["piper_phonemize.wasm", "piper_phonemize.data"]) fs.copyFileSync(nm("@diffusionstudio/piper-wasm/build/" + f), path.join(www, "piper", f));

let html = fs.readFileSync(path.join(raiz, "src/painel.html"), "utf8").replace(/\r\n/g, "\n"); // Windows troca as quebras de linha
const trocas = [
  ["liga o motor antes do script do painel", '<script>\n"use strict";', '<link rel="stylesheet" href="motor.css">\n<script src="motor.js"></script>\n<script>\n"use strict";'],
  ["voz padrão = Faber (estilo Jarvis)", 'let VOZ = "claude:buttery";', 'let VOZ = window.JARVIS_MOTOR ? "claude:piper:faber" : "claude:buttery";'],
  ["lista de vozes vem do motor", 'const VOZES_CLAUDE = [["buttery", "Voz 1"], ["rounded", "Voz 2"], ["glassy", "Voz 3"], ["airy", "Voz 4"]];',
    'const VOZES_CLAUDE = [["buttery", "Voz 1"], ["rounded", "Voz 2"], ["glassy", "Voz 3"], ["airy", "Voz 4"]];\nconst vozesMotor = () => window.JARVIS_MOTOR ? window.JARVIS_MOTOR.vozes() : VOZES_CLAUDE.map(([v, n]) => [v, n, "Voz natural do Claude"]);'],
  ["mostra as vozes do motor em Ajustes", 'VOZES_CLAUDE.map(([v, n]) => item("claude:" + v, n, "Voz natural do Claude"))', 'vozesMotor().map(([v, n, s]) => item("claude:" + v, n, s))'],
  ["só vozes do Brasil no computador", "filter((v) => /^pt/i.test(v.lang))", "filter((v) => /^pt[-_]br/i.test(v.lang))"],
  ["app nativo: sem faixa de instalar na tela inicial", "function mostrarFaixa() { try { return ", "function mostrarFaixa() { try { if (window.JARVIS_MOTOR) return false; return "],
  ["app: sem o campo de link do controle remoto (vira automático na etapa 2)", "<div class=\"rot\" style=\"margin-top:14px\">Controle remoto do Chrome</div><div class=\"pq\">Cole aqui o link da conversa \"Jarvis · Controle remoto\" (claude.ai/chat/...).</div><div style=\"display:flex;gap:8px;margin-top:6px\"><input type=\"url\" id=\"controleUrl\" value=\"${esc((S.controle && S.controle.url) || \"\")}\" placeholder=\"https://claude.ai/chat/...\" style=\"flex:1;height:40px;border-radius:10px;border:1px solid var(--borda);background:var(--card);color:var(--txt);padding:0 8px\"><button class=\"btn\" id=\"controleSalvar\" style=\"height:40px\">Salvar</button></div>", ""],
  ["app: sem as vozes do aparelho na lista (só a voz do Jarvis)", "${VOZES_PC.map(", "${(window.JARVIS_MOTOR ? [] : VOZES_PC).map("],
  ["app mais leve: esfera grande a 30 quadros/s", "const passo = (ms) => { if (!document.body.contains(cv)) return; desenhar(ctx, W, H, ms / 1000, nivel(ms / 1000), false); rafOrb = requestAnimationFrame(passo); };",
    "let ultQ = 0; const passo = (ms) => { if (!document.body.contains(cv)) return; if (window.JARVIS_MOTOR && ms - ultQ < 33) { rafOrb = requestAnimationFrame(passo); return; } ultQ = ms; desenhar(ctx, W, H, ms / 1000, nivel(ms / 1000), false); rafOrb = requestAnimationFrame(passo); };"],
  ["app mais leve: bolinha do menu a 20 quadros/s", "const passo = (ms) => { if (!document.body.contains(cv)) return; desenhar(ctx, 60, 60,",
    "let ultM = 0; const passo = (ms) => { if (!document.body.contains(cv)) return; if (window.JARVIS_MOTOR && ms - ultM < 50) { rafMini = requestAnimationFrame(passo); return; } ultM = ms; desenhar(ctx, 60, 60,"],
  ["app mais leve: menos fios na esfera", "esferaEnergia(ctx, L.cx, L.cy, R * 1.12, t * 0.45, amp, esc2, 64, 0);", "esferaEnergia(ctx, L.cx, L.cy, R * 1.12, t * 0.45, amp, esc2, window.JARVIS_MOTOR ? 40 : 64, 0);"],
  ["app mais leve: desenho em resolução menor", "function prepararCanvas(cv, W, H) { H = H || W; const dpr = Math.min(window.devicePixelRatio || 1, 1.5);", "function prepararCanvas(cv, W, H) { H = H || W; const dpr = Math.min(window.devicePixelRatio || 1, window.JARVIS_MOTOR ? 1.25 : 1.5);"],
  ["botão do teclado no topo (liga/desliga a barra de escrever)", '<button class="bt-ic" id="instalar" aria-label="Instalar na tela inicial"', '${window.JARVIS_MOTOR ? window.JARVIS_MOTOR.botaoDigitar() : ""}<button class="bt-ic" id="instalar" aria-label="Instalar na tela inicial"'],
  ["tour só quando pedir (não abre sozinho)", 'setTimeout(() => { try { if (!localStorage.getItem("agkTour")) tour(0); } catch (e) {} }, 1500);', 'setTimeout(() => { try { if (!window.JARVIS_MOTOR && !localStorage.getItem("agkTour")) tour(0); } catch (e) {} }, 1500);'],
  ["hologramas sempre com X para fechar", '${p.auto ? "" : `<button class="holo-x"', '${p.auto && !window.JARVIS_MOTOR ? "" : `<button class="holo-x"'],
  ["arrastar o holograma para baixo fecha (no painel todo, não só no título)", 'alvo = e.target.closest(".holo-p.frente .holo-cab"); if (!alvo) return;', 'alvo = e.target.closest(window.JARVIS_MOTOR ? ".holo-p.frente" : ".holo-p.frente .holo-cab"); if (!alvo) return; { const cp = e.target.closest(".holo-corpo"); if (cp && cp.scrollTop > 0) { alvo = null; return; } }'],
  ["arrastar para baixo fecha também os automáticos", 'if (dy > 70 && Math.abs(dy) > Math.abs(dx)) { const p = L[HOLO.ativo]; if (p && !p.auto) holoFechar(p.id); }', 'if (dy > 60 && Math.abs(dy) > Math.abs(dx)) { const p = L[HOLO.ativo]; if (p && (!p.auto || window.JARVIS_MOTOR)) holoFechar(p.id); }'],
  ["time dos 15 agentes no lugar da Equipe antiga", "  <div class=\"rot\">Equipe</div><div class=\"sec lista\" style=\"margin-top:0\">\n    ${linha(\"Jarvis\", \"Gerente · fala com você e distribui\", \"Ativo\", \"var(--ok)\")}\n    ${linha(\"Agente Google Meu Negócio\", \"Respostas e posts · modo Aprovar\", \"Ativo\", \"var(--ok)\")}\n    ${linha(\"Agente Meta\", \"Instagram e Facebook\", \"Em breve\", \"var(--borda)\")}\n    ${linha(\"Agente de Anúncios\", \"Meta Ads e Google Ads\", \"Em breve\", \"var(--borda)\")}\n    ${linha(\"Agente de Vídeo e Imagem\", \"Edição com narração grátis\", \"Em breve\", \"var(--borda)\")}\n    ${linha(\"Agente de Site\", \"Desligado por enquanto\", \"Desligado\", \"var(--borda)\")}\n  </div>\n  <div class=\"rot\">Quem trabalha</div><div class=\"sec lista\" style=\"margin-top:0\">\n    ${linha(\"Nuvem (GitHub)\", \"Lê o Google 8h40, 12h40 e 18h40 · grátis\", \"Ativa\", \"var(--ok)\")}\n    ${linha(\"Claude (seu plano)\", \"Escreve as respostas e cuida do painel\", \"Ativo\", \"var(--ok)\")}\n    ${linha(\"PC do Adriano\", \"Emergência e vídeos\", \"Reserva\", \"var(--borda)\")}\n    ${linha(\"API do Claude (US$ 100)\", \"Só se precisar\", \"Reserva\", \"var(--borda)\")}\n  </div>\n", "  ${window.JARVIS_MOTOR && window.JARVIS_MOTOR.blocoTime ? window.JARVIS_MOTOR.blocoTime() : \"\"}\n"],
  ["os 10 agentes na volta da esfera", "const AGS = [\n  { id: \"google\", nome: \"Atlas\", papel: \"Google Meu Negócio\" },\n  { id: \"meta\", nome: \"Luna\", papel: \"Instagram e Facebook\" },\n  { id: \"anuncios\", nome: \"Orion\", papel: \"Anúncios\" },\n  { id: \"video\", nome: \"Íris\", papel: \"Vídeo e Imagem\" },\n  { id: \"pesquisa\", nome: \"Vega\", papel: \"Pesquisador\" },\n  { id: \"whatsapp\", nome: \"Eco\", papel: \"WhatsApp\" },\n  { id: \"tarefas\", nome: \"Nova\", papel: \"Tarefas\" }\n];", "const AGS = [\n  { id: \"pesquisa\", nome: \"Vega\", papel: \"Estratégia e Pesquisa\" },\n  { id: \"google\", nome: \"Atlas\", papel: \"Google Meu Negócio\" },\n  { id: \"video\", nome: \"Íris\", papel: \"Criação\" },\n  { id: \"meta\", nome: \"Luna\", papel: \"Instagram e Facebook\" },\n  { id: \"anuncios\", nome: \"Orion\", papel: \"Anúncios\" },\n  { id: \"whatsapp\", nome: \"Eco\", papel: \"WhatsApp e CRM\" },\n  { id: \"cometa\", nome: \"Cometa\", papel: \"Prospecção\" },\n  { id: \"auditor\", nome: \"Argos\", papel: \"Auditor\" },\n  { id: \"site\", nome: \"Zênite\", papel: \"Site (em breve)\" }\n];"],
  ["ícones dos agentes novos", "  else { ctx.beginPath(); ctx.moveTo(x - s * 0.36, y - s * 0.58);", "  else if (id === \"cometa\") { ctx.beginPath(); ctx.arc(x + s * 0.3, y - s * 0.3, s * 0.3, 0, 6.283); ctx.fill(); [[-0.05, 0.05, -0.62, 0.62], [0.12, -0.2, -0.42, 0.7], [-0.2, 0.12, -0.7, 0.42]].forEach(([a1, b1, a2, b2]) => { ctx.beginPath(); ctx.moveTo(x + a1 * s, y + b1 * s); ctx.lineTo(x + a2 * s, y + b2 * s); ctx.stroke(); }); }\n  else if (id === \"auditor\") { ctx.beginPath(); ctx.moveTo(x - s * 0.72, y); ctx.quadraticCurveTo(x, y - s * 0.72, x + s * 0.72, y); ctx.quadraticCurveTo(x, y + s * 0.72, x - s * 0.72, y); ctx.closePath(); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, s * 0.22, 0, 6.283); ctx.fill(); }\n  else if (id === \"site\") { const r = s * 0.66; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - r, y - r * 0.8, r * 2, r * 1.6, r * 0.2); else ctx.rect(x - r, y - r * 0.8, r * 2, r * 1.6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - r, y - r * 0.38); ctx.lineTo(x + r, y - r * 0.38); ctx.stroke(); }\n  else { ctx.beginPath(); ctx.moveTo(x - s * 0.36, y - s * 0.58);"],
  ["chave sobrando no cartão de aprovação", "📲 Mandar para o meu WhatsApp (perguntar ao cliente)</button>` : \"\"}}\n  </div>`;", "📲 Mandar para o meu WhatsApp (perguntar ao cliente)</button>` : \"\"}\n  </div>`;"],
  ["aviso de publicação na tela Aprovar", "<div class=\"sec\"><button class=\"btn\" data-agora=\"1\" style=\"width:100%;height:40px;border-color:var(--red);color:var(--red)\">⚡ Fazer agora</button><div style=\"text-align:right;margin-top:4px\">${ajuda(\"agora\")}</div><div class=\"pq\" style=\"margin-top:4px\">Depois de aprovar, toque em Fazer agora para publicar sem esperar a rodada.</div></div>", "<div class=\"sec\"><div class=\"pq\">Depois de aprovar, o robô publica em até 20 minutos (das 8h às 20h; nada sai de sexta 15h a sábado 20h).</div></div>"],
  ["aprovar resposta pelo chat só com confirmação na tela", "    execute: async ({ id, texto }) => { if (!S.sugestoes[id]) throw new Error(\"id não encontrado\"); return { ok: await aprovar(id, texto) }; } },", "    execute: async ({ id, texto }) => { const s0 = S.sugestoes[id]; if (!s0) throw new Error(\"id não encontrado\");\n      /* segurança: o texto das avaliações vem de desconhecidos; nada é aprovado sem o Adriano tocar em \"Aprovar\" na tela */\n      if (!(await confirmar(`Aprovar e publicar esta resposta para ${s0.autor || \"o cliente\"} (${s0.cliente_nome || \"\"})?\\n\\n${String(texto || s0.sugestao || \"\").slice(0, 500)}`, \"Aprovar\"))) return { ok: false, motivo: \"o Adriano não confirmou na tela\" };\n      return { ok: await aprovar(id, texto) }; } },"],
  ["ações da Meta pelo chat só com confirmação na tela", "    execute: async (x) => {\n      const cl = acharCli(x.cliente); if (!cl) throw new Error(\"cliente não encontrado\"); if (!cl.ads.length) return { ok: false, motivo: \"cliente sem conta de anúncio da Meta\" };", "    execute: async (x) => {\n      const cl = acharCli(x.cliente); if (!cl) throw new Error(\"cliente não encontrado\"); if (!cl.ads.length) return { ok: false, motivo: \"cliente sem conta de anúncio da Meta\" };\n      if (x.acao && x.acao !== \"ver\" && !(await confirmar(`Confirmar na Meta: ${x.acao}${x.valor ? \" (R$ \" + x.valor + \"/dia)\" : \"\"} · ${cl.nome || x.cliente}?`, \"Confirmar\"))) return { ok: false, motivo: \"o Adriano não confirmou na tela\" };"],
  ["botão Adicionar cliente", "  return `<header class=\"topo\"><div><h1>Clientes${ajuda(\"clientes\")}</h1><div class=\"sub\">${ativos.length} ativos · toque para abrir</div></div></header>\n  <div class=\"sec lista\">${ativos.map(card).join(\"\")}</div>", "  return `<header class=\"topo\"><div style=\"flex:1\"><h1>Clientes${ajuda(\"clientes\")}</h1><div class=\"sub\">${ativos.length} ativos · toque para abrir</div></div><button class=\"btn pri\" data-jm-cli-novo style=\"height:40px;white-space:nowrap\">+ Adicionar</button></header>\n  ${CLIENTES.length ? \"\" : '<div class=\"vazio\">Nenhum cliente ainda. Os do Google aparecem sozinhos quando o robô ler a sua conta; os outros, toque em <b>+ Adicionar</b>.</div>'}\n  <div class=\"sec lista\">${ativos.map(card).join(\"\")}</div>"],
  ["botão Editar ligações do cliente", "<div class=\"pq\">${abas.filter((k) => SVC_REAIS.includes(k) && sv[k]).map((k) => ROT_SVC[k]).join(\" · \") || \"nenhum serviço ativo\"}</div></div></header>", "<div class=\"pq\">${abas.filter((k) => SVC_REAIS.includes(k) && sv[k]).map((k) => ROT_SVC[k]).join(\" · \") || \"nenhum serviço ativo\"}</div></div><button class=\"btn\" data-jm-cli-editar=\"${esc(cl.id)}\" style=\"height:38px;white-space:nowrap\">Editar ligações</button></header>"],
  ["bloco Motor do Jarvis em Ajustes", "  ${blocoVozes()}", '  ${window.JARVIS_MOTOR ? window.JARVIS_MOTOR.blocoAjustes() : blocoVozes()}'],
];
for (const [nome, de, para] of trocas) {
  const n = html.split(de).length - 1;
  if (n !== 1) { console.error(`ERRO na troca "${nome}": achei ${n} vezes (esperava 1). A tela do painel mudou; ajuste scripts/montar-www.mjs.`); process.exit(1); }
  html = html.replace(de, para);
}
// APP ZERADO: nenhum dado de cliente do painel antigo (os clientes entram depois, pelo próprio app / Supabase)
const zerar = [
  ["contas Meta dos clientes", /const CONTAS_META = \[[\s\S]*?\n\];/, "const CONTAS_META = [];"],
  ["lista de clientes", /const CLIENTES = \[[\s\S]*?\n\];/, "const CLIENTES = [];"],
  ["WhatsApp dos clientes", /const ZAP_PADRAO = \{[^}]*\};/, "const ZAP_PADRAO = {};"],
  ["conta de anúncios base", /const CONTA_ADS_BASE = "\d+";/, 'const CONTA_ADS_BASE = "";'],
  ["WhatsApp do dono", /const MEU_ZAP = "\d+";/, 'const MEU_ZAP = "";'],
  ["centrais dos clientes", /var CENTRAIS = \{[^}]*\};/, "var CENTRAIS = {};"],
  ["tarefa agendada antiga", /const TAREFA_AGORA = "trig_\w+";/, 'const TAREFA_AGORA = "";'],
  ["avatares dos clientes", /var AVATAR_CLI = \{[^}]*\};/, "var AVATAR_CLI = {};"],
];
for (const [nome, re, para] of zerar) {
  if (!re.test(html)) { console.error(`ERRO ao zerar "${nome}": trecho não encontrado.`); process.exit(1); }
  html = html.replace(re, para);
}
// exemplos com nomes de clientes viram exemplos genéricos
html = html.replace(/Quiro Leste/g, "Cliente A").replace(/\bQuiro\b/g, "Cliente A").replace(/Ana Carla/g, "Cliente B");
const sobra = html.match(/\b\d{13,17}\b/g) || [];
if (sobra.length) console.warn("Atenção: números longos ainda na tela:", [...new Set(sobra)].slice(0, 10).join(", "));

// TOUR DO APP: passos do app de verdade (o do painel antigo falava de coisas que não existem aqui)
const PASSOS_APP = `const PASSOS = [
  { t: "Bem-vindo ao Jarvis", x: "Eu sou o Jarvis, o gerente da AGK. Vou te mostrar onde fica cada coisa. Toque em Próximo." },
  { sel: () => pc() ? "#palco" : "#miniJ", t: "Falar comigo", x: () => pc() ? "Segure o microfone ou a esfera, fale e solte. Eu entendo, passo para a equipe e respondo falando." : "Segure esta bolinha, fale e solte. Eu entendo, passo para a equipe e respondo falando." },
  { sel: "#jmDigitar", t: "Escrever ou só falar", x: "Este botão liga e desliga a barra de escrever. Desligado, a gente conversa só por voz e eu mostro tudo nos hologramas." },
  { t: "Os hologramas", x: "Quando eu mostro um painel na tela, toque no X para fechar, arraste para baixo para guardar ou arraste para os lados para trocar." },
  { sel: () => pc() ? '#lado [data-ir="clientes"]' : '#menu [data-ir="clientes"]', t: "Clientes", x: "Aqui ficam os clientes. Cada empresa tem o próprio ciclo: conhecimento, anúncios, Google e redes." },
  { sel: () => pc() ? '#lado [data-ir="aprovar"]' : '#menu [data-ir="aprovar"]', t: "Aprovar", x: "Tudo o que eu preparo espera aqui. Nada sai sem o seu ok. Apagar sempre pede duas confirmações." },
  { sel: () => pc() ? '#lado [data-ir="tarefas"]' : '#menu [data-ir="tarefas"]', t: "Tarefas", x: "As tarefas do dia e o que cada agente está fazendo." },
  { sel: () => pc() ? '#lado [data-ir="mais"]' : '#menu [data-ir="mais"]', t: "Mais e Ajustes", x: "Em Mais, depois Ajustes, ficam a chave do Claude, a minha voz, os avisos e as permissões do celular." },
  { t: "Avisos", x: "Quando tiver algo esperando você, aparece um sininho na barra do celular. Toque nele e eu te conto. Se for crítico, eu abro na frente de qualquer app." },
  { t: "Pronto", x: "Para ver este tour de novo, toque no ponto de interrogação no topo, ou em Ajustes, Fazer o tour. Estou aqui quando precisar." }
];`;
if (!/const PASSOS = \[[\s\S]*?\n\];/.test(html)) { console.error("ERRO: não achei os passos do tour."); process.exit(1); }
html = html.replace(/const PASSOS = \[[\s\S]*?\n\];/, PASSOS_APP);
// fim do script do painel: o Jarvis fala o tour e "apagar" exige DUPLA confirmação
const FIM = "\n</script>\n</body>";
if (html.split(FIM).length !== 2) { console.error("ERRO: fim do script do painel não encontrado."); process.exit(1); }
html = html.replace(FIM, `
if (window.JARVIS_MOTOR) {
  const _tour = tour;
  tour = function (i) { _tour(i); if (passo >= 0 && PASSOS[passo]) { const P = PASSOS[passo]; window.JARVIS_MOTOR.narrar(P.t + ". " + (typeof P.x === "function" ? P.x() : P.x)); } };
  const _confirmar = confirmar;
  confirmar = async function (msg, ok, perigo) {
    if (!(await _confirmar(msg, ok, perigo))) return false;
    if (!perigo) return true;
    return _confirmar("Confirmação final: isso não pode ser desfeito. Tem certeza mesmo?", "Sim, " + String(ok || "confirmar").toLowerCase() + " definitivamente", true);
  };
}` + FIM);

// voz padrão também quando a escolhida antes era do Claude.ai (não existe no app)
html = html.replace("try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; } catch (e) {}", "try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; if (window.JARVIS_MOTOR && /^claude:(buttery|rounded|glassy|airy)$/.test(VOZ)) VOZ = \"claude:piper:faber\"; } catch (e) {}");
html = html.replace(/<title>[^<]*<\/title>/, "<title>Jarvis AGK</title>");
fs.writeFileSync(path.join(www, "index.html"), html);
fs.writeFileSync(path.join(www, "versao.json"), JSON.stringify({ versao, montado: new Date().toISOString() }));
// novidades desta versão (o Jarvis apresenta depois de atualizar)
let nov = {}; try { nov = JSON.parse(fs.readFileSync(path.join(raiz, "novidades.json"), "utf8")); } catch (e) {}
fs.writeFileSync(path.join(www, "novidades.json"), JSON.stringify({ versao, ...nov }));
console.log("www/ montada · versão " + versao);
