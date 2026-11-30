// O TIME DO JARVIS: os 15 agentes, um embaixo do outro, com a situação real de cada um.
// "pronto" só aparece quando o agente realmente funciona neste app; o resto mostra o que falta.
export const AGENTES = [
  { id: "jarvis", nome: "Jarvis", papel: "Gerente: fala com você e passa as tarefas para o time", precisa: ["claude"] },
  { id: "estrategista", nome: "Estrategista", papel: "Monta a estratégia de cada cliente antes de tudo", precisa: ["claude"], construcao: true },
  { id: "pesquisa", nome: "Pesquisa de Mercado", papel: "Concorrentes, público e preços da região", precisa: ["claude"], construcao: true },
  { id: "gmn", nome: "Google Meu Negócio", papel: "Saúde do perfil no Google, avaliações e posts", precisa: [], pronto: "Lendo o Google dos seus clientes (mesma conta do Jarvis do artefato)" },
  { id: "roteirista", nome: "Roteirista", papel: "Roteiros de vídeo, posts e anúncios", precisa: ["claude"], construcao: true },
  { id: "design", nome: "Design", papel: "Artes, capas e criativos", precisa: ["claude"], construcao: true },
  { id: "video", nome: "Gerador de Vídeo", papel: "Monta e renderiza vídeos na nuvem com narração", precisa: ["claude"], construcao: true },
  { id: "postador", nome: "Postador", papel: "Agenda e publica no Instagram e Facebook (com sua aprovação)", precisa: ["meta"], construcao: true },
  { id: "meta", nome: "Meta Ads", papel: "Campanhas do Facebook e Instagram (Orion, Luna, Eco, Íris)", precisa: ["claude", "meta"], construcao: true },
  { id: "gads", nome: "Google Ads", papel: "Campanhas de pesquisa no Google", precisa: ["claude", "google_ads"], construcao: true },
  { id: "whatsapp", nome: "WhatsApp", papel: "Lê textos, transcreve áudios e rastreia o lead", precisa: ["whatsapp"], construcao: true },
  { id: "crm", nome: "CRM (HighLevel)", papel: "Contatos, funil e automações", precisa: ["highlevel"], construcao: true },
  { id: "auditor", nome: "Auditor", papel: "Confere tudo antes de sair (regras, sigilo, valores)", precisa: ["claude"], construcao: true },
  { id: "site", nome: "Site", papel: "Sites e landing pages", desligado: "Desligado até a etapa 3" },
  { id: "tarefas", nome: "Tarefas", papel: "Lembretes, prazos e o que falta fazer", precisa: ["claude"], construcao: true },
];

const NOMES = { claude: "chave do Claude", google_maps: "chave do Google Maps", meta: "token da Meta", google_ads: "acesso ao Google Ads", whatsapp: "conexão do WhatsApp", highlevel: "chave do HighLevel" };

/** tem: { claude: bool, google_maps: bool, ... } */
export function situacaoAgente(a, tem) {
  if (a.desligado) return { cor: "var(--borda)", rotulo: "Desligado", sub: a.desligado };
  if (a.construcao) return { cor: "var(--borda)", rotulo: "Em construção", sub: "Precisa de: " + a.precisa.map((p) => NOMES[p]).join(", ") };
  const falta = (a.precisa || []).filter((p) => !tem[p]);
  if (falta.length) return { cor: "#e0a100", rotulo: "Falta conexão", sub: "Falta: " + falta.map((p) => NOMES[p]).join(", ") };
  return { cor: "var(--ok)", rotulo: "Pronto", sub: a.pronto || "Funcionando" };
}

export function blocoTimeHTML(tem, esc) {
  const prontos = AGENTES.filter((a) => situacaoAgente(a, tem).rotulo === "Pronto").length;
  const linhas = AGENTES.map((a, i) => {
    const s = situacaoAgente(a, tem);
    const extra = a.id !== "gmn" ? "" : `<div class="jm-fila" style="margin-top:8px"><button class="btn pri" data-jm-gmn-clientes style="flex:1">Ver o Google dos clientes</button></div>`
      + (tem.google_maps ? `<div class="jm-fila" style="margin-top:6px"><input id="jmGmnBusca" placeholder="Outra empresa: nome e cidade"><button class="btn" data-jm-gmn>Ver saúde</button></div>` : `<div class="pq" style="margin-top:6px">Analisar empresas que não são clientes (concorrentes, prospecção) precisa da chave do Google Maps.</div>`);
    return `<div class="card" style="padding:12px 14px"><div style="display:flex;align-items:center;gap:12px"><span style="min-width:22px;font-weight:700;opacity:.55">${i + 1}</span><span style="width:10px;height:10px;border-radius:50%;background:${s.cor};flex:none"></span><div style="flex:1"><b style="font-size:14px">${esc(a.nome)}</b><div class="pq">${esc(a.papel)}</div><div class="pq" style="opacity:.8">${esc(s.sub)}</div></div><span class="pq">${esc(s.rotulo)}</span></div>${extra}</div>`;
  }).join("");
  return `<div class="rot">Time do Jarvis · ${prontos} de ${AGENTES.length} prontos</div><div class="sec lista" style="margin-top:0">${linhas}</div>`;
}
