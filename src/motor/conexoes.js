// Conexões com o mundo de fora (Meta, WhatsApp, centrais dos clientes, arquivos).
// Etapa 1 (carcaça): ainda não ligadas — respondem com um aviso claro, sem inventar nada.
// Etapa 2: cada uma passa a chamar a API oficial (Meta, Google, HighLevel) ou o robô no Supabase.
const NOMES = { Meta: "Meta (anúncios, Instagram e Facebook)", WhatsApp: "WhatsApp", "Claude Code Remote": "centrais dos clientes" };

function erro(code, message) { const e = new Error(message); e.code = code; return e; }

import { sb, logado } from "./sincronia.js";

export const mcp = {
  async callTool(servidor, ferramenta, args) {
    // Meta (anúncios, Instagram, Facebook): pela função "meta" no Supabase, com o login do Jarvis
    const FUNCAO = { Meta: "meta", WhatsApp: "whatsapp" }[servidor];
    if (FUNCAO) {
      const nomeS = servidor === "Meta" ? "a Meta" : "o WhatsApp";
      if (!logado()) throw erro("capability_disabled", "entre na sua conta do Jarvis para usar " + nomeS);
      let r;
      try { r = await sb.functions.invoke(FUNCAO, { body: { tool: ferramenta, args: args || {} } }); } catch (e) { throw erro("server_unavailable", "sem internet para falar com " + nomeS); }
      if (r.error) { let m = r.error.message || "erro"; try { const c = await r.error.context.json(); m = c.message || c.erro || m; } catch (x) {} throw erro("server_unavailable", m); }
      const d = r.data || {};
      if (d.code) throw erro(d.code, d.message || (nomeS + " recusou"));
      return { payload: d.payload };
    }
    const nome = NOMES[servidor] || servidor || "essa conexão";
    throw erro("etapa_2", `a ligação com ${nome} entra na etapa 2 do app (${ferramenta || "pedido"} ainda não disponível aqui)`);
  },
  invalidate() {},
};

export const arquivos = {
  async upload() { throw erro("etapa_2", "envio de arquivos entra na etapa 2 do app"); },
};
