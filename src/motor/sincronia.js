// SINCRONIA COM O SUPABASE: login por e-mail (código de 6 dígitos) e dados iguais em todos os aparelhos.
// - O app continua lendo do aparelho (rápido, funciona sem internet);
// - cada gravação vai também para a nuvem; o que muda em outro aparelho chega na hora (tempo real);
// - sem internet, as gravações ficam numa fila e sobem quando voltar.
import { createClient } from "@supabase/supabase-js";
import { registrar } from "./registro.js";

export const PROJETO = { url: "https://epvzelriqkrywayoxuin.supabase.co", chave: "sb_publishable_7ElFDue_w6eUpzdu8dgP7A_0zru9qe8" };

export const sb = createClient(PROJETO.url, PROJETO.chave, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "jarvis-sessao" },
  realtime: { params: { eventsPerSecond: 5 } },
});

let usuario = null, canal = null, aoMudar = null;
const FILA = "jarvisFilaNuvem";
const filaLer = () => { try { return JSON.parse(localStorage.getItem(FILA) || "[]"); } catch (e) { return []; } };
const filaGravar = (l) => { try { localStorage.setItem(FILA, JSON.stringify(l)); } catch (e) {} };

export const logado = () => !!usuario;
export const emailLogado = () => (usuario && usuario.email) || "";

/** Liga a sincronia. aplicar(caminho, dados|null) é chamado quando algo muda na nuvem. */
export async function iniciarSincronia(aplicar) {
  aoMudar = aplicar;
  const { data } = await sb.auth.getSession();
  usuario = (data && data.session && data.session.user) || null;
  sb.auth.onAuthStateChange((_ev, sessao) => {
    const antes = usuario && usuario.id; usuario = (sessao && sessao.user) || null;
    if (usuario && usuario.id !== antes) conectar().catch((e) => registrar("nuvem", "falhou ao conectar: " + e.message, e));
    if (!usuario) desligar();
  });
  if (usuario) await conectar();
  window.addEventListener("online", () => subirFila());
  return logado();
}

async function conectar() {
  // 1) traz tudo da nuvem para o aparelho
  const { data, error } = await sb.from("docs").select("caminho,dados").limit(5000);
  if (error) throw error;
  const naNuvem = new Set();
  for (const d of data || []) { naNuvem.add(d.caminho); aoMudar && aoMudar(d.caminho, d.dados); }
  // 2) primeira vez: sobe o que já existia só neste aparelho
  if (!localStorage.getItem("jarvisSubiuLocal_" + usuario.id)) {
    const locais = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("jarvisDB:")) { const c = k.slice(9); if (!naNuvem.has(c)) { try { locais.push({ caminho: c, dados: JSON.parse(localStorage.getItem(k)) }); } catch (e) {} } } }
    if (locais.length) { const { error: e2 } = await sb.from("docs").upsert(locais.map((x) => ({ ...x, dono: usuario.id })), { onConflict: "dono,caminho" }); if (e2) registrar("nuvem", "não subiu os dados do aparelho: " + e2.message, e2); }
    localStorage.setItem("jarvisSubiuLocal_" + usuario.id, "1");
  }
  // 3) escuta mudanças feitas em outros aparelhos
  desligar();
  canal = sb.channel("docs-" + usuario.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "docs", filter: "dono=eq." + usuario.id }, (p) => {
      const novo = p.new && p.new.caminho ? p.new : null, velho = p.old && p.old.caminho ? p.old : null;
      if (p.eventType === "DELETE" && velho) aoMudar && aoMudar(velho.caminho, null);
      else if (novo) aoMudar && aoMudar(novo.caminho, novo.dados);
    })
    .subscribe();
  await subirFila();
  await puxarChaves();
}
function desligar() { if (canal) { try { sb.removeChannel(canal); } catch (e) {} canal = null; } }

