// VOZES NEURAIS (mais naturais), todas em português do Brasil:
//  - Microsoft (grátis, sem chave, não oficial)  → id "ms:pt-BR-AntonioNeural"
//  - Google Cloud (chave; cota grátis mensal)   → id "google:pt-BR-Chirp3-HD-Charon"
//  - ElevenLabs (chave; cota grátis pequena)     → id "eleven:<id da voz>"
// Cada função devolve o áudio em bytes (MP3) para a tela tocar.
import { registerPlugin } from "@capacitor/core";
import { lerChave } from "./cofre.js";
import { ehAndroid, ehPC } from "./plataforma.js";
import { contarVoz } from "./gastos.js";

const VozNuvem = registerPlugin("VozNuvem");
const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
function erro(code, message) { const e = new Error(message); e.code = code; return e; }

// Só vozes MASCULINAS do Brasil. A Microsoft não garante todas no serviço grátis: o app confere uma por uma
// (conferirVozesMS) e só mostra as que realmente devolveram áudio. A Antônio é a que sempre funcionou.
export const VOZES_MS = [
  { id: "ms:pt-BR-AntonioNeural", nome: "Antônio (Microsoft)", sub: "Masculina · natural · grátis · precisa de internet" },
  { id: "ms:pt-BR-DonatoNeural", nome: "Donato (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-FabioNeural", nome: "Fábio (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-HumbertoNeural", nome: "Humberto (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-JulioNeural", nome: "Júlio (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-NicolauNeural", nome: "Nicolau (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-ValerioNeural", nome: "Valério (Microsoft)", sub: "Masculina · grátis" },
  { id: "ms:pt-BR-MacerioMultilingualNeural", nome: "Macério (Microsoft)", sub: "Masculina · expressiva · grátis" },
];
const MS_SEMPRE = "ms:pt-BR-AntonioNeural";
const CONF = "jmVozesMSConferidas";
const lerConf = () => { try { return JSON.parse(localStorage.getItem(CONF) || "null"); } catch (e) { return null; } };
/** Vozes da Microsoft que funcionaram no último teste (sem teste ainda: só a Antônio). */
export function vozesMSFuncionando() {
  const c = lerConf();
  return VOZES_MS.filter((v) => v.id === MS_SEMPRE || (c && c.ok && c.ok[v.id]));
}
export function situacaoConferenciaMS() { const c = lerConf(); return { quando: c && c.quando, testadas: c ? Object.keys(c.ok || {}).length : 0, conferindo }; }
let conferindo = false;
/** Testa cada voz masculina com uma palavra e guarda quais funcionam. Roda sozinho 1 vez por semana. */
export async function conferirVozesMS(forcar = false) {
  if (!disponivelMS() || conferindo) return vozesMSFuncionando();
  const c = lerConf();
  if (!forcar && c && Date.now() - new Date(c.quando).getTime() < 7 * 864e5) return vozesMSFuncionando();
  conferindo = true;
  const ok = {}, erros = {};
  try {
    for (const v of VOZES_MS) {
      try {
        const bytes = await Promise.race([falarMicrosoft(v.id.slice(3), "Oi.", {}, false), new Promise((_, n) => setTimeout(() => n(new Error("demorou")), 15000))]);
        ok[v.id] = !!(bytes && bytes.byteLength > 800);
        if (!ok[v.id]) erros[v.id] = "sem áudio";
      } catch (e) { ok[v.id] = false; erros[v.id] = (e && e.message) || String(e); }
    }
    // se nem a Antônio respondeu, é falta de internet: não guarda o teste (tenta de novo depois)
    if (ok[MS_SEMPRE]) localStorage.setItem(CONF, JSON.stringify({ quando: new Date().toISOString(), ok, erros }));
  } catch (e) {} finally { conferindo = false; }
  return vozesMSFuncionando();
}
export const disponivelMS = () => ehAndroid() || ehPC();

/** pct: velocidade 1.0 = normal → "+0%" */
const pct = (v) => { const n = Math.round((Number(v || 1) - 1) * 100); return (n >= 0 ? "+" : "") + n + "%"; };

export async function falarMicrosoft(voz, texto, { velocidade = 1, grave = false } = {}, contar = true) {
  const dados = { texto, voz, taxa: pct(velocidade), tom: grave ? "-6Hz" : "+0Hz" };
  if (contar) contarVoz("microsoft", String(texto).length);
  if (ehAndroid()) { const r = await VozNuvem.microsoft(dados); return b64(r.audio); }
  if (ehPC()) return b64(await window.jarvisPC.vozMicrosoft(dados));
  throw erro("ms_indisponivel", "a voz da Microsoft só funciona no app do celular e do computador");
}

