/**
 * Jarvis AGK — script do Google Ads (versão 1).
 * Cole este script em cada conta do cliente e deixe rodar DE HORA EM HORA.
 * O que ele faz:
 *  1) manda os números dos últimos 90 dias (gasto, cliques, impressões, conversões e conversões por tipo) para o app Jarvis;
 *  2) busca as campanhas que o Adriano APROVOU no app para esta conta e cria SEMPRE PAUSADAS
 *     (só Rede de Pesquisa, raio no endereço do Google Meu Negócio, palavras-chave, negativas e 2 anúncios);
 *  3) avisa o app se deu certo ou errado.
 * Ele nunca ativa campanha, nunca mexe em orçamento de campanha existente e nunca apaga nada.
 * ÚNICA COISA QUE MUDA DE UMA CONTA PARA OUTRA: a SENHA abaixo (cada conta tem a sua).
 */
var SENHA = 'COLE_A_SENHA_DESTA_CONTA';
var ENDERECO = 'https://epvzelriqkrywayoxuin.supabase.co/functions/v1/ads';
var DIAS = 90;

function main() {
  var conta = AdsApp.currentAccount();
  var id = conta.getCustomerId().replace(/-/g, '');
  var nome = conta.getName();

  // 1) números
  try {
    var r = chamar({ acao: 'numeros', conta: id, nome: nome, linhas: coletar(conta, id, nome), campanhas: campanhas() });
    Logger.log('Números enviados: ' + JSON.stringify(r));
  } catch (e) { Logger.log('Erro ao enviar números: ' + e); }

  // 2) campanhas aprovadas no app
  var p = chamar({ acao: 'pedidos', conta: id });
  var lista = (p && p.pedidos) || [];
  Logger.log(lista.length + ' campanha(s) aprovada(s) para criar.');
  for (var i = 0; i < lista.length; i++) {
    var ped = lista[i];
    try {
      var nomeCriada = criarCampanha(id, ped);
      chamar({ acao: 'resultado', conta: id, id: ped.id, ok: true, campanha: nomeCriada });
      Logger.log('Criada PAUSADA: ' + nomeCriada);
    } catch (e) {
      chamar({ acao: 'resultado', conta: id, id: ped.id, ok: false, erro: String(e && e.message || e) });
      Logger.log('Erro na campanha ' + ped.nome + ': ' + e);
    }
  }
}

function chamar(corpo) {
  corpo.token = SENHA;
  var r = UrlFetchApp.fetch(ENDERECO, { method: 'post', contentType: 'application/json', payload: JSON.stringify(corpo), muteHttpExceptions: true });
  var txt = r.getContentText();
  if (r.getResponseCode() >= 300) throw new Error('Jarvis respondeu ' + r.getResponseCode() + ': ' + txt.slice(0, 200));
  return JSON.parse(txt);
}

/** Números da conta: totais por dia e conversões por tipo (igual ao script da Minha Secretária). */
function coletar(conta, id, nome) {
  var linhas = [];
  var tz = conta.getTimeZone();
  var fim = new Date();
  var ini = new Date(fim.getTime() - (DIAS - 1) * 86400000);
  var fmt = function (d) { return Utilities.formatDate(d, tz, 'yyyy-MM-dd'); };
  var periodo = "segments.date BETWEEN '" + fmt(ini) + "' AND '" + fmt(fim) + "'";
  linhas.push([fmt(fim), id, nome, 'CONTA', '0', '0', '0', '0']);
  var r = AdsApp.search('SELECT segments.date, metrics.cost_micros, metrics.clicks, metrics.impressions, metrics.conversions FROM customer WHERE ' + periodo);
  while (r.hasNext()) {
    var x = r.next();
    linhas.push([x.segments.date, id, nome, 'TOTAL', String(Number(x.metrics.costMicros || 0) / 1e6), String(Number(x.metrics.clicks || 0)), String(Number(x.metrics.impressions || 0)), String(Number(x.metrics.conversions || 0))]);
  }
  var r2 = AdsApp.search('SELECT segments.date, segments.conversion_action_name, metrics.all_conversions FROM customer WHERE ' + periodo + ' AND metrics.all_conversions > 0');
  while (r2.hasNext()) {
    var y = r2.next();
    linhas.push([y.segments.date, id, nome, String(y.segments.conversionActionName), '0', '0', '0', String(Number(y.metrics.allConversions || 0))]);
  }
  return linhas;
}

