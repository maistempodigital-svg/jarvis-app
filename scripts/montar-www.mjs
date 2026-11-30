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

// voz padrão também quando a escolhida antes era do Claude.ai (não existe no app)
html = html.replace("try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; } catch (e) {}", "try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; if (window.JARVIS_MOTOR && /^claude:(buttery|rounded|glassy|airy)$/.test(VOZ)) VOZ = \"claude:piper:faber\"; } catch (e) {}");
html = html.replace(/<title>[^<]*<\/title>/, "<title>Jarvis AGK</title>");
fs.writeFileSync(path.join(www, "index.html"), html);
fs.writeFileSync(path.join(www, "versao.json"), JSON.stringify({ versao, montado: new Date().toISOString() }));
console.log("www/ montada · versão " + versao);
