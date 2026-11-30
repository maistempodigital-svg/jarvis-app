// Ponte segura entre a tela do Jarvis e o Windows: só estas funções ficam disponíveis.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jarvisPC", {
  ehPC: true,
  cofreLer: (nome) => ipcRenderer.invoke("cofre:ler", String(nome)),
  cofreSalvar: (nome, valor) => ipcRenderer.invoke("cofre:salvar", String(nome), String(valor || "")),
  ouvidoEstado: () => ipcRenderer.invoke("ouvido:estado"),
  ouvidoTranscrever: (amostras) => ipcRenderer.invoke("ouvido:transcrever", amostras),
  ouvidoAoPreparar: (f) => { const h = (_e, d) => f(d); ipcRenderer.on("ouvido:preparando", h); return () => ipcRenderer.removeListener("ouvido:preparando", h); },
  vozMicrosoft: (dados) => ipcRenderer.invoke("voz:microsoft", dados),
  lerManifesto: (url) => ipcRenderer.invoke("atualizacao:manifesto", String(url)),
  atualizarTelas: (url, versao) => ipcRenderer.invoke("telas:atualizar", String(url), String(versao)),
});
