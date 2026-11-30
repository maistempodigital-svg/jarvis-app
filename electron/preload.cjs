// Ponte segura entre a tela do Jarvis e o Windows: só estas funções ficam disponíveis.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("jarvisPC", {
  ehPC: true,
  cofreLer: (nome) => ipcRenderer.invoke("cofre:ler", String(nome)),
  cofreSalvar: (nome, valor) => ipcRenderer.invoke("cofre:salvar", String(nome), String(valor || "")),
  atualizarTelas: (url, versao) => ipcRenderer.invoke("telas:atualizar", String(url), String(versao)),
});
