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
function lerSegredo(nome) {
  const c = lerCofre(); if (!c[nome]) return null;
  try { return safeStorage.decryptString(Buffer.from(c[nome], "base64")); } catch (e) { return null; }
}
ipcMain.handle("cofre:ler", (_e, nome) => lerSegredo(nome));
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
/* Transcrição ONLINE (nada roda no computador): Groq, cota grátis. Usada quando a chave "groq" está no cofre. */
function wav16k(amostras) {
  const b = Buffer.alloc(44 + amostras.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + amostras.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(amostras.length * 2, 40);
  for (let i = 0; i < amostras.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(amostras[i] * 32767))), 44 + i * 2);
  return b;
}
async function transcreverOnline(chave, amostras) {
  const fd = new FormData();
  fd.append("file", new Blob([wav16k(amostras)], { type: "audio/wav" }), "fala.wav");
  fd.append("model", "whisper-large-v3-turbo"); fd.append("language", "pt"); fd.append("response_format", "json");
  const r = await net.fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + chave }, body: fd });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error && j.error.message) || "transcrição online " + r.status);
  return String(j.text || "").trim();
}
ipcMain.handle("ouvido:estado", () => ({ online: !!lerSegredo("groq"), pronto: !!lerSegredo("groq") || !!asr, carregando: !lerSegredo("groq") && !!carregandoAsr && !asr }));
ipcMain.handle("ouvido:transcrever", async (_e, audio) => {
  const amostras = audio instanceof Float32Array ? audio : new Float32Array(audio);
  if (!amostras.length) return { texto: "" };
  const chave = lerSegredo("groq");
  if (chave) return { texto: await transcreverOnline(chave, amostras), onde: "online" };
  const m = await prepararOuvido();
  const r = await m(amostras, { language: "portuguese", task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
  return { texto: String((r && r.text) || "").trim() };
});

ipcMain.handle("atualizacao:manifesto", async (_e, url) => {
  if (!/^https:\/\/github\.com\/maistempodigital-svg\/jarvis-app\//.test(String(url))) throw new Error("endereço de atualização não permitido");
  const r = await net.fetch(url, { cache: "no-store" }); if (!r.ok) throw new Error("manifesto " + r.status);
  return r.json();
});

/* ---------- voz neural da Microsoft (grátis, sem chave; não oficial) ---------- */
const crypto = require("crypto");
const MS_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4", MS_CHROME = "143.0.3650.75";
function msGec() { let s = Math.floor(Date.now() / 1000) + 11644473600; s -= s % 300; return crypto.createHash("sha256").update(String(s) + "0000000" + MS_TOKEN, "ascii").digest("hex").toUpperCase(); }
const msAgora = () => new Date().toUTCString().replace("GMT", "GMT+0000 (Coordinated Universal Time)");
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
ipcMain.handle("voz:microsoft", (_e, { texto, voz, taxa, tom }) => new Promise((ok, falha) => {
  const WebSocket = require("ws");
  const maior = MS_CHROME.split(".")[0];
  const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=${MS_TOKEN}&Sec-MS-GEC=${msGec()}&Sec-MS-GEC-Version=1-${MS_CHROME}&ConnectionId=${crypto.randomUUID().replace(/-/g, "")}`;
  const ws = new WebSocket(url, { headers: {
    "User-Agent": `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${maior}.0.0.0 Safari/537.36 Edg/${maior}.0.0.0`,
    Origin: "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold", Pragma: "no-cache", "Cache-Control": "no-cache", "Accept-Language": "en-US,en;q=0.9",
    Cookie: `muid=${crypto.randomBytes(16).toString("hex").toUpperCase()};` } });
  const partes = []; let fim = false;
  const tempo = setTimeout(() => { if (!fim) { fim = true; try { ws.terminate(); } catch (e) {} falha(new Error("a Microsoft demorou demais")); } }, 30000);
  ws.on("open", () => {
    const ts = msAgora();
    ws.send(`X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n{"context":{"synthesis":{"audio":{"metadataoptions":{"sentenceBoundaryEnabled":"false","wordBoundaryEnabled":"false"},"outputFormat":"audio-24khz-48kbitrate-mono-mp3"}}}}\r\n`);
    const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='pt-BR'><voice name='${esc(voz || "pt-BR-AntonioNeural")}'><prosody pitch='${tom || "+0Hz"}' rate='${taxa || "+0%"}' volume='+0%'>${esc(texto)}</prosody></voice></speak>`;
    ws.send(`X-RequestId:${crypto.randomUUID().replace(/-/g, "")}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n${ssml}`);
  });
  ws.on("message", (m, binario) => {
    if (!binario) { if (String(m).includes("Path:turn.end")) { fim = true; clearTimeout(tempo); ws.close(); partes.length ? ok(Buffer.concat(partes).toString("base64")) : falha(new Error("a Microsoft não devolveu áudio")); } return; }
    const b = Buffer.from(m); if (b.length < 2) return; const n = b.readUInt16BE(0);
    if (String(b.subarray(2, 2 + n)).includes("Path:audio")) partes.push(b.subarray(2 + n));
  });
  ws.on("error", (e) => { if (!fim) { fim = true; clearTimeout(tempo); falha(new Error("voz da Microsoft indisponível: " + e.message)); } });
  ws.on("close", (c) => { if (!fim) { fim = true; clearTimeout(tempo); falha(new Error("a Microsoft fechou a conexão (" + c + ")")); } });
}));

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
    const raiz = path.resolve(base); if (alvo !== raiz && !alvo.startsWith(raiz + path.sep)) return new Response("proibido", { status: 403 });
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
  // ouvido no próprio PC só se NÃO houver transcrição online configurada
  setTimeout(() => { if (!lerSegredo("groq")) prepararOuvido().catch((e) => console.error("ouvido:", e)); }, 4000);
});
app.on("second-instance", abrirJanela);
app.on("before-quit", () => { saindo = true; });
app.on("window-all-closed", (e) => e.preventDefault());
