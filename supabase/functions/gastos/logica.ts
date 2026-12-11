// Lógica pura (sem rede): ler alertas do Millennium e comprovativos MB WAY, e categorizar movimentos por regras.
// Testa-se com node --experimental-strip-types (ver testes/logica.test.mjs).

export type Email = { gmail_id: string; remetente: string; assunto: string; recebido_em: string; corpo: string };
export type Mov = {
  tipo: string;            // credito_transf, transf_enviada, transf_agendada, debito_direto, mbway, antigo
  data: string;            // AAAA-MM-DD (débito direto: data de cobrança)
  montante: number;        // negativo = débito
  estado: "efetivo" | "previsto";
  descritivo: string;
  contraparte: string;     // entidade, nome, comerciante (pode ser vazio)
  iban: string;            // IBAN de destino sem espaços (pode ser vazio)
  ref: string;             // referência externa (MB WAY: serviceOperationCode; débito direto: autorização)
};
export type Resultado = { tipo: string; mov?: Mov; motivo?: string };
export type Regra = { id?: string; campo: string; operador: string; padrao: string; sinal?: string | null; min?: number | null; max?: number | null; prioridade?: number; categoria_id: string };
export type Categoria = { id: string; nome: string; grupo: string };

// "4.000,00" → 4000; "1 €" → 1; "12,5" → 12.5
export function valorPT(s: string): number {
  const t = String(s || "").replace(/[^\d,.\-]/g, "");
  if (!t) return NaN;
  const n = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  return Math.round(parseFloat(n) * 100) / 100;
}
// "2026/12/10" ou "26/12/10" (AA/MM/DD) → "2026-12-10"
export function dataAMD(s: string): string {
  const m = String(s).match(/^(\d{2,4})\/(\d{2})\/(\d{2})$/);
  if (!m) return "";
  const a = m[1].length === 2 ? "20" + m[1] : m[1];
  return `${a}-${m[2]}-${m[3]}`;
}
const dataDMA = (s: string) => { const m = String(s).match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };
const espacos = (s: string) => String(s || "").replace(/\s+/g, " ").trim();
// Tira o aviso legal fixo (AVISO./WARNING.) que vem depois de cada alerta.
const semAviso = (s: string) => espacos(String(s || "").split(/\n\s*AVISO\.|AVISO\. Se receber/)[0]);
const semAcentos = (s: string) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Comerciante a partir do "referente a" antigo: "compra 4540 futeplanet lda 1675-190 pontinha" → "futeplanet lda pontinha"
export function limparComerciante(s: string): string {
  return espacos(String(s || "")
    .replace(/^compra\s+\d{4}\s+/i, "")
    .replace(/\b\d{4}-\d{3}\b/g, "")
    .replace(/\bp\d{4,}\b/gi, ""));
}

const M = (o: Partial<Mov>): Mov => Object.assign({ tipo: "", data: "", montante: 0, estado: "efetivo", descritivo: "", contraparte: "", iban: "", ref: "" }, o) as Mov;

