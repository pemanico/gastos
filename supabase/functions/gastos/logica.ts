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
