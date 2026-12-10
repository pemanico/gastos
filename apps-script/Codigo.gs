// Gastos — Apps Script que lê no Gmail os alertas do Millennium e os comprovativos MB WAY e os envia para a app.
// Corre na tua conta Google (script.google.com). A app mostra este código já preenchido em Conta → Ligar o Gmail.
// Passos: colar tudo em Código.gs → guardar → escolher "instalar" e Executar → autorizar (Avançadas → Aceder a Gastos).
const URL_FUNCAO = '__URL__';
const ANON = '__ANON__';     // chave pública da Supabase (pode ser pública)
const CODIGO = '__CODIGO__'; // código secreto: só permite enviar emails para a app
const PESQUISA = '{from:millenniumbcp.pt from:mbway.pt} -from:e-mail.millenniumbcp.pt';
const LOTE = 50;

// Corre de hora a hora: envia os emails dos últimos 3 dias (repetidos não fazem mal: a app ignora o que já tem).
function sincronizar() {
  enviar_(lerEmails_(PESQUISA + ' newer_than:3d', 0, 200), 'apps-script');
}

// Uma vez: cria o gatilho de hora a hora e faz a primeira sincronização.
function instalar() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizar').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sincronizar').timeBased().everyHours(1).create();
  sincronizar();
  Logger.log('Instalado: corre de hora a hora.');
}

// Opcional: importa só desde 1 de dezembro de 2026 (muda a data se quiseres outro início).
function importarDezembro() {
  enviar_(lerEmails_(PESQUISA + ' after:2026/12/01', 0, 300), 'historico');
}

// Opcional: importa todo o histórico (até ~2010). Faz 300 emails por execução e agenda-se a si próprio até acabar.
function importarHistorico() {
  const p = PropertiesService.getScriptProperties();
  const inicio = Number(p.getProperty('historico') || 0);
  const threads = GmailApp.search(PESQUISA, inicio, 300);
  enviar_(mensagens_(threads), 'historico');
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'importarHistorico').forEach(t => ScriptApp.deleteTrigger(t));
  if (threads.length === 300) {
    p.setProperty('historico', String(inicio + 300));
    ScriptApp.newTrigger('importarHistorico').timeBased().after(60 * 1000).create();
    Logger.log('Histórico: ' + (inicio + 300) + ' conversas enviadas; continua daqui a 1 minuto.');
  } else {
    p.deleteProperty('historico');
    Logger.log('Histórico completo: ' + (inicio + threads.length) + ' conversas.');
  }
}

function lerEmails_(q, inicio, max) { return mensagens_(GmailApp.search(q, inicio, max)); }
function mensagens_(threads) {
  const out = [];
  threads.forEach(t => t.getMessages().forEach(m => {
    if (!/millenniumbcp\.pt|mbway\.pt/i.test(m.getFrom())) return;
    if (/e-mail\.millenniumbcp\.pt/i.test(m.getFrom())) return; // publicidade
    out.push({ id: m.getId(), de: m.getFrom(), assunto: m.getSubject(), data: m.getDate().toISOString(), corpo: m.getPlainBody().slice(0, 30000) });
  }));
  return out;
}
function enviar_(emails, origem) {
  let novos = 0;
  // Envia sempre pelo menos um pedido (mesmo vazio): a app usa-o para saber que a ligação está viva.
  for (let i = 0; i === 0 || i < emails.length; i += LOTE) {
    const r = UrlFetchApp.fetch(URL_FUNCAO, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + ANON, apikey: ANON, 'x-ingest-token': CODIGO },
      payload: JSON.stringify({ emails: emails.slice(i, i + LOTE), origem: origem })
    });
    if (r.getResponseCode() !== 200) throw new Error('A app recusou (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
    novos += JSON.parse(r.getContentText()).novos || 0;
  }
  Logger.log(emails.length + ' emails enviados, ' + novos + ' novos.');
}