function millennium(texto: string): Resultado {
  const t = semAviso(texto);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/em (\d{4}\/\d{2}\/\d{2}) foi efetuado o credito de uma transferencia .*?no valor de ([\d.]+,\d{2}) EUR/i)))
    return { tipo: "credito_transf", mov: M({ tipo: "credito_transf", data: dataAMD(m[1]), montante: valorPT(m[2]), descritivo: "Transferência recebida" }) };
  if ((m = t.match(/em (\d{4}\/\d{2}\/\d{2}) foi efetuada uma transferencia (semanal |mensal |)agendada .*?(?:para o IBAN\/Conta ((?:PT50 ?)?[\d ]+?) )?no valor de ([\d.]+,\d{2}) EUR/i)))
    return { tipo: "transf_agendada", mov: M({ tipo: "transf_agendada", data: dataAMD(m[1]), montante: -valorPT(m[4]), iban: (m[3] || "").replace(/\s/g, ""), descritivo: "Transferência " + (m[2] || "").trim() + " agendada" }) };
  if ((m = t.match(/em (\d{4}\/\d{2}\/\d{2}) foi efetuada uma transferencia na conta \d+ (?:para o IBAN\/Conta ((?:PT50 ?)?[\d ]+?) )?no valor de ([\d.]+,\d{2}) EUR/i)))
    return { tipo: "transf_enviada", mov: M({ tipo: "transf_enviada", data: dataAMD(m[1]), montante: -valorPT(m[3]), iban: (m[2] || "").replace(/\s/g, ""), descritivo: "Transferência enviada" }) };
  if ((m = t.match(/rececionada, para o dia (\d{4}\/\d{2}\/\d{2}), uma instru[çc][ãa]o de d[ée]bito .*?Entidade\s+(.+?)\s*,\s*referente [àa] Autoriza[çc][ãa]o de D[ée]bito (\d+) no valor de ([\d.]+,\d{2}) EUR/i)))
    return { tipo: "debito_direto", mov: M({ tipo: "debito_direto", data: dataAMD(m[1]), montante: -valorPT(m[4]), estado: "previsto", contraparte: espacos(m[2]), ref: m[3], descritivo: "Débito direto " + espacos(m[2]) }) };
  if (/saldo contabil[ií]stico/i.test(t)) return { tipo: "saldo", motivo: "Alerta de saldo (não é movimento)" };
  // Formato antigo (até 2022): "em 22/03/29 foi efetuado um Pagamento na conta n. … no valor de 11,50 EUR e referente a compra 4540 … ."
  if ((m = t.match(/em (\d{2}\/\d{2}\/\d{2}) foi efetuad[oa] (?:um[a]? )?(.+?) na conta n?\.? ?\d+ no valor de ([\d.]+,\d{2}) EUR(?: e referente a (.+?)\s*\.?\s*(?:Melhores|$))?/i))) {
    const op = espacos(m[2]), ref = espacos(m[4] || "");
    const credito = /cr[eé]dito|dep[oó]sito|recebid|reembolso|devolu/i.test(op + " " + ref);
    const contraparte = /^compra\s+\d{4}/i.test(ref) ? limparComerciante(ref) : ref.replace(/^trf mb way p\/\s*/i, "MB WAY ");
    return { tipo: "antigo", mov: M({ tipo: "antigo", data: dataAMD(m[1]), montante: (credito ? 1 : -1) * valorPT(m[3]), descritivo: op + (ref ? ": " + ref : ""), contraparte }) };
  }
  return { tipo: "desconhecido", motivo: "Alerta do banco com formato desconhecido" };
}

// O comprovativo MB WAY traz no fim um bloco base64 com um JSON antes de ";" (ver mapeamento).
export function jsonMBWay(corpo: string): Record<string, unknown> | null {
  const blocos = String(corpo || "").match(/[A-Za-z0-9+/=]{120,}/g) || [];
  for (const b of blocos) {
    try {
      const bin = atob(b.replace(/=+$/, "").padEnd(Math.ceil(b.replace(/=+$/, "").length / 4) * 4, "="));
      const txt = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
      const j = txt.split(/}\s*;/)[0] + "}";
      const o = JSON.parse(j.slice(j.indexOf("{")));
      if (o && typeof o === "object" && ("amount" in o || "operationType" in o)) return o;
    } catch (_) { /* bloco seguinte */ }
  }
  return null;
}
// Campo do comprovativo. Três formatos vistos: tabela com "|" (API do Gmail), "Nome: valor" e "Nome valor" numa linha (getPlainBody do Apps Script).
const campoTabela = (t: string, nome: string) => {
  const m = t.match(new RegExp("\\|\\s*" + nome + "\\s*\\|\\s*([^|\\n]+?)\\s*\\|")) || t.match(new RegExp("(?:^|\\n)[ \\t]*" + nome + "[ \\t]*:?[ \\t]+([^\\n|]+)"));
  return m ? espacos(m[1]) : "";
};

function mbway(e: Email): Resultado {
  if (!/comprovativo/i.test(e.assunto)) return { tipo: "ignorado", motivo: "Email MB WAY que não é comprovativo" };
  const t = String(e.corpo || ""), j = jsonMBWay(t) || {};
  const operacao = campoTabela(t, "Operação") || (e.assunto.match(/Comprovativo (.+?) \d{1,2} de /i) || [])[1] || "";
  const valor = valorPT(campoTabela(t, "Valor")) || valorPT(String(j.amount || ""));
  if (!(valor > 0)) return { tipo: "desconhecido", motivo: "Comprovativo MB WAY sem valor legível" };
  const credito = /recebid/i.test(operacao + " " + e.assunto);
  const criada = String(j.operationCreationDate || "").slice(0, 10);
  const data = /^\d{4}-\d{2}-\d{2}$/.test(criada) ? criada : dataDMA(campoTabela(t, "Data")) || e.recebido_em.slice(0, 10);
  const comerciante = j.merchantName ? espacos(String(j.merchantName)) : "";
  const titular = campoTabela(t, "Titular da conta destino") || campoTabela(t, "Titular da conta origem") || campoTabela(t, "Ordenante");
  const msg = campoTabela(t, "Mensagem");
  const contraparte = comerciante || titular || campoTabela(t, credito ? "De" : "Para");
  return { tipo: "mbway", mov: M({ tipo: "mbway", data, montante: (credito ? 1 : -1) * valor, contraparte, ref: String(j.serviceOperationCode || ""),
    descritivo: "MB WAY · " + (operacao || (credito ? "Recebida" : "Enviada")) + (msg ? " · " + msg : "") }) };
}

