// O TIME DO JARVIS: os 15 agentes, um embaixo do outro, com a situação real de cada um.
// "pronto" só aparece quando o agente realmente funciona neste app; o resto mostra o que falta.
export const AGENTES = [
  { id: "jarvis", nome: "Jarvis", papel: "Gerente: fala com você, distribui o trabalho e cuida das tarefas e lembretes", precisa: ["claude"] },
  { id: "vega", nome: "Vega", papel: "Estratégia e pesquisa de mercado: concorrentes, público e preços", precisa: ["claude"], construcao: true },
  { id: "atlas", nome: "Atlas", papel: "Google Meu Negócio: saúde do perfil, avaliações e posts", precisa: [], pronto: "Lendo o Google dos seus clientes (mesma conta do Jarvis do artefato)" },
  { id: "iris", nome: "Íris", papel: "Criação: roteiro no app (você aprova) e vídeo no seu computador (você aprova de novo)", precisa: ["claude"], pronto: "Roteiro no app · vídeo pela tarefa \"Íris · Vídeos\" no seu PC" },
  { id: "luna", nome: "Luna", papel: "Posta no Instagram e Facebook (com a sua aprovação)", precisa: ["meta"], construcao: true },
  { id: "orion", nome: "Orion", papel: "Anúncios no Meta e no Google (novos sempre R$ 10/dia, pausados)", precisa: ["claude", "meta"], construcao: true },
  { id: "eco", nome: "Eco", papel: "WhatsApp e CRM (HighLevel e outros): lê, transcreve áudios e rastreia o lead", precisa: ["whatsapp"], construcao: true },
  { id: "cometa", nome: "Cometa", papel: "Prospecção: busca empresas e envia só quando você mandar (seg a qui até 17h, 1 por hora, máx. 10/dia)", precisa: ["claude", "google_maps"], construcao: true },
  { id: "argos", nome: "Argos", papel: "Auditor: confere regras, sigilo e valores antes de qualquer coisa sair", precisa: ["claude"], construcao: true },
  { id: "zenite", nome: "Zênite", papel: "Sites e landing pages", desligado: "Desligado até a etapa 3" },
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
    const extra = a.id === "iris" ? `<div class="jm-fila" style="margin-top:8px"><button class="btn" data-jm-manual="iris" style="flex:1">📘 Manual da Íris</button></div>` : a.id !== "atlas" ? "" : `<div class="jm-fila" style="margin-top:8px"><button class="btn pri" data-jm-gmn-clientes style="flex:1">Ver o Google dos clientes</button></div>`
      + (tem.google_maps ? `<div class="jm-fila" style="margin-top:6px"><input id="jmGmnBusca" placeholder="Outra empresa: nome e cidade"><button class="btn" data-jm-gmn>Ver saúde</button></div>` : `<div class="pq" style="margin-top:6px">Analisar empresas que não são clientes (concorrentes, prospecção) precisa da chave do Google Maps.</div>`);
    return `<div class="card" style="padding:12px 14px"><div style="display:flex;align-items:center;gap:12px"><span style="min-width:22px;font-weight:700;opacity:.55">${i + 1}</span><span style="width:10px;height:10px;border-radius:50%;background:${s.cor};flex:none"></span><div style="flex:1"><b style="font-size:14px">${esc(a.nome)}</b><div class="pq">${esc(a.papel)}</div><div class="pq" style="opacity:.8">${esc(s.sub)}</div></div><span class="pq">${esc(s.rotulo)}</span></div>${extra}</div>`;
  }).join("");
  return `<div class="rot">Time do Jarvis · ${prontos} de ${AGENTES.length} prontos</div><div class="sec lista" style="margin-top:0">${linhas}</div>`;
}
