// Conexões com o mundo de fora (Meta, WhatsApp, centrais dos clientes, arquivos).
// Etapa 1 (carcaça): ainda não ligadas — respondem com um aviso claro, sem inventar nada.
// Etapa 2: cada uma passa a chamar a API oficial (Meta, Google, HighLevel) ou o robô no Supabase.
const NOMES = { Meta: "Meta (anúncios, Instagram e Facebook)", WhatsApp: "WhatsApp", "Claude Code Remote": "centrais dos clientes" };

function erro(code, message) { const e = new Error(message); e.code = code; return e; }

export const mcp = {
  async callTool(servidor, ferramenta) {
    const nome = NOMES[servidor] || servidor || "essa conexão";
    throw erro("etapa_2", `a ligação com ${nome} entra na etapa 2 do app (${ferramenta || "pedido"} ainda não disponível aqui)`);
  },
  invalidate() {},
};

export const arquivos = {
  async upload() { throw erro("etapa_2", "envio de arquivos entra na etapa 2 do app"); },
};
