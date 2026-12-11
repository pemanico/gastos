// Testes da lógica pura da Edge Function (sem rede). Correr: node --experimental-strip-types testes/logica.test.mjs
// Amostras reais do Gmail com números de conta, IBANs, nomes e telefones trocados.
import assert from "node:assert/strict";
import { lerEmail, valorPT, dataAMD, categorizar, bate, jsonMBWay, limparComerciante, lerExtrato, descritivoExtrato, juntar } from "../supabase/functions/gastos/logica.ts";

const AVISO = "\n\nAVISO. Se receber um e-mail por engano, agradecemos devolução e aviso ao remetente ou para misaddressed.mail@millenniumbcp.pt e a sua eliminação sem reprodução. no valor de 99,99 EUR\nWARNING. If you believe…";
const MIL = (corpo, assunto = "ALERTA MILLENNIUMBCP") => ({ gmail_id: "x", remetente: "ALERTAS.CLIENTES@millenniumbcp.pt", assunto, recebido_em: "2026-12-10T07:50:29Z", corpo: corpo + AVISO });
let n = 0; const t = (nome, f) => { f(); n++; };

t("valores e datas", () => {
  assert.equal(valorPT("4.000,00"), 4000); assert.equal(valorPT("114,10"), 114.1); assert.equal(valorPT("1 €"), 1); assert.equal(valorPT("1€"), 1);
  assert.equal(dataAMD("2026/12/10"), "2026-12-10"); assert.equal(dataAMD("22/03/29"), "2022-03-29");
});
t("crédito de transferência", () => {
  const r = lerEmail(MIL("Estimado(a) Cliente, Informamos que em 2026/12/10 foi efetuado o credito de uma transferencia na conta n. 100000001 no valor de 114,10 EUR. Melhores cumprimentos, Millennium bcp"));
  assert.equal(r.tipo, "credito_transf"); assert.equal(r.mov.montante, 114.1); assert.equal(r.mov.data, "2026-12-10"); assert.equal(r.mov.estado, "efetivo");
});
t("transferência enviada com IBAN", () => {
  const r = lerEmail(MIL("Estimado(a) Cliente, Informamos que em 2026/11/25 foi efetuada uma transferencia na conta 100000001 para o IBAN/Conta PT50 002300001111111116194 no valor de 4.000,00 EUR. Melhores cumprimentos, Millennium bcp"));
  assert.equal(r.tipo, "transf_enviada"); assert.equal(r.mov.montante, -4000); assert.equal(r.mov.iban, "PT50002300001111111116194");
});
t("transferência enviada sem IBAN", () => {
  const r = lerEmail(MIL("Estimado(a) Cliente, Informamos que em 2026/10/02 foi efetuada uma transferencia na conta 100000001 no valor de 20,00 EUR. Melhores cumprimentos"));
  assert.equal(r.tipo, "transf_enviada"); assert.equal(r.mov.montante, -20); assert.equal(r.mov.iban, "");
});
t("transferência semanal agendada", () => {
  const r = lerEmail(MIL("Estimado(a) Cliente, Informamos que em 2026/12/07 foi efetuada uma transferencia semanal agendada na conta 100000001 para o IBAN/Conta PT50 003300002222222226305 no valor de 35,00 EUR. Melhores cumprimentos, Millennium bcp"));
  assert.equal(r.tipo, "transf_agendada"); assert.equal(r.mov.montante, -35); assert.equal(r.mov.iban, "PT50003300002222222226305"); assert.equal(r.mov.data, "2026-12-07");
});
t("aviso de débito direto = previsto, data de cobrança", () => {
  const r = lerEmail(MIL("Exmo(a) Sr(a)\n\nInformamos que foi rececionada, para o dia 2026/12/10, uma instrução de débito na conta de depósitos à ordem n.º 100000001 enviada pela Entidade Solinca Classic, S.A , referente à Autorização de Débito 00065000000 no valor de 26,98 EUR.\n\nConsulte o site", "ALERTA MILLENNIUMBCP.PT"));
  assert.equal(r.tipo, "debito_direto"); assert.equal(r.mov.estado, "previsto"); assert.equal(r.mov.data, "2026-12-10");
  assert.equal(r.mov.contraparte, "Solinca Classic, S.A"); assert.equal(r.mov.montante, -26.98); assert.equal(r.mov.ref, "00065000000");
});
t("débito direto com vírgula colada", () => {
  const r = lerEmail(MIL("Informamos que foi rececionada, para o dia 2022/02/15, uma instrução de débito na conta de depósitos à ordem n.º 100000001 enviada pela Entidade SINDICATO NACIONAL DOS QUADROS E TE, referente à Autorização de Débito 123 no valor de 8,50 EUR."));
  assert.equal(r.mov.contraparte, "SINDICATO NACIONAL DOS QUADROS E TE");
});
t("alerta de saldo não é movimento", () => {
  const r = lerEmail(MIL("Informamos que em 26/12/01 a conta 100000001 tem um saldo contabilistico de 1.234,56 Euros."));
  assert.equal(r.tipo, "saldo"); assert.equal(r.mov, undefined);
});
t("formato antigo: compra com cartão", () => {
  const r = lerEmail(MIL("Estimado(a) Cliente, Informamos que em 22/03/29 foi efetuado um Pagamento na conta n. 100000001 no valor de 11,50 EUR e referente a compra 4540 futeplanet lda 1675-190 pontinha . Melhores cumprimentos, Millennium bcp", "ALERTA MILLENNIUMBCP.PT"));
  assert.equal(r.tipo, "antigo"); assert.equal(r.mov.montante, -11.5); assert.equal(r.mov.data, "2022-03-29"); assert.equal(r.mov.contraparte, "futeplanet lda pontinha");
});
t("formato antigo: MB WAY e comissão", () => {
  const a = lerEmail(MIL("Informamos que em 22/01/21 foi efetuado uma Transferencia MB WAY na conta n. 100000001 no valor de 36,34 EUR e referente a trf mb way p/ *****3133 . Melhores cumprimentos,"));
  assert.equal(a.mov.montante, -36.34); assert.match(a.mov.descritivo, /Transferencia MB WAY/);
  const b = lerEmail(MIL("Informamos que em 22/03/23 foi efetuado um Pagamento na conta n. 100000001 no valor de 0,08 EUR e referente a comissao trf mbway 40.00 app mb way . Melhores cumprimentos,"));
  assert.equal(b.mov.montante, -0.08); assert.match(b.mov.descritivo, /comissao/);
  const c = lerEmail(MIL("Informamos que em 22/01/31 foi efetuado um Pagamento na conta n. 100000001 no valor de 5,00 EUR e referente a compra 4540 est servico galp p11035 carrichelis. Melhores cumprimentos"));
  assert.equal(c.mov.contraparte, "est servico galp carrichelis");
});
t("emails do banco que não são alertas e formatos novos", () => {
  assert.equal(lerEmail({ ...MIL("x"), remetente: "banco@millenniumbcp.pt", assunto: "Extrato Combinado" }).tipo, "ignorado");
  assert.equal(lerEmail(MIL("Informamos que foi efetuada uma compra com o cartão …")).tipo, "desconhecido");
});
const B64 = "eyJpZHMiOiJBQkMiLCJvcGVyYXRpb25UeXBlIjoxMDEsInNlcnZpY2VPcGVyYXRpb25Db2RlIjoiMDAxMDAwMDAwMDAyODIwMjcyNjEiLCJtZXJjaGFudE5hbWUiOm51bGwsIm1lcmNoYW50T3BJZCI6bnVsbCwicDJwUmVjZWl2ZXJBbGlhc05hbWUiOiIzNTEjOTEwMDAwMDAwIiwib3BlcmF0aW9uQ3JlYXRpb25EYXRlIjoiMjAyNi0xMi0xMFQxODo1NDoyODowMCswMDAwIiwiYW1vdW50IjoiMeKCrCJ9O1h3NWZwZTlqRmVzWmJxbEM1T2NGbzBrU1o4WjNIOTQrMDFnYWpsTmZlMnB6Ukp0Zm9sdCtmS1daVkxBVzRaMHN4TnJock52N0ZseHhQRW4yVCtUS2ltY2JvbjBJbzJlZ29NTkZnWHM4eFIwR3ByNXpaMnBnM3p4ajdKbXBTRE05dFdESTJlQVJoSnZOSWFXcTdQd1JZR1l5UVg0Mitqb1dXeEVxSUI4RDBhYzZWQjdReGplQUhXdms=";
const MBW = { gmail_id: "y", remetente: "MB WAY <noreply@mbway.pt>", assunto: "Comprovativo Transferência realizada 10 de Dezembro de 2026 - 18:54", recebido_em: "2026-12-10T18:55:28Z",
  corpo: "| |\n| | Comprovativo Digital |\n| Enviado de | PT50 0033 **** **** **** *28 05 |\n| Para | +351 910 000 000 |\n| Titular da conta destino | MARIA EXEMPLO |\n| Mensagem | Teste |\n| Data | 10/12/2026 |\n| Valor | 1 € |\n| Operação | Transferência realizada |\n| Este comprovativo foi enviado via aplicação MB WAY. |\n| " + B64 + " |" };
