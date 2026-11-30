// Configurações do motor (não secretas). Ficam no aparelho; na etapa 2 também vêm do Supabase.
const CHAVE = "jarvisMotorConfig";

export const PADRAO = {
  modeloRapido: "claude-haiku-5-5",   // perguntas e ordens simples
  modeloCompleto: "claude-sonnet-5-5", // criar, analisar, planejar
  efeitoJarvis: true,                  // leve efeito metálico + voz mais grave e pausada
  velocidade: 0.94,                    // 1 = normal; menor = mais pausado
  urlAtualizacao: "https://github.com/maistempodigital-svg/jarvis-app/releases/latest/download/manifesto.json", // de onde vêm as telas novas
  vozesExtras: [],                     // vozes baixadas por link (ex.: a voz treinada do Adriano)
};

let atual = null;
export function config() {
  if (!atual) {
    try { atual = { ...PADRAO, ...JSON.parse(localStorage.getItem(CHAVE) || "{}") }; } catch (e) { atual = { ...PADRAO }; }
  }
  return atual;
}
export function mudarConfig(campos) {
  atual = { ...config(), ...campos };
  try { localStorage.setItem(CHAVE, JSON.stringify(atual)); } catch (e) {}
  return atual;
}
