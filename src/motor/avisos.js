// AVISOS DO JARVIS (celular)
//  - sininho fixo na barra quando há pendências (tocar → o Jarvis abre e FALA as pendências);
//  - alerta crítico: abre o Jarvis por cima de qualquer app (se liberado) com som;
//  - lembretes com calma se você não viu (até 3, com intervalo), respeitando o horário de silêncio;
//  - resumo do dia num horário escolhido;
//  - tela "Liberar tudo" com as permissões do Android.
// Etapa 2: os alertas passam a chegar na hora também com o app fechado (carteiro de avisos + Supabase).
import { registerPlugin } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { config, mudarConfig } from "./config.js";
import { ehAndroid } from "./plataforma.js";

export const Alerta = registerPlugin("Alerta");

// funções e dados da tela do Jarvis (script do painel)
const doPainel = (nome) => { try { return (0, eval)(nome); } catch (e) { return undefined; } };
const chamar = (nome, ...a) => { const f = doPainel(nome); try { return typeof f === "function" ? f(...a) : undefined; } catch (e) { return undefined; } };
const contar = (nome) => { const r = chamar(nome); return Array.isArray(r) ? r.length : 0; };

/* ---------- horário de silêncio ---------- */
const minutos = (hhmm) => { const [h, m] = String(hhmm || "0:0").split(":").map(Number); return (h || 0) * 60 + (m || 0); };
export function emSilencio(agora = new Date()) {
  const c = config();
  const dia = agora.getDay(), min = agora.getHours() * 60 + agora.getMinutes();
  // sexta 15h até sábado 20h
  if (c.silencioSabado !== false && ((dia === 5 && min >= 15 * 60) || (dia === 6 && min < 20 * 60))) return true;
  const ini = minutos(c.silencioInicio || "22:00"), fim = minutos(c.silencioFim || "07:00");
  return ini > fim ? (min >= ini || min < fim) : (min >= ini && min < fim);
}

/* ---------- o que está esperando o Adriano ---------- */
export function pendencias() {
  const criticos = contar("criticos"), aprovar = contar("pendentes") + contar("redesPend"), tarefas = contar("tarefasHoje");
  return { criticos, aprovar, tarefas, total: criticos + aprovar + tarefas };
}
function textoPendencias(p) {
  const partes = [];
  if (p.criticos) partes.push(p.criticos === 1 ? "1 caso crítico" : p.criticos + " casos críticos");
  if (p.aprovar) partes.push(p.aprovar === 1 ? "1 item para aprovar" : p.aprovar + " itens para aprovar");
  if (p.tarefas) partes.push(p.tarefas === 1 ? "1 tarefa hoje" : p.tarefas + " tarefas hoje");
  return partes.join(", ");
}

/* ---------- o Jarvis fala ---------- */
export function jarvisFala(motivo) {
  const S = doPainel("S");
  try { if (S && S.tela !== "jarvis") { S.tela = "jarvis"; chamar("render"); } } catch (e) {}
  const p = pendencias();
  let t = chamar("resumoFalado");
  if (!t) t = p.total ? `Adriano, você tem ${textoPendencias(p)}. Quer que eu comece?` : "Adriano, está tudo em dia. Nada esperando você.";
  if (motivo === "critico" && p.criticos) t = `Atenção, Adriano. ${textoPendencias(p)}. Quer que eu prepare tudo para você aprovar?`;
  setTimeout(() => chamar("falar", t), 600);
  limparLembretes();
}

/* ---------- sininho e alerta crítico ---------- */
let ultimoTotal = -1, ultimoCritico = 0;
export async function atualizarSininho() {
  if (!ehAndroid() || config().sininho === false) return;
  const p = pendencias();
  if (p.total === ultimoTotal) return;
  ultimoTotal = p.total;
  try { await Alerta.sininho({ quantidade: p.total, texto: p.total ? textoPendencias(p) + ". Toque para o Jarvis te contar." : "" }); } catch (e) {}
  if (p.criticos > ultimoCritico) { ultimoCritico = p.criticos; alertaCritico("Jarvis: informação crítica", textoPendencias(p)); }
  if (!p.criticos) ultimoCritico = 0;
  if (p.total) agendarLembretes(p); else limparLembretes();
}
// Sem som de alarme (pedido do Adriano): com o app aberto, o Jarvis FALA o aviso;
// com o app fechado, chega uma notificação normal e, ao tocar, o Jarvis fala.
export async function alertaCritico(titulo, texto, forcar) {
  const aberto = typeof document === "undefined" || document.visibilityState === "visible";
  if (aberto || !ehAndroid()) {
    chamar("toast", titulo + " — " + texto, true);
    setTimeout(() => chamar("falar", "Atenção, Adriano. " + texto), 400);
    return;
  }
  if (!forcar && emSilencio() && config().criticoNoSilencio === false) return;
  try { await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e9), title: titulo, body: texto, channelId: "jarvis_lembretes", extra: { acao: "critico" } }] }); } catch (e) {}
}