t("MB WAY: transferência enviada", () => {
  const r = lerEmail(MBW);
  assert.equal(r.tipo, "mbway"); assert.equal(r.mov.montante, -1); assert.equal(r.mov.data, "2026-12-10"); assert.equal(r.mov.contraparte, "MARIA EXEMPLO");
  assert.equal(r.mov.ref, "00100000000282027261"); assert.match(r.mov.descritivo, /Teste/);
  assert.equal(jsonMBWay(MBW.corpo).operationType, 101);
});
t("MB WAY: só o JSON (corpo sem tabela) e compra com comerciante", () => {
  const B2 = "eyJpZHMiOiAiQUJDIiwgIm9wZXJhdGlvblR5cGUiOiA5OTksICJzZXJ2aWNlT3BlcmF0aW9uQ29kZSI6ICIwMDk5IiwgIm1lcmNoYW50TmFtZSI6ICJDT05USU5FTlRFIE1BVE9TSU5IT1MiLCAibWVyY2hhbnRPcElkIjogbnVsbCwgInAycFJlY2VpdmVyQWxpYXNOYW1lIjogIjM1MSM5MTAwMDAwMDAiLCAib3BlcmF0aW9uQ3JlYXRpb25EYXRlIjogIjIwMjYtMTItMTBUMTg6NTQ6Mjg6MDArMDAwMCIsICJhbW91bnQiOiAiMjMsNDXigqwifTthc3NpbmF0dXJhYXNzaW5hdHVyYWFzc2luYXR1cmE=";
  const r = lerEmail({ ...MBW, assunto: "Comprovativo Compra 10 de Dezembro de 2026 - 18:54", corpo: "Comprovativo Digital\n" + B2 });
  assert.equal(r.mov.montante, -23.45); assert.equal(r.mov.contraparte, "CONTINENTE MATOSINHOS"); assert.equal(r.mov.ref, "0099");
});
t("MB WAY: recebida é crédito; código de confirmação é ignorado", () => {
  const r = lerEmail({ ...MBW, assunto: "Comprovativo Transferência recebida 10 de Dezembro de 2026 - 18:54", corpo: MBW.corpo.replace("Transferência realizada", "Transferência recebida") });
  assert.equal(r.mov.montante, 1);
  assert.equal(lerEmail({ ...MBW, assunto: "Código de confirmação do seu e-mail no MB WAY", corpo: "123456" }).tipo, "ignorado");
});
t("MB WAY: texto simples do Apps Script (getPlainBody)", () => {
  const corpo = "\n[image: Logo] Comprovativo Digital\n\nComprovativo referente à transferência realizada com a aplicação MB WAY a 10 \nde Dezembro de 2026 - 18:54.\nEnviado de PT50 0033 **** **** **** *28 05\nPara +351 910 000 000\nTitular da conta destino MARIA EXEMPLO\nMensagem Teste\nData 10/12/2026\nValor 1 €\nOperação Transferência realizada\n\nEste comprovativo foi enviado via aplicação MB WAY. Para qualquer \nesclarecimento contacte-nos através do endereço de e-mail mbway@sibs.pt\n\n" + B64 + "\n";
  const r = lerEmail({ ...MBW, corpo });
  assert.equal(r.mov.contraparte, "MARIA EXEMPLO"); assert.equal(r.mov.montante, -1); assert.equal(r.mov.descritivo, "MB WAY · Transferência realizada · Teste");
});
t("regras e categorias", () => {
  const cats = [{ id: "int", nome: "Transferência interna", grupo: "fora" }, { id: "gin", nome: "Saúde e ginásio", grupo: "despesa" }, { id: "od", nome: "Outras despesas", grupo: "despesa" }, { id: "oc", nome: "Outros créditos", grupo: "credito" }, { id: "sal", nome: "Salário", grupo: "credito" }];
  const regras = [{ campo: "iban", operador: "termina", padrao: "6305", categoria_id: "int", prioridade: 10 }, { campo: "contraparte", operador: "contem", padrao: "solinca", categoria_id: "gin" }, { campo: "qualquer", operador: "contem", padrao: "", sinal: "credito", min: 1500, categoria_id: "sal" }];
  const m = (o) => Object.assign({ tipo: "", data: "", montante: -10, estado: "efetivo", descritivo: "", contraparte: "", iban: "", ref: "" }, o);
  assert.equal(categorizar(m({ iban: "PT50003300002222222226305", montante: -35 }), regras, cats), "int");
  assert.equal(categorizar(m({ contraparte: "Solinca Classic, S.A" }), regras, cats), "gin");
  assert.equal(categorizar(m({ montante: 2100 }), regras, cats), "sal");
  assert.equal(categorizar(m({ montante: 21 }), regras, cats), "oc");
  assert.equal(categorizar(m({}), regras, cats), "od");
  assert.equal(bate({ campo: "qualquer", operador: "contem", padrao: "", categoria_id: "x" }, m({})), false, "regra vazia não bate em tudo");
  assert.equal(limparComerciante("compra 4540 leroy merlin amadora"), "leroy merlin amadora");
});

