// VOZES NEURAIS (mais naturais), todas em português do Brasil:
//  - Microsoft (grátis, sem chave, não oficial)  → id "ms:pt-BR-AntonioNeural"
//  - Google Cloud (chave; cota grátis mensal)   → id "google:pt-BR-Chirp3-HD-Charon"
//  - ElevenLabs (chave; cota grátis pequena)     → id "eleven:<id da voz>"
// Cada função devolve o áudio em bytes (MP3) para a tela tocar.
import { registerPlugin } from "@capacitor/core";
import { lerChave } from "./cofre.js";
import { ehAndroid, ehPC } from "./plataforma.js";

const VozNuvem = registerPlugin("VozNuvem");
const b64 = (s) => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
function erro(code, message) { const e = new Error(message); e.code = code; return e; }

export const VOZES_MS = [
  { id: "ms:pt-BR-AntonioNeural", nome: "Antônio (Microsoft)", sub: "Masculina · natural · grátis · precisa de internet" },
  { id: "ms:pt-BR-ThalitaMultilingualNeural", nome: "Thalita (Microsoft)", sub: "Feminina · muito natural e expressiva · grátis" },
  { id: "ms:pt-BR-FranciscaNeural", nome: "Francisca (Microsoft)", sub: "Feminina · natural · grátis" },
];
export const disponivelMS = () => ehAndroid() || ehPC();

/** pct: velocidade 1.0 = normal → "+0%" */
const pct = (v) => { const n = Math.round((Number(v || 1) - 1) * 100); return (n >= 0 ? "+" : "") + n + "%"; };

export async function falarMicrosoft(voz, texto, { velocidade = 1, grave = false } = {}) {
  const dados = { texto, voz, taxa: pct(velocidade), tom: grave ? "-6Hz" : "+0Hz" };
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
  return b64(j.audioContent);
}

export async function listarGoogle() {
  const chave = await lerChave("google_tts");
  if (!chave) throw erro("sem_chave", "falta a chave do Google");
  const r = await fetch("https://texttospeech.googleapis.com/v1/voices?languageCode=pt-BR&key=" + encodeURIComponent(chave));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro("google_" + r.status, (j.error && j.error.message) || "Google respondeu " + r.status);
  const ordem = (n) => (/Chirp3-HD/.test(n) ? 0 : /Chirp/.test(n) ? 1 : /Neural2/.test(n) ? 2 : /Wavenet/.test(n) ? 3 : 4);
  return (j.voices || []).filter((v) => (v.languageCodes || []).includes("pt-BR"))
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
  return r.arrayBuffer();
}

export async function listarEleven() {
  const chave = await lerChave("elevenlabs");
  if (!chave) throw erro("sem_chave", "falta a chave da ElevenLabs");
  const r = await fetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": chave } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw erro("eleven_" + r.status, (j.detail && j.detail.message) || "ElevenLabs respondeu " + r.status);
  return (j.voices || []).map((v) => ({ id: "eleven:" + v.voice_id, nome: v.name + " (ElevenLabs)", sub: [v.labels && v.labels.gender, v.labels && v.labels.accent, v.category === "cloned" ? "voz clonada" : ""].filter(Boolean).join(" · ") || "voz da sua conta" }));
}
