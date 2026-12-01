// ÍRIS · vídeos e fotos que o cliente manda: o Adriano sobe aqui e vão para midias/<cliente>/entrada (Supabase Storage).
// A Íris (Claude, pelo conector Jarvis AGK) lê essa pasta para editar os vídeos com motion.
import { sb, logado } from "./sincronia.js";
const painel = (n) => { try { return (0, eval)(n); } catch (e) { return undefined; } };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LISTA = {};
const TIPOS = /^(video|image)\//;
const MAX = 500 * 1024 * 1024;
async function carregar(id) {
  const { data } = await sb.storage.from("midias").list(id + "/entrada", { limit: 50, sortBy: { column: "created_at", order: "desc" } });
  LISTA[id] = (data || []).filter((f) => f.name && !f.name.startsWith("."));
  try { painel("render")(); } catch (e) {}
}
export function cartaoArquivos(cl) {
  if (!logado()) return "";
  if (!LISTA[cl.id]) { LISTA[cl.id] = []; carregar(cl.id); }
  const itens = LISTA[cl.id].slice(0, 8).map((f) => `<div class="pq">🎞 ${esc(f.name.replace(/^\d+-/, ""))}</div>`).join("");
  return `<div class="rot">Vídeos e fotos do cliente (para a Íris)</div><div class="sec card" style="margin-top:0">
    <div class="pq">Suba aqui os vídeos/fotos que o cliente mandou. A Íris usa nas edições com motion.</div>
    <label class="btn" style="display:block;text-align:center;margin-top:8px">Enviar vídeos do cliente<input type="file" accept="video/*,image/*" multiple hidden data-arq-cli="${esc(cl.id)}"></label>
    <div style="margin-top:8px">${itens || '<div class="pq">Nenhum arquivo ainda.</div>'}</div></div>`;
}
window.JARVIS_ARQS = cartaoArquivos;
document.addEventListener("change", async (e) => {
  const inp = e.target.closest("[data-arq-cli]"); if (!inp) return;
  const id = inp.dataset.arqCli, toast = (t) => { try { painel("toast")(t, true); } catch (x) {} };
  const fs = [...(inp.files || [])]; let ok = 0;
  for (const f of fs) {
    if (!TIPOS.test(f.type) || f.size > MAX) { toast(f.name + ": só vídeo ou foto até 500 MB."); continue; }
    toast("Enviando " + f.name + "…");
    const nome = Date.now() + "-" + f.name.normalize("NFD").replace(/[^\w.\-]+/g, "_").slice(-80);
    const { error } = await sb.storage.from("midias").upload(id + "/entrada/" + nome, f, { contentType: f.type, upsert: false });
    if (error) toast("Não consegui enviar " + f.name); else ok++;
  }
  inp.value = ""; if (ok) toast(ok + " arquivo(s) enviado(s) para a Íris."); carregar(id);
});
