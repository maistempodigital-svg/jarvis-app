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
fs.copyFileSync(path.join(raiz, "src/motor/motor.css"), path.join(www, "motor.css"));

const nm = (p) => path.join(raiz, "node_modules", p);
for (const f of ["ort-wasm-simd.wasm", "ort-wasm.wasm"]) fs.copyFileSync(nm("onnxruntime-web/dist/" + f), path.join(www, "ort", f));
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
  ["bloco Motor do Jarvis em Ajustes", "  ${blocoVozes()}", '  ${window.JARVIS_MOTOR ? window.JARVIS_MOTOR.blocoAjustes() : ""}\n  ${blocoVozes()}'],
];
for (const [nome, de, para] of trocas) {
  const n = html.split(de).length - 1;
  if (n !== 1) { console.error(`ERRO na troca "${nome}": achei ${n} vezes (esperava 1). A tela do painel mudou; ajuste scripts/montar-www.mjs.`); process.exit(1); }
  html = html.replace(de, para);
}
// voz padrão também quando a escolhida antes era do Claude.ai (não existe no app)
html = html.replace("try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; } catch (e) {}", "try { VOZ = localStorage.getItem(\"agkVoz\") || VOZ; if (window.JARVIS_MOTOR && /^claude:(buttery|rounded|glassy|airy)$/.test(VOZ)) VOZ = \"claude:piper:faber\"; } catch (e) {}");
html = html.replace(/<title>[^<]*<\/title>/, "<title>Jarvis AGK</title>");
fs.writeFileSync(path.join(www, "index.html"), html);
fs.writeFileSync(path.join(www, "versao.json"), JSON.stringify({ versao, montado: new Date().toISOString() }));
console.log("www/ montada · versão " + versao);
