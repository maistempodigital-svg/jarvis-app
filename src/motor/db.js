// Dados do Jarvis no mesmo formato que o painel já usa (doc/collection/onSnapshot/set/update).
// Etapa 1: ficam guardados no próprio aparelho.
// Etapa 2: trocar o "guardador" pelo Supabase (mesmos nomes de função) e tudo passa a sincronizar
// entre celular, computador e o link, na hora.
import { enviar } from "./sincronia.js";
const PREFIXO = "jarvisDB:";
const ouvintesDoc = new Map(), ouvintesCol = new Map();

const guardador = {
  ler(caminho) { try { const v = localStorage.getItem(PREFIXO + caminho); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
  gravarLocal(caminho, dados) { try { if (dados == null) localStorage.removeItem(PREFIXO + caminho); else localStorage.setItem(PREFIXO + caminho, JSON.stringify(dados)); } catch (e) { console.warn("db cheio?", e); } },
  gravar(caminho, dados) { this.gravarLocal(caminho, dados); enviar(caminho, dados); }, // aparelho + nuvem
  listar(colecao) {
    const pre = PREFIXO + colecao + "/", saida = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre) && !k.slice(pre.length).includes("/")) saida.push(k.slice(pre.length)); }
    return saida;
  },
};

const instantaneoDoc = (id, dados) => ({ id, exists: dados != null, data: () => (dados == null ? undefined : JSON.parse(JSON.stringify(dados))) });
const colecaoDe = (caminho) => caminho.split("/").slice(0, -1).join("/");
const idDe = (caminho) => caminho.split("/").pop();

function avisar(caminho) {
  const dados = guardador.ler(caminho);
  (ouvintesDoc.get(caminho) || []).forEach((f) => setTimeout(() => f(instantaneoDoc(idDe(caminho), dados)), 0));
  const col = colecaoDe(caminho);
  if (ouvintesCol.has(col)) { const q = consultar(col); ouvintesCol.get(col).forEach((f) => setTimeout(() => f(q), 0)); }
}
function consultar(col) { const docs = guardador.listar(col).map((id) => instantaneoDoc(id, guardador.ler(col + "/" + id))); return { docs, size: docs.length, empty: !docs.length, forEach: (f) => docs.forEach(f) }; }

function porPontos(obj, campos) {
  const out = JSON.parse(JSON.stringify(obj || {}));
  for (const [k, v] of Object.entries(campos)) {
    const partes = k.split("."); let alvo = out;
    for (let i = 0; i < partes.length - 1; i++) { if (typeof alvo[partes[i]] !== "object" || alvo[partes[i]] == null) alvo[partes[i]] = {}; alvo = alvo[partes[i]]; }
    if (v === undefined) delete alvo[partes.at(-1)]; else alvo[partes.at(-1)] = v;
  }
  return out;
}

function doc(caminho) {
  return {
    id: idDe(caminho), path: caminho,
    async get() { return instantaneoDoc(idDe(caminho), guardador.ler(caminho)); },
    async set(dados, opcoes) { guardador.gravar(caminho, opcoes && opcoes.merge ? { ...(guardador.ler(caminho) || {}), ...dados } : dados); avisar(caminho); },
    async update(campos) { const atual = guardador.ler(caminho); if (atual == null) { const e = new Error("documento não existe"); e.code = "not-found"; throw e; } guardador.gravar(caminho, porPontos(atual, campos)); avisar(caminho); },
    async delete() { guardador.gravar(caminho, null); avisar(caminho); },
    onSnapshot(f) {
      if (!ouvintesDoc.has(caminho)) ouvintesDoc.set(caminho, new Set());
      ouvintesDoc.get(caminho).add(f); setTimeout(() => f(instantaneoDoc(idDe(caminho), guardador.ler(caminho))), 0);
      return () => ouvintesDoc.get(caminho).delete(f);
    },
  };
}
function collection(caminho) {
  return {
    path: caminho,
    doc: (id) => doc(caminho + "/" + (id || Date.now().toString(36) + Math.random().toString(36).slice(2, 7))),
    async add(dados) { const d = this.doc(); await d.set(dados); return d; },
    async get() { return consultar(caminho); },
    onSnapshot(f) {
      if (!ouvintesCol.has(caminho)) ouvintesCol.set(caminho, new Set());
      ouvintesCol.get(caminho).add(f); setTimeout(() => f(consultar(caminho)), 0);
      return () => ouvintesCol.get(caminho).delete(f);
    },
  };
}

/** Chamado pela sincronia quando algo muda na nuvem (outro aparelho, robô): grava aqui e avisa a tela. */
export function aplicarDaNuvem(caminho, dados) {
  const atual = guardador.ler(caminho);
  if (JSON.stringify(atual) === JSON.stringify(dados)) return;
  guardador.gravarLocal(caminho, dados); avisar(caminho);
}

export const db = { doc, collection, onde: "aparelho + nuvem" };