/** Campanhas da conta nos últimos 30 dias (nome, status, gasto, cliques, conversões). */
function campanhas() {
  var out = [];
  var r = AdsApp.search('SELECT campaign.id, campaign.name, campaign.status, metrics.cost_micros, metrics.clicks, metrics.conversions FROM campaign WHERE segments.date DURING LAST_30_DAYS AND campaign.status != REMOVED');
  while (r.hasNext()) {
    var c = r.next();
    out.push({ id: c.campaign.id, nome: c.campaign.name, status: c.campaign.status, gasto: Number(c.metrics.costMicros || 0) / 1e6, cliques: Number(c.metrics.clicks || 0), conversoes: Number(c.metrics.conversions || 0) });
  }
  return out;
}

/** Cria a campanha de Pesquisa PAUSADA com tudo de uma vez. */
function criarCampanha(cid, p) {
  var base = 'customers/' + cid;
  var nome = String(p.nome || 'Jarvis ' + new Date().toISOString().slice(0, 10)).slice(0, 120);
  var orc = Math.max(1, Math.min(Number(p.orcamento_dia) || 10, 300)); // trava de segurança: até R$ 300/dia
  var ops = [];
  ops.push({ campaignBudgetOperation: { create: { resourceName: base + '/campaignBudgets/-1', name: nome + ' · orçamento ' + Date.now(), amountMicros: String(Math.round(orc * 1e6)), deliveryMethod: 'STANDARD', explicitlyShared: false } } });
  ops.push({ campaignOperation: { create: {
    resourceName: base + '/campaigns/-2', name: nome, status: 'PAUSED', advertisingChannelType: 'SEARCH',
    campaignBudget: base + '/campaignBudgets/-1', targetSpend: {},
    networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
    containsEuPoliticalAdvertising: 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING'
  } } });
  // idioma português
  ops.push({ campaignCriterionOperation: { create: { campaign: base + '/campaigns/-2', language: { languageConstant: 'languageConstants/1014' } } } });
  // raio no endereço (latitude/longitude do Google Meu Negócio)
  if (p.local && p.local.lat && p.local.lng) {
    ops.push({ campaignCriterionOperation: { create: { campaign: base + '/campaigns/-2', proximity: {
      geoPoint: { latitudeInMicroDegrees: Math.round(p.local.lat * 1e6), longitudeInMicroDegrees: Math.round(p.local.lng * 1e6) },
      radius: Number(p.local.raio_km) || 5, radiusUnits: 'KILOMETERS' } } } });
  } else throw new Error('falta o local (latitude/longitude) do Google Meu Negócio no pedido');
  // negativas na campanha
  (p.negativas || []).slice(0, 500).forEach(function (n) {
    ops.push({ campaignCriterionOperation: { create: { campaign: base + '/campaigns/-2', negative: true, keyword: { text: String(n).slice(0, 80), matchType: 'BROAD' } } } });
  });
  // grupo de anúncios
  ops.push({ adGroupOperation: { create: { resourceName: base + '/adGroups/-3', campaign: base + '/campaigns/-2', name: (p.grupo || nome).slice(0, 120), status: 'ENABLED', type: 'SEARCH_STANDARD' } } });
  (p.palavras || []).slice(0, 200).forEach(function (k) {
    var t = typeof k === 'string' ? k : k.texto; var m = (k && k.tipo) || 'BROAD';
    ops.push({ adGroupCriterionOperation: { create: { adGroup: base + '/adGroups/-3', status: 'ENABLED', keyword: { text: String(t).slice(0, 80), matchType: m } } } });
  });
  // anúncios (o do Adriano: 3 títulos e 2 descrições; o do Claude: até 15 e 4)
  (p.anuncios || []).slice(0, 3).forEach(function (a) {
    ops.push({ adGroupAdOperation: { create: { adGroup: base + '/adGroups/-3', status: 'ENABLED', ad: {
      finalUrls: [a.url || p.url],
      responsiveSearchAd: {
        headlines: (a.titulos || []).slice(0, 15).map(function (t) { return { text: String(t).slice(0, 30) }; }),
        descriptions: (a.descricoes || []).slice(0, 4).map(function (t) { return { text: String(t).slice(0, 90) }; })
      } } } } });
  });
  var res = AdsApp.mutateAll(ops, { partialFailure: false });
  for (var i = 0; i < res.length; i++) if (!res[i].isSuccessful()) throw new Error(res[i].getErrorMessages().join('; ').slice(0, 400));
  return nome;
}