export function lerEmail(e: Email): Resultado {
  const de = String(e.remetente || "").toLowerCase();
  if (/mbway\.pt/.test(de)) return mbway(e);
  if (/millenniumbcp\.pt/.test(de)) {
    if (!/alerta/i.test(e.assunto)) return { tipo: "ignorado", motivo: "Email do banco que não é alerta" };
    return millennium(e.corpo);
  }
  return { tipo: "ignorado", motivo: "Remetente fora da lista" };
}

// Regras: a primeira (por prioridade) que bate ganha. campo: contraparte | descritivo | iban | qualquer.
// operador: contem | termina | igual. sinal: debito | credito | null. min/max: valor absoluto.
export function bate(r: Regra, m: Mov): boolean {
  const alvo = r.campo === "iban" ? m.iban : r.campo === "descritivo" ? m.descritivo : r.campo === "contraparte" ? m.contraparte : [m.contraparte, m.descritivo, m.iban].join(" ");
  const a = semAcentos(alvo), p = semAcentos(r.padrao).trim();
  if (p) {
    if (r.operador === "termina" ? !a.replace(/\s/g, "").endsWith(p.replace(/\s/g, "")) : r.operador === "igual" ? a.trim() !== p : !a.includes(p)) return false;
  }
  if (r.sinal === "debito" && m.montante >= 0) return false;
  if (r.sinal === "credito" && m.montante <= 0) return false;
  const v = Math.abs(m.montante);
  if (r.min != null && v < +r.min) return false;
  if (r.max != null && v > +r.max) return false;
  return !!(p || r.sinal || r.min != null || r.max != null);
}
export function categorizar(m: Mov, regras: Regra[], cats: Categoria[]): string | null {
  const l = regras.slice().sort((a, b) => (a.prioridade ?? 100) - (b.prioridade ?? 100));
  for (const r of l) if (bate(r, m) && cats.some((c) => c.id === r.categoria_id)) return r.categoria_id;
  const nome = m.montante >= 0 ? "Outros créditos" : "Outras despesas";
  return (cats.find((c) => c.nome === nome) || {}).id || null;
}

/* ---------- Extrato Combinado (PDF mensal do Millennium) ----------
   Recebe os pedaços de texto do PDF com a posição (pdf.js: página, x, y) e devolve os movimentos da conta à ordem
   (a 1.ª conta do extrato, a do cabeçalho). As outras contas (ex.: poupança "Apparte") são ignoradas.
   Colunas pela posição x: DEBITO ~330–415, CREDITO ~415–500, SALDO ≥500. Milhares vêm num pedaço à parte ("1" + "525.97").
   O descritivo fica ~1 ponto acima da linha com as datas ("MM.DD MM.DD"), por isso juntam-se linhas a menos de 2 pontos. */
export type Pedaco = { p: number; x: number; y: number; s: string };
export type Extrato = { conta: string; de: string; ate: string; saldo_ini: number | null; saldo_fim: number | null; movs: Mov[]; verificado: boolean; erros: string[] };

const numExtrato = (partes: string[]) => {
  const t = partes.join("").replace(/\s/g, "");
  if (!/\d/.test(t)) return null;
  const neg = /-$/.test(t);
  const v = parseFloat(t.replace(/-$/, "").replace(/,/g, ""));
  return isNaN(v) ? null : Math.round((neg ? -v : v) * 100) / 100;
};
const c2 = (v: number) => Math.round(v * 100) / 100;