/** Grava na nuvem (ou guarda na fila se estiver sem internet). */
export function enviar(caminho, dados) {
  if (!usuario) return;
  const l = filaLer().filter((x) => x.caminho !== caminho); l.push({ caminho, dados }); filaGravar(l);
  subirFila();
}
let subindo = false;
async function subirFila() {
  if (!usuario || subindo) return;
  subindo = true;
  try {
    let l = filaLer();
    while (l.length) {
      const x = l[0];
      const r = x.dados == null
        ? await sb.from("docs").delete().eq("dono", usuario.id).eq("caminho", x.caminho)
        : await sb.from("docs").upsert({ dono: usuario.id, caminho: x.caminho, dados: x.dados }, { onConflict: "dono,caminho" });
      if (r.error) { if (!navigator.onLine) break; registrar("nuvem", "não gravou " + x.caminho + ": " + r.error.message, r.error); }
      l = filaLer().filter((y) => !(y.caminho === x.caminho && JSON.stringify(y.dados) === JSON.stringify(x.dados)));
      filaGravar(l);
    }
  } catch (e) { /* sem internet: tenta de novo depois */ }
  subindo = false;
}

/* ---------- login por e-mail e senha ---------- */
// (o plano grátis do Supabase não deixa mudar o e-mail para mandar código; por isso: e-mail + senha,
//  com 1 clique de confirmação no e-mail só na criação da conta)
const limpo = (e) => String(e).trim().toLowerCase();
export async function entrar(email, senha) {
  const { data, error } = await sb.auth.signInWithPassword({ email: limpo(email), password: String(senha) });
  if (error) throw traduzir(error);
  return data;
}
export async function criarConta(email, senha) {
  const { data, error } = await sb.auth.signUp({ email: limpo(email), password: String(senha), options: { emailRedirectTo: "https://agkvendas.com/" } });
  if (error) throw traduzir(error);
  return { precisaConfirmar: !data.session };
}
export async function esqueciSenha(email) {
  const { error } = await sb.auth.resetPasswordForEmail(limpo(email), { redirectTo: "https://agkvendas.com/" });
  if (error) throw traduzir(error);
}
function traduzir(e) {
  const m = String((e && e.message) || e);
  const t = /Invalid login credentials/i.test(m) ? "E-mail ou senha incorretos."
    : /Email not confirmed/i.test(m) ? "Falta confirmar: abra o e-mail do Supabase e clique no link de confirmação. Depois toque em Entrar."
    : /User already registered/i.test(m) ? "Esse e-mail já tem conta. Toque em Entrar."
    : /Password should be at least/i.test(m) ? "A senha precisa ter pelo menos 8 caracteres."
    : /rate limit|too many/i.test(m) ? "Muitas tentativas. Espere alguns minutos."
    : /signups? not allowed|signup.*disabled/i.test(m) ? "O cadastro de contas novas está fechado por segurança. Use o e-mail da conta que já existe."
    : m;
  const x = new Error(t); x.original = m; return x;
}
export async function sair() { await sb.auth.signOut(); }

/* ---------- cofre de chaves na nuvem (tabela "chaves", protegida pela conta) ---------- */
let aoChegarChave = null, lerLocal = null;
const NOMES_CHAVES = ["anthropic", "google_maps", "google_tts", "elevenlabs", "groq"];
export function aoReceberChave(f, ler) { aoChegarChave = f; lerLocal = ler; }
export async function enviarChave(nome, valor) {
  if (!usuario) return;
  const r = valor ? await sb.from("chaves").upsert({ dono: usuario.id, nome, valor, atualizado: new Date().toISOString() }, { onConflict: "dono,nome" })
                  : await sb.from("chaves").delete().eq("dono", usuario.id).eq("nome", nome);
  if (r.error) registrar("nuvem", "não guardei a chave " + nome + " na nuvem: " + r.error.message, null);
}
export async function puxarChaves() {
  if (!usuario || !aoChegarChave) return;
  const { data, error } = await sb.from("chaves").select("nome,valor");
  if (error) { registrar("nuvem", "não li as chaves da nuvem: " + error.message, null); return; }
  const naNuvem = new Set();
  for (const c of data || []) { naNuvem.add(c.nome); await aoChegarChave(c.nome, c.valor); }
  // chave colada antes do login: sobe agora
  if (lerLocal) for (const n of NOMES_CHAVES) if (!naNuvem.has(n)) { const v = await lerLocal(n); if (v) await enviarChave(n, v); }
  window.dispatchEvent(new Event("jm-chaves"));
}

/** Registro de erros também na nuvem (para o Claude ver de qualquer lugar). */
export function registrarNaNuvem(item) { if (usuario) sb.from("registro").insert({ onde: item.onde, msg: item.msg, detalhe: item.detalhe || null }).then(() => {}, () => {}); }
