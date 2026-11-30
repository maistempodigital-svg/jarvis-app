// Programa do Jarvis no Windows (Electron).
// - Abre a mesma tela do celular (pasta www/) num endereço seguro "app://jarvis/".
// - Fica perto do relógio (bandeja) ao fechar a janela; abre com Ctrl+Shift+J.
// - Guarda as chaves no cofre do Windows (safeStorage).
// - Atualiza as telas sozinho (baixa o pacote novo para a pasta do usuário).
const { app, BrowserWindow, protocol, net, ipcMain, safeStorage, Tray, Menu, globalShortcut, nativeImage, session, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const pastaUsuario = () => app.getPath("userData");
const pastaTelasNovas = () => path.join(pastaUsuario(), "telas");
const versaoDe = (pasta) => { try { return JSON.parse(fs.readFileSync(path.join(pasta, "versao.json"), "utf8")).versao || "0"; } catch (e) { return "0"; } };
const maior = (a, b) => { const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
function pastaTelas() {
  // usa as telas baixadas pela atualização só se forem mais novas que as que vieram no programa
  const nova = pastaTelasNovas(), embutida = path.join(__dirname, "..", "www");
  if (fs.existsSync(path.join(nova, "index.html")) && maior(versaoDe(nova), versaoDe(embutida))) return nova;
  return embutida;
}

/* ---------- cofre ---------- */
const arqCofre = () => path.join(pastaUsuario(), "cofre.json");
function lerCofre() { try { return JSON.parse(fs.readFileSync(arqCofre(), "utf8")); } catch (e) { return {}; } }
ipcMain.handle("cofre:ler", (_e, nome) => {
  const c = lerCofre(); if (!c[nome]) return null;
  try { return safeStorage.decryptString(Buffer.from(c[nome], "base64")); } catch (e) { return null; }
});
ipcMain.handle("cofre:salvar", (_e, nome, valor) => {
  const c = lerCofre();
  if (valor) c[nome] = safeStorage.encryptString(String(valor)).toString("base64"); else delete c[nome];
  fs.writeFileSync(arqCofre(), JSON.stringify(c), { mode: 0o600 });
  return true;
});

/* ---------- atualização das telas ---------- */
ipcMain.handle("telas:atualizar", async (_e, urlZip, versao) => {
  if (!/^https:\/\/github\.com\/maistempodigital-svg\/jarvis-app\/releases\/download\//.test(String(urlZip))) throw new Error("link de atualização não permitido");
  const r = await net.fetch(urlZip); if (!r.ok) throw new Error("não consegui baixar a atualização (" + r.status + ")");
  const AdmZip = require("adm-zip");
  const zip = new AdmZip(Buffer.from(await r.arrayBuffer()));
  const tmp = path.join(pastaUsuario(), "telas-" + String(versao).replace(/[^0-9.]/g, ""));
  fs.rmSync(tmp, { recursive: true, force: true });
  for (const ent of zip.getEntries()) { // proteção: nada sai da pasta
    const destino = path.resolve(tmp, ent.entryName);
    if (!destino.startsWith(path.resolve(tmp) + path.sep)) throw new Error("pacote de atualização suspeito");
  }
  zip.extractAllTo(tmp, true);
  if (!fs.existsSync(path.join(tmp, "index.html"))) throw new Error("pacote sem index.html");
  fs.rmSync(pastaTelasNovas(), { recursive: true, force: true });
  fs.renameSync(tmp, pastaTelasNovas());
  return true;
});

/* ---------- ouvido do computador (Whisper offline, grátis) ----------
   Entende o que o Adriano fala direto no PC, sem internet depois de baixado e sem chave.
   Modelo "whisper-small" (~240 MB, baixa uma vez só na primeira abertura). */
let asr = null, carregandoAsr = null;
function avisarTela(canal, dados) { try { janela && janela.webContents.send(canal, dados); } catch (e) {} }
function prepararOuvido() {
  if (asr) return Promise.resolve(asr);
  if (carregandoAsr) return carregandoAsr;
  carregandoAsr = (async () => {
    const { pipeline, env } = await import("@huggingface/transformers");
    env.cacheDir = path.join(pastaUsuario(), "modelos");
    env.allowLocalModels = false;
    const arquivos = {};
    asr = await pipeline("automatic-speech-recognition", "onnx-community/whisper-small", {
      dtype: "q8", device: "cpu",
      progress_callback: (p) => {
        if (p && p.status === "progress" && p.file) { arquivos[p.file] = { l: p.loaded || 0, t: p.total || 0 };
          const t = Object.values(arquivos).reduce((a, x) => a + x.t, 0), l = Object.values(arquivos).reduce((a, x) => a + x.l, 0);
          avisarTela("ouvido:preparando", { progresso: t ? l / t : 0 }); }
      },
    });
    avisarTela("ouvido:preparando", { pronto: true });
    return asr;
  })().catch((e) => { carregandoAsr = null; throw e; });
  return carregandoAsr;
}
ipcMain.handle("ouvido:estado", () => ({ pronto: !!asr, carregando: !!carregandoAsr && !asr }));
ipcMain.handle("ouvido:transcrever", async (_e, audio) => {
  const amostras = audio instanceof Float32Array ? audio : new Float32Array(audio);
  if (!amostras.length) return { texto: "" };
  const m = await prepararOuvido();
  const r = await m(amostras, { language: "portuguese", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
  return { texto: String((r && r.text) || "").trim() };
});

ipcMain.handle("atualizacao:manifesto", async (_e, url) => {
  if (!/^https:\/\/github\.com\/maistempodigital-svg\/jarvis-app\//.test(String(url))) throw new Error("endereço de atualização não permitido");
  const r = await net.fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error("manifesto " + r.status);
  return r.json();
});

/* ---------- janela e bandeja ---------- */
let janela = null, bandeja = null, saindo = false;
function abrirJanela() {
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    width: 460, height: 900, minWidth: 360, minHeight: 600, title: "Jarvis AGK", backgroundColor: "#0B1520",
    icon: path.join(__dirname, "..", "recursos", "icone.png"),
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  janela.setMenuBarVisibility(false);
  janela.loadURL("app://jarvis/index.html");
  janela.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: "deny" }; });
  janela.on("close", (e) => { if (!saindo) { e.preventDefault(); janela.hide(); } });
  janela.on("closed", () => { janela = null; });
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const u = new URL(req.url);
    const base = pastaTelas();
    const alvo = path.resolve(base, "." + decodeURIComponent(u.pathname));
    if (!alvo.startsWith(path.resolve(base))) return new Response("proibido", { status: 403 });
    return net.fetch(pathToFileURL(alvo).toString());
  });
  // microfone liberado só para a tela do Jarvis
  session.defaultSession.setPermissionRequestHandler((wc, permissao, ok) => ok(["media", "microphone", "audioCapture"].includes(permissao) && wc.getURL().startsWith("app://jarvis/")));
  abrirJanela();
  try {
    bandeja = new Tray(nativeImage.createFromPath(path.join(__dirname, "..", "recursos", "icone.png")).resize({ width: 16, height: 16 }));
    bandeja.setToolTip("Jarvis AGK");
    bandeja.setContextMenu(Menu.buildFromTemplate([{ label: "Abrir o Jarvis", click: abrirJanela }, { type: "separator" }, { label: "Sair", click: () => { saindo = true; app.quit(); } }]));
    bandeja.on("click", abrirJanela);
  } catch (e) {}
  globalShortcut.register("CommandOrControl+Shift+J", abrirJanela);
  setTimeout(() => prepararOuvido().catch((e) => console.error("ouvido:", e)), 4000); // deixa o ouvido pronto
});
app.on("second-instance", abrirJanela);
app.on("before-quit", () => { saindo = true; });
app.on("window-all-closed", (e) => e.preventDefault());