// Tipo e entidade a partir do descritivo do extrato.
export function descritivoExtrato(d: string, credito: boolean): { tipo: string; contraparte: string } {
  const t = espacos(d);
  let m: RegExpMatchArray | null;
  if ((m = t.match(/^COMPRA\s+\d{4}\s+(.+)$/i))) return { tipo: "compra", contraparte: espacos(m[1].replace(/\bCONTACTLESS\b/i, "")) };
  if ((m = t.match(/^DD\s+(.+?)(?:\s+-)?(?:\s+\d{5,}.*)?$/i))) return { tipo: "debito_direto", contraparte: m[1] };
  if ((m = t.match(/^MBW\s+(?:\d{4}\s+)?(.+?)(?:\s+\d{6,}.*)?$/i))) return { tipo: "mbway", contraparte: m[1] };
  if ((m = t.match(/^LEV(?:ANTAMENTO)?\s+(?:ATM\s+)?(?:\d{4}\s+)?(.+)$/i))) return { tipo: "levantamento", contraparte: m[1] };
  if ((m = t.match(/^TRF\.?\s+(?:P\/O|P\/|DE)\s+(.+)$/i))) return { tipo: credito ? "transf_recebida" : "transf_enviada", contraparte: m[1] };
  if ((m = t.match(/^TRANSFERENCIA\s*-?\s*(.*)$/i))) return { tipo: credito ? "transf_recebida" : "transf_enviada", contraparte: m[1] };
  if ((m = t.match(/^PAG\s+BXVAL-?\s+(?:\d{4}\s+)?(.+)$/i))) return { tipo: "pagamento", contraparte: m[1] };
  if ((m = t.match(/^PAGSERV\s+(.+?)(?:\s+[\d/]{6,}.*)?$/i))) return { tipo: "pagamento", contraparte: m[1] };
  if (/^(COM\.|COMISS|IMPOSTO|CUSTO DE SERVICO|JUROS)/i.test(t)) return { tipo: "comissao", contraparte: "" };
  return { tipo: credito ? "credito" : "outro", contraparte: "" };
}

export function lerExtrato(pedacos: Pedaco[]): Extrato {
  const ord = pedacos.filter((o) => o && String(o.s).trim()).slice().sort((a, b) => a.p - b.p || b.y - a.y || a.x - b.x);
  // Linhas: pedaços da mesma página a menos de 2 pontos de altura do 1.º da linha.
  const linhas: Pedaco[][] = [];
  for (const o of ord) {
    const l = linhas[linhas.length - 1];
    if (l && l[0].p === o.p && l[0].y - o.y < 2) l.push(o); else linhas.push([o]);
  }
  const ex: Extrato = { conta: "", de: "", ate: "", saldo_ini: null, saldo_fim: null, movs: [], verificado: false, erros: [] };
  let atual = "", saldo: number | null = null;
  for (const l0 of linhas) {
    const l = l0.slice().sort((a, b) => a.x - b.x);
    const txt = espacos(l.map((o) => o.s).join(" "));
    if (!ex.conta) { const m = txt.match(/CONTA:.*?\b(\d{6,})\b|\b(\d{6,})\b.*CONTA:/); if (m) ex.conta = m[1] || m[2]; }
    const n = txt.match(/\bN\.\s+(\d{6,})\b/);
    if (n) { atual = n[1]; continue; }
    if (!ex.conta || atual !== ex.conta) continue;
    const per = txt.match(/EXTRATO DE\s+(\d{4}\/\d{2}\/\d{2})\s+A\s+(\d{4}\/\d{2}\/\d{2})/);
    if (per) { ex.de = dataAMD(per[1]); ex.ate = dataAMD(per[2]); continue; }
    const col = (a: number, b: number) => numExtrato(l.filter((o) => o.x >= a && o.x < b).map((o) => o.s));
    const desc = espacos(l.filter((o) => o.x >= 100 && o.x < 330).map((o) => o.s).join(" "));
    if (/^SALDO INICIAL/.test(desc)) { ex.saldo_ini = col(500, 9999); saldo = ex.saldo_ini; continue; }
    if (/^SALDO FINAL/.test(desc)) { ex.saldo_fim = col(500, 9999); continue; }
    const dt = l.find((o) => o.x < 100 && /^\d{2}\.\d{2}\s+\d{2}\.\d{2}$/.test(o.s.trim()));
    if (!dt) continue;
    const deb = col(330, 415), cred = col(415, 500), sal = col(500, 9999);
    if (deb == null && cred == null) { ex.erros.push("Linha sem valor: " + desc); continue; }
    const montante = c2((cred || 0) - (deb || 0));
    const [mes, dia] = dt.s.trim().split(/\s+/)[0].split(".");
    let ano = +(ex.ate || ex.de).slice(0, 4);
    if (ex.de && ex.ate && ex.de.slice(0, 4) !== ex.ate.slice(0, 4) && +mes >= +ex.de.slice(5, 7)) ano = +ex.de.slice(0, 4);
    const { tipo, contraparte } = descritivoExtrato(desc, montante > 0);
    ex.movs.push(M({ tipo, data: `${ano}-${mes}-${dia}`, montante, descritivo: desc, contraparte }));
    if (saldo != null) saldo = c2(saldo + montante);
    if (sal != null && saldo != null && Math.abs(sal - saldo) > 0.005) { ex.erros.push(`Saldo não bate em ${mes}.${dia} ${desc}: ${saldo} ≠ ${sal}`); saldo = sal; }
  }
  if (!ex.conta || !ex.de) ex.erros.push("Não parece um Extrato Combinado do Millennium");
  if (ex.saldo_ini == null || ex.saldo_fim == null) ex.erros.push("Sem saldo inicial ou final");
  else if (Math.abs(c2(ex.saldo_ini + ex.movs.reduce((s, m) => s + m.montante, 0)) - ex.saldo_fim) > 0.005) ex.erros.push("Saldo inicial + movimentos ≠ saldo final");
  ex.verificado = !ex.erros.length && ex.movs.length > 0;
  return ex;
}

