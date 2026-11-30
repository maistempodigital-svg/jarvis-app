// Cofre de chaves: guarda a chave do Claude (e outras) só neste aparelho, criptografada.
// Celular: armazenamento seguro do Android (Keystore). Computador: cofre do Windows (safeStorage).
// Navegador (só para teste): localStorage.
import { SecureStoragePlugin } from "capacitor-secure-storage-plugin";
import { ehAndroid, ehPC } from "./plataforma.js";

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

export async function salvarChave(nome, valor) {
  valor = String(valor || "").trim();
  memoria[nome] = valor || null;
  if (ehAndroid()) {
    if (valor) await SecureStoragePlugin.set({ key: PREFIXO + nome, value: valor });
    else await SecureStoragePlugin.remove({ key: PREFIXO + nome }).catch(() => {});
  } else if (ehPC()) await window.jarvisPC.cofreSalvar(nome, valor);
  else if (valor) localStorage.setItem(PREFIXO + nome, valor);
  else localStorage.removeItem(PREFIXO + nome);
}