export async function falarGoogle(voz, texto, { velocidade = 1, grave = false } = {}) {
  const chave = await lerChave("google_tts");
  if (!chave) throw erro("sem_chave", "falta a chave do Google (Ajustes → Voz)");
  const chirp = /Chirp/i.test(voz);
  const audioConfig = { audioEncoding: "MP3", speakingRate: Math.max(0.5, Math.min(2, velocidade)) };
  if (!chirp) audioConfig.pitch = grave ? -2 : 0; // as vozes Chirp não aceitam mudar o tom
  const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize?key=" + encodeURIComponent(chave), {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ input: { text: texto }, voice: { languageCode: "pt-BR", name: voz }, audioConfig }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro(r.status === 429 ? "cota" : "google_" + r.status, (j.error && j.error.message) || "Google respondeu " + r.status);
  contarVoz("google", String(texto).length);
  return b64(j.audioContent);
}

export async function listarGoogle() {
  const chave = await lerChave("google_tts");
  if (!chave) throw erro("sem_chave", "falta a chave do Google");
  const r = await fetch("https://texttospeech.googleapis.com/v1/voices?languageCode=pt-BR&key=" + encodeURIComponent(chave));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro("google_" + r.status, (j.error && j.error.message) || "Google respondeu " + r.status);
  const ordem = (n) => (/Chirp3-HD/.test(n) ? 0 : /Chirp/.test(n) ? 1 : /Neural2/.test(n) ? 2 : /Wavenet/.test(n) ? 3 : 4);
  // só masculinas do Brasil
  return (j.voices || []).filter((v) => (v.languageCodes || []).includes("pt-BR") && v.ssmlGender === "MALE")
    .sort((a, b) => ordem(a.name) - ordem(b.name) || a.name.localeCompare(b.name))
    .map((v) => ({ id: "google:" + v.name, nome: v.name.replace("pt-BR-", "").replace(/-/g, " ") + " (Google)", sub: (v.ssmlGender === "MALE" ? "Masculina" : v.ssmlGender === "FEMALE" ? "Feminina" : "Voz") + " · " + (/Chirp3-HD/.test(v.name) ? "a mais natural do Google" : /Neural2|Wavenet/.test(v.name) ? "neural" : "padrão") }));
}

export async function falarEleven(vozId, texto, { velocidade = 1 } = {}) {
  const chave = await lerChave("elevenlabs");
  if (!chave) throw erro("sem_chave", "falta a chave da ElevenLabs (Ajustes → Voz)");
  const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(vozId) + "?output_format=mp3_44100_128", {
    method: "POST", headers: { "content-type": "application/json", "xi-api-key": chave, accept: "audio/mpeg" },
    body: JSON.stringify({ text: texto, model_id: "eleven_multilingual_v2", voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.35, speed: Math.max(0.7, Math.min(1.2, velocidade)) } }),
  });
  if (!r.ok) { const j = await r.json().catch(() => ({})); const d = j.detail || {}; throw erro(r.status === 401 && /quota/i.test(JSON.stringify(d)) ? "cota" : "eleven_" + r.status, d.message || JSON.stringify(d).slice(0, 160) || "ElevenLabs respondeu " + r.status); }
  contarVoz("eleven", String(texto).length);
  return r.arrayBuffer();
}

export async function listarEleven() {
  const chave = await lerChave("elevenlabs");
  if (!chave) throw erro("sem_chave", "falta a chave da ElevenLabs");
  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": chave } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro("eleven_" + r.status, (j.detail && j.detail.message) || "ElevenLabs respondeu " + r.status);
  // tira as femininas; as clonadas/criadas (sem gênero marcado) ficam
  return (j.voices || []).filter((v) => !(v.labels && /female|feminin/i.test(String(v.labels.gender || "")))).map((v) => ({ id: "eleven:" + v.voice_id, nome: v.name + " (ElevenLabs)", sub: [v.labels && v.labels.gender, v.labels && v.labels.accent, v.category === "cloned" ? "voz clonada" : ""].filter(Boolean).join(" · ") || "voz da sua conta" }));
}

/** Uso real da conta ElevenLabs (letras usadas / limite do plano e quando zera). */
export async function usoEleven() {
  const chave = await lerChave("elevenlabs");
  if (!chave) throw erro("sem_chave", "falta a chave da ElevenLabs");
  const r = await fetch("https://api.elevenlabs.io/v1/user/subscription", { headers: { "xi-api-key": chave } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro("eleven_" + r.status, (j.detail && j.detail.message) || (r.status === 401 ? "a chave não tem permissão para ler o plano (marque 'User: Read' ao criar a chave)" : "ElevenLabs respondeu " + r.status));
  return { plano: j.tier, usadas: +j.character_count || 0, limite: +j.character_limit || 0, zeraEm: j.next_character_count_reset_unix ? new Date(j.next_character_count_reset_unix * 1000) : null };
}