/* ---------- Juntar alertas e extrato ----------
   O extrato é a fonte certa do mês: cada alerta (Millennium ou MB WAY) que tenha o mesmo movimento no extrato passa a "duplicado".
   1) mesmo valor, até 3 dias de diferença (5 nos débitos diretos previstos), o par mais próximo primeiro;
   2) débito direto previsto sem par: mesmo credor (1.ª palavra) no extrato até 7 dias, mesmo que o valor mude;
   3) débito direto previsto dentro do período do extrato (até 3 dias antes do fim) e sem par = não foi cobrado ("cancelado").
   Alertas já marcados à mão como duplicado também ocupam um par. Nunca desfaz uma marcação. */
export type MovBD = { id: string; origem: string; tipo: string; data: string; montante: number; estado: string; contraparte: string;
  categoria_id?: string | null; categoria_manual?: boolean; nota?: string };
export type Periodo = { de: string; ate: string };
export type Juncao = { duplicados: { alerta: string; extrato: string }[]; cancelados: string[] };

const dias = (a: string, b: string) => Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) / 864e5;
const somaDias = (a: string, n: number) => new Date(Date.parse(a + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const palavra1 = (s: string) => semAcentos(s).replace(/[^a-z0-9 ]/g, " ").trim().split(/\s+/)[0] || "";

export function juntar(movs: MovBD[], periodos: Periodo[]): Juncao {
  const out: Juncao = { duplicados: [], cancelados: [] };
  if (!periodos.length) return out;
  const ext = movs.filter((m) => m.origem === "extrato");
  const perto = (d: string) => periodos.some((p) => d >= somaDias(p.de, -3) && d <= somaDias(p.ate, 3));
  const alertas = movs.filter((m) => (m.origem === "millennium" || m.origem === "mbway") && m.estado !== "cancelado" && perto(m.data));
  const usados = new Set<string>(), feitos = new Set<string>();
  const ddPrev = (a: MovBD) => a.tipo === "debito_direto" && a.estado === "previsto";
  const pares: [number, MovBD, MovBD][] = [];
  for (const a of alertas) for (const e of ext) {
    const d = dias(a.data, e.data);
    if (Math.abs(a.montante - e.montante) < 0.005 && d <= (ddPrev(a) ? 5 : 3)) pares.push([d + (a.estado === "duplicado" ? -100 : 0), a, e]);
  }
  pares.sort((x, y) => x[0] - y[0]);
  const casar = (a: MovBD, e: MovBD) => { usados.add(e.id); feitos.add(a.id); if (a.estado !== "duplicado") out.duplicados.push({ alerta: a.id, extrato: e.id }); };
  for (const [, a, e] of pares) if (!feitos.has(a.id) && !usados.has(e.id)) casar(a, e);
  for (const a of alertas.filter((a) => ddPrev(a) && !feitos.has(a.id))) {
    const w = palavra1(a.contraparte);
    const e = w && ext.filter((e) => !usados.has(e.id) && e.tipo === "debito_direto" && palavra1(e.contraparte) === w && dias(a.data, e.data) <= 7)
      .sort((x, y) => dias(a.data, x.data) - dias(a.data, y.data))[0];
    if (e) casar(a, e);
    else if (periodos.some((p) => a.data >= p.de && a.data <= somaDias(p.ate, -3))) out.cancelados.push(a.id);
  }
  return out;
}
