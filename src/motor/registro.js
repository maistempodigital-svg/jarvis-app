// REGISTRO DE ERROS do app inteiro: tudo que falhar fica anotado (com data e onde),
// aparece em Ajustes → Registro de erros, e dá para copiar e mandar para o Claude corrigir.
const CHAVE = "jarvisRegistro";
const MAX = 200;
let extra = null;
/** Outra saída para os erros (ex.: nuvem). */
export function aoRegistrar(f) { extra = f; }

export function lerRegistro() { try { return JSON.parse(localStorage.getItem(CHAVE) || "[]"); } catch (e) { return []; } }
export function limparRegistro() { try { localStorage.removeItem(CHAVE); } catch (e) {} }

/** registrar("voz", "Microsoft falhou", detalhe) */
export function registrar(onde, mensagem, detalhe) {
  const item = { quando: new Date().toISOString(), onde: String(onde || "app"), msg: String(mensagem || "erro").slice(0, 400) };
  if (detalhe) item.detalhe = String(detalhe && (detalhe.stack || detalhe.message || detalhe)).slice(0, 800);
  try { const l = lerRegistro(); l.unshift(item); localStorage.setItem(CHAVE, JSON.stringify(l.slice(0, MAX))); } catch (e) {}
  console.warn("[Jarvis]", item.onde, item.msg);
  try { extra && extra(item); } catch (e) {}
  return item;
}

export function textoRegistro() {
  return lerRegistro().map((r) => `${new Date(r.quando).toLocaleString("pt-BR")} · ${r.onde} · ${r.msg}${r.detalhe ? "\n   " + r.detalhe.split("\n")[0] : ""}`).join("\n") || "Nenhum erro registrado.";
}

// pega qualquer erro não tratado do app (motor e tela)
window.addEventListener("error", (e) => { if (e && e.message && !/ResizeObserver/.test(e.message)) registrar("tela", e.message, e.error || (e.filename + ":" + e.lineno)); });
window.addEventListener("unhandledrejection", (e) => { const r = e && e.reason; registrar("tela", (r && (r.message || r.code)) || String(r), r); });
