// Cofre de chaves: guarda a chave do Claude (e outras) neste aparelho, criptografada.
// Com login, também no cofre da nuvem (Supabase, tabela "chaves", só o dono vê): cola uma vez, vale em todos.
// Celular: armazenamento seguro do Android (Keystore). Computador: cofre do Windows (safeStorage).
// Navegador (só para teste): localStorage.
import { SecureStoragePlugin } from "capacitor-secure-storage-plugin";
import { ehAndroid, ehPC } from "./plataforma.js";
import { enviarChave, aoReceberChave } from "./sincronia.js";

const PREFIXO = "jarvis.";
const memoria = {};

export async function lerChave(nome) {
  if (nome in memoria) return memoria[nome];
  let v = null;
  try {
    if (ehAndroid()) v = (await SecureStoragePlugin.get({ key: PREFIXO + nome })).value;
    else if (ehPC()) v = await window.jarvisPC.cofreLer(nome);
    else v = localStorage.getItem(PREFIXO + nome);
  } catch (e) { v = null; }
  memoria[nome] = v || null;
  return memoria[nome];
}

/** Guarda no aparelho e, com login, também no cofre da nuvem (vai para os outros aparelhos). */
export async function salvarChave(nome, valor) {
  await salvarLocal(nome, valor);
  try { await enviarChave(nome, String(valor || "").trim()); } catch (e) {}
}
// chave que chegou da nuvem: guarda só aqui (sem reenviar)
aoReceberChave(async (nome, valor) => { if ((await lerChave(nome)) !== valor) await salvarLocal(nome, valor); }, lerChave);

async function salvarLocal(nome, valor) {
  valor = String(valor || "").trim();
  memoria[nome] = valor || null;
  if (ehAndroid()) {
    if (valor) await SecureStoragePlugin.set({ key: PREFIXO + nome, value: valor });
    else await SecureStoragePlugin.remove({ key: PREFIXO + nome }).catch(() => {});
  } else if (ehPC()) await window.jarvisPC.cofreSalvar(nome, valor);
  else if (valor) localStorage.setItem(PREFIXO + nome, valor);
  else localStorage.removeItem(PREFIXO + nome);
}