// Extrato Combinado: pedaços de texto com posição como os devolve o pdf.js, com a disposição real e dados inventados.
const P = (p, y, ...xs) => xs.map(([x, s]) => ({ p, x, y, s }));
const mov = (p, y, data, desc, cols) => [...P(p, y + 0.8, [114.5, desc]), ...P(p, y, [56.7, data + " " + data], ...cols)];
const EXTRATO = [
  ...P(1, 775.2, [69.1, "26/12/31"], [370.9, "100000001"]), ...P(1, 775, [304, "CONTA:"]),
  ...P(1, 454.7, [79.4, "DEPOSITOS"], [382.7, "2"], [392.3, "343.12"]),
  ...P(2, 775.2, [69.1, "26/12/31"], [370.9, "100000001"], [507.4, "PAG:"]), ...P(2, 775, [304, "CONTA:"]),
  ...P(2, 584.3, [56.7, "CONTA MILLENNIUM"], [448.1, "MOEDA:"]), ...P(2, 583.4, [208.9, "N."], [219.1, "100000001"]),
  ...P(2, 565.2, [56.7, "EXTRATO DE"], [113.7, "2026/12/01"], [173.4, "A"], [184.2, "2027/01/02"]),
  ...P(2, 538.1, [117.3, "DESCRITIVO"], [355.1, "DEBITO"], [427.3, "CREDITO"], [528.6, "SALDO"]),
  ...P(2, 528.5, [518.6, "1"], [528.3, "594.22"]), ...P(2, 527.6, [114.1, "SALDO INICIAL"]),
  ...mov(2, 516.4, "12.02", "COMPRA 0521 SUPERMERCADO EXEMPLO LISBOA", [[361.1, "72.68"], [518.4, "1"], [528, "521.54"]]),
  ...mov(2, 505.4, "12.03", "COMPRA 0521 LOJA ONLINE 92300 PARIS", [[346.7, "1"], [356.3, "525.97"], [532.8, "4.43 -"]]),
  ...mov(2, 494.5, "12.04", "DD ENERGIA EXEMPLO - 00494669 PT67106686", [[361.1, "94.57"], [528, "99.00 -"]]),
  ...P(2, 112.3, [117.3, "A TRANSPORTAR"], [528.1, "99.00 -"]),
  ...P(3, 775.2, [69.1, "26/12/31"], [370.9, "100000001"]), ...P(3, 696.3, [528.2, "99.00 -"]), ...P(3, 695.3, [115.5, "TRANSPORTE"]),
  ...mov(3, 680, "12.29", "TRANSFERENCIA - VENCIMENTO", [[424.6, "2"], [434.3, "100.00"], [518.4, "2"], [528, "001.00"]]),
  ...mov(3, 669, "01.02", "TRF P/ Poupanca - Pe de meia", [[361.1, "35.00"], [518.4, "1"], [528, "966.00"]]),
  ...P(3, 658.2, [518.3, "1"], [527.9, "966.00"]), ...P(3, 657.6, [114.1, "SALDO FINAL"]),
  ...P(3, 569.8, [56.7, "CONTA APPARTE"]), ...P(3, 568.9, [208.9, "N."], [219.1, "200000002"]),
  ...P(3, 533.7, [56.7, "EXTRATO DE"], [113.7, "2026/12/01"], [173.4, "A"], [184.2, "2027/01/02"]),
  ...mov(3, 484.9, "12.02", "TRF DE Transferencia Pe de meia", [[439.1, "35.00"], [528, "670.00"]]),
];
t("extrato combinado: só a conta à ordem, milhares partidos, saldo negativo, viragem do ano", () => {
  const e = lerExtrato(EXTRATO);
  assert.deepEqual(e.erros, []); assert.equal(e.verificado, true);
  assert.equal(e.conta, "100000001"); assert.equal(e.de, "2026-12-01"); assert.equal(e.ate, "2027-01-02");
  assert.equal(e.saldo_ini, 1594.22); assert.equal(e.saldo_fim, 1966);
  assert.deepEqual(e.movs.map((m) => [m.data, m.montante, m.tipo]), [
    ["2026-12-02", -72.68, "compra"], ["2026-12-03", -1525.97, "compra"], ["2026-12-04", -94.57, "debito_direto"],
    ["2026-12-29", 2100, "transf_recebida"], ["2027-01-02", -35, "transf_enviada"]]);
  assert.equal(e.movs[0].contraparte, "SUPERMERCADO EXEMPLO LISBOA"); assert.equal(e.movs[2].contraparte, "ENERGIA EXEMPLO");
});
t("extrato combinado: saldo que não bate é erro", () => {
  const e = lerExtrato(EXTRATO.map((o) => o.s === "72.68" ? { ...o, s: "72.86" } : o));
  assert.equal(e.verificado, false); assert.ok(e.erros.some((x) => /Saldo não bate/.test(x)));
});
t("descritivos do extrato", () => {
  const d = (s, c = false) => descritivoExtrato(s, c);
  assert.deepEqual(d("PAG BXVAL- 0521 VIAVERDE"), { tipo: "pagamento", contraparte: "VIAVERDE" });
  assert.deepEqual(d("MBW 0521 PAG-ESTADO 167626788406006"), { tipo: "mbway", contraparte: "PAG-ESTADO" });
  assert.deepEqual(d("PAGSERV SEGURADORA EXEMPLO, SA 21404/320144210"), { tipo: "pagamento", contraparte: "SEGURADORA EXEMPLO, SA" });
  assert.deepEqual(d("TRF. P/O CENTRO EXEMPLO CFP", true), { tipo: "transf_recebida", contraparte: "CENTRO EXEMPLO CFP" });
  assert.deepEqual(d("LEV ATM 0521 CGD MANGUALDE"), { tipo: "levantamento", contraparte: "CGD MANGUALDE" });
  assert.equal(d("COM.MAN.CONTA PACOTE CLIENTE FREQUENTE 102026").tipo, "comissao");
  assert.equal(d("IMPOSTO DO SELO").tipo, "comissao");
});
t("juntar alertas com o extrato", () => {
  const m = (id, origem, data, montante, o = {}) => Object.assign({ id, origem, tipo: "x", data, montante, estado: "efetivo", contraparte: "" }, o);
  const movs = [
    m("a35a", "millennium", "2026-12-07", -35, { tipo: "transf_agendada" }), m("a35b", "millennium", "2026-12-14", -35, { tipo: "transf_agendada" }),
    m("e35a", "extrato", "2026-12-07", -35), m("e35b", "extrato", "2026-12-15", -35),
    m("aMB", "mbway", "2026-12-10", -1), m("eMB", "extrato", "2026-12-11", -1),
    m("aDD", "millennium", "2026-12-05", -94.57, { tipo: "debito_direto", estado: "previsto", contraparte: "Gold Energy, S.A." }),
    m("eDD", "extrato", "2026-12-09", -97.1, { tipo: "debito_direto", contraparte: "GOLD ENERGY" }),
    m("aDD2", "millennium", "2026-12-12", -26.98, { tipo: "debito_direto", estado: "previsto", contraparte: "Solinca" }),
    m("aDD3", "millennium", "2026-12-30", -10, { tipo: "debito_direto", estado: "previsto", contraparte: "Fim" }),
    m("aSo", "millennium", "2026-12-20", -50, { tipo: "transf_enviada" }),
    m("aFora", "millennium", "2027-02-01", -35, { tipo: "transf_agendada" }),
  ];
  const r = juntar(movs, [{ de: "2026-12-01", ate: "2026-12-31" }]);
  assert.deepEqual(r.duplicados.sort((x, y) => x.alerta < y.alerta ? -1 : 1), [
    { alerta: "a35a", extrato: "e35a" }, { alerta: "a35b", extrato: "e35b" }, { alerta: "aDD", extrato: "eDD" }, { alerta: "aMB", extrato: "eMB" }]);
  assert.deepEqual(r.cancelados, ["aDD2"], "Solinca sem cobrança no extrato; aDD3 fica (perto do fim do período)");
  assert.deepEqual(juntar(movs, []), { duplicados: [], cancelados: [] });
});
console.log(n + " testes OK");