/* ---------- lembretes com calma ---------- */
const ID_LEMBRETE = [9101, 9102, 9103];
async function agendarLembretes(p) {
  if (config().lembretes === false) return;
  const intervalo = Math.max(10, Number(config().lembreteMin || 30));
  try {
    await LocalNotifications.cancel({ notifications: ID_LEMBRETE.map((id) => ({ id })) });
    const agora = Date.now(), lista = [];
    for (let i = 0; i < Math.min(3, Number(config().lembretesMax || 3)); i++) {
      const quando = new Date(agora + intervalo * 60000 * (i + 1));
      if (emSilencio(quando)) continue;
      lista.push({ id: ID_LEMBRETE[i], title: "O Jarvis está te esperando", body: `${textoPendencias(p)}. Posso fazer para você?`, schedule: { at: quando, allowWhileIdle: true }, extra: { acao: "pendencias" }, channelId: "jarvis_lembretes" });
    }
    if (lista.length) await LocalNotifications.schedule({ notifications: lista });
  } catch (e) {}
}
export async function limparLembretes() { try { await LocalNotifications.cancel({ notifications: ID_LEMBRETE.map((id) => ({ id })) }); } catch (e) {} }

/* ---------- resumo do dia ---------- */
export async function agendarResumo() {
  if (!ehAndroid()) return;
  try {
    await LocalNotifications.cancel({ notifications: [{ id: 9200 }] });
    const c = config(); if (c.resumoLigado === false) return;
    const [h, m] = String(c.resumoHora || "08:00").split(":").map(Number);
    await LocalNotifications.schedule({ notifications: [{ id: 9200, title: "Bom dia, Adriano", body: "Toque para ouvir o resumo do dia.", schedule: { on: { hour: h || 8, minute: m || 0 }, allowWhileIdle: true, repeats: true }, extra: { acao: "resumo" }, channelId: "jarvis_lembretes" }] });
  } catch (e) {}
}

/* ---------- permissões ("Liberar tudo") ---------- */
export async function estadoPermissoes() {
  if (!ehAndroid()) return null;
  try { return await Alerta.estado(); } catch (e) { return null; }
}
export async function liberar(tipo) {
  if (tipo === "notificacoes") { try { const r = await LocalNotifications.requestPermissions(); if (r.display === "granted") return; } catch (e) {} }
  try { await Alerta.abrirAjuste({ tipo }); } catch (e) {}
}

/* ---------- ligar tudo ao abrir ---------- */
export async function iniciarAvisos() {
  if (!ehAndroid()) return;
  try {
    await LocalNotifications.createChannel({ id: "jarvis_lembretes", name: "Lembretes do Jarvis", description: "Lembretes e resumo do dia", importance: 4, visibility: 1 });
    await LocalNotifications.requestPermissions();
  } catch (e) {}
  LocalNotifications.addListener("localNotificationActionPerformed", (ev) => { const a = ev && ev.notification && ev.notification.extra && ev.notification.extra.acao; if (a) jarvisFala(a); });
  Alerta.addListener("acao", (d) => d && d.acao && jarvisFala(d.acao));
  try { const r = await Alerta.acaoPendente(); if (r && r.acao) setTimeout(() => jarvisFala(r.acao), 2500); } catch (e) {}
  agendarResumo();
  setInterval(atualizarSininho, 60000);
  setTimeout(atualizarSininho, 5000);
}
export { mudarConfig };

/* ---------- avisos que chegam da nuvem (robôs: publicado no automático, sugestões, erros, casos críticos) ---------- */
const VISTOS = "jmAvisosVistos";
export function ouvirAvisosDaNuvem(db) {
  let vistos; try { vistos = new Set(JSON.parse(localStorage.getItem(VISTOS) || "[]")); } catch (e) { vistos = new Set(); }
  let primeira = true;
  db.collection("avisos").onSnapshot(async (q) => {
    const novos = (q.docs || []).filter((d) => !vistos.has(d.id)).map((d) => ({ id: d.id, ...d.data() })).filter((a) => a.tipo !== "teste" && a.lido !== true);
    novos.forEach((a) => vistos.add(a.id));
    try { localStorage.setItem(VISTOS, JSON.stringify([...vistos].slice(-300))); } catch (e) {}
    if (primeira) { primeira = false; if (novos.length > 3) return; } // ao abrir o app pela 1ª vez não dispara uma enxurrada
    for (const a of novos.slice(-5)) {
      if (a.tipo === "critico") { alertaCritico(a.titulo || "Jarvis", a.texto || ""); continue; }
      if (!ehAndroid()) { chamar("toast", (a.titulo ? a.titulo + " — " : "") + (a.texto || ""), true); continue; }
      if (emSilencio()) continue;
      try { await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Math.random() * 1e9), title: a.titulo || "Jarvis", body: a.texto || "", channelId: "jarvis_lembretes", extra: { acao: a.tipo === "aprovar" || a.tipo === "sugestao" ? "pendencias" : "aviso" } }] }); } catch (e) {}
    }
    atualizarSininho();
  });
}
