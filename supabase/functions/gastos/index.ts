// Edge Function "gastos": recebe do Apps Script (x-ingest-token) os emails e o Extrato Combinado em PDF, lê-os, categoriza e grava movimentos.
// Ações com sessão do utilizador: "reprocessar" (volta a ler os emails e extratos guardados com as regras atuais e junta-os).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { lerEmail, categorizar, lerExtrato, juntar, type Email, type Regra, type Categoria, type Mov, type Pedaco, type MovBD } from "./logica.ts";
import { pedacosPDF, base64 } from "./extrato.ts";

const ORIGENS = (Deno.env.get("ORIGENS") || "https://gastos-pemanico.vercel.app,http://localhost:8000").split(",");
const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  const ok = ORIGENS.includes(o) || /^https:\/\/gastos[\w-]*\.vercel\.app$/.test(o);
  return { "Access-Control-Allow-Origin": ok ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-ingest-token",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

const URL_SB = Deno.env.get("SUPABASE_URL") || "";
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

async function rest(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const r = await fetch(URL_SB + "/rest/v1/" + path, { ...init,
    headers: { apikey: SR, Authorization: "Bearer " + SR, "Content-Type": "application/json", ...(init.headers || {}) } });
  if (!r.ok) throw new Error(path.split("?")[0] + ": " + r.status + " " + (await r.text()).slice(0, 300));
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
// A API devolve no máximo 1000 linhas por pedido: pede por páginas.
async function todos(path: string) {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    const p = await rest(path, { headers: { Range: `${de}-${de + 999}`, "Range-Unit": "items" } });
    out.push(...p);
    if (p.length < 1000) return out;
  }
}

// O gateway (verify_jwt) também aceita a anon key: exigir um utilizador real.
async function utilizador(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(URL_SB + "/auth/v1/user", { headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" } });
  const u = r.ok ? await r.json().catch(() => null) : null;
  return u?.id && u.role === "authenticated" ? u.id as string : null;
}
async function donoDoToken(t: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(t)) return null;
  return await rest("rpc/ingest_dono", { method: "POST", body: JSON.stringify({ t }) });
}

// O corpo dos alertas do banco traz um aviso legal de ~1,5 KB que não interessa guardar.
const corpoUtil = (e: Email) => /millenniumbcp/i.test(e.remetente) ? e.corpo.split(/\n\s*AVISO\.|AVISO\. Se receber/)[0].slice(0, 8000) : e.corpo.slice(0, 30000);

// Lê os emails, categoriza e grava. Respeita o que foi mudado à mão: categoria manual, "não foi cobrado", nota.
async function processar(dono: string, emails: Email[], contarNovos: boolean) {
  if (!emails.length) return { recebidos: 0, novos: 0, movimentos: 0, tipos: {} };
  const [cats, regras] = await Promise.all([
    rest(`categorias?user_id=eq.${dono}&select=id,nome,grupo`) as Promise<Categoria[]>,
    rest(`regras?user_id=eq.${dono}&select=*`) as Promise<Regra[]>,
  ]);
  const ids = emails.map((e) => e.gmail_id);
  const existentes: any[] = [];
  for (let i = 0; i < ids.length; i += 150)
    existentes.push(...await rest(`movimentos?select=id,gmail_id,categoria_id,categoria_manual,estado,nota&gmail_id=in.(${ids.slice(i, i + 150).map(encodeURIComponent).join(",")})`));
  const porEmail = new Map(existentes.map((m) => [m.gmail_id, m]));
  let jaHavia = new Set<string>();
  if (contarNovos) {
    for (let i = 0; i < ids.length; i += 150)
      for (const r of await rest(`emails?select=gmail_id&gmail_id=in.(${ids.slice(i, i + 150).map(encodeURIComponent).join(",")})`)) jaHavia.add(r.gmail_id);
  }
  const linhasEmail: any[] = [], linhasMov: any[] = [], apagar: string[] = [], tipos: Record<string, number> = {};
  for (const e of emails) {
    const r = lerEmail(e);
    tipos[r.tipo] = (tipos[r.tipo] || 0) + 1;
    linhasEmail.push({ gmail_id: e.gmail_id, user_id: dono, remetente: e.remetente, assunto: e.assunto, recebido_em: e.recebido_em, corpo: corpoUtil(e), tipo: r.tipo, motivo: r.motivo || null, processado_em: new Date().toISOString() });
    const ant = porEmail.get(e.gmail_id);
    if (!r.mov) { if (ant) apagar.push(ant.id); continue; }
    const m: Mov = r.mov;
    const auto = categorizar(m, regras, cats);
    const estado = ant && ["cancelado", "duplicado"].includes(ant.estado) ? ant.estado : m.estado;
    linhasMov.push({ id: ant?.id || crypto.randomUUID(), user_id: dono, gmail_id: e.gmail_id, origem: /mbway/i.test(e.remetente) ? "mbway" : "millennium",
      tipo: m.tipo, data: m.data, montante: m.montante, estado, descritivo: m.descritivo, contraparte: m.contraparte, iban: m.iban, ref: m.ref,
      categoria_id: ant?.categoria_manual ? ant.categoria_id : auto, categoria_manual: !!ant?.categoria_manual, nota: ant?.nota || "" });
  }
  for (let i = 0; i < linhasEmail.length; i += 300)
    await rest("emails?on_conflict=gmail_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(linhasEmail.slice(i, i + 300)) });
  for (let i = 0; i < linhasMov.length; i += 500)
    await rest("movimentos?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(linhasMov.slice(i, i + 500)) });
  for (let i = 0; i < apagar.length; i += 150)
    await rest(`movimentos?id=in.(${apagar.slice(i, i + 150).join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  const novos = contarNovos ? emails.filter((e) => !jaHavia.has(e.gmail_id)).length : 0;
  return { recebidos: emails.length, novos, movimentos: linhasMov.length, tipos };
}

// Id fixo para o i-ésimo movimento de um extrato: voltar a ler o mesmo extrato atualiza em vez de duplicar.
async function idDe(extrato: string, i: number) {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("extrato:" + extrato + ":" + i)));
  const x = Array.from(h.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-4${x.slice(13, 16)}-8${x.slice(17, 20)}-${x.slice(20, 32)}`;
}

// Lê um extrato (pedaços do PDF) e grava-o com os movimentos. Só grava movimentos se o saldo bater certo do início ao fim.
async function gravarExtrato(dono: string, x: { gmail_id: string; recebido_em: string; nome: string; pedacos: Pedaco[] }) {
  const ex = lerExtrato(x.pedacos);
  await rest("extratos?on_conflict=gmail_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({
    gmail_id: x.gmail_id, user_id: dono, recebido_em: x.recebido_em, nome: x.nome.slice(0, 200), conta: ex.conta, de: ex.de || null, ate: ex.ate || null,
    saldo_ini: ex.saldo_ini, saldo_fim: ex.saldo_fim, n: ex.movs.length, verificado: ex.verificado, erros: ex.erros.slice(0, 20), pedacos: x.pedacos, processado_em: new Date().toISOString() }) });
  const resumo = { nome: x.nome, de: ex.de, ate: ex.ate, movimentos: ex.movs.length, verificado: ex.verificado, erros: ex.erros.slice(0, 5) };
  if (!ex.verificado) return resumo;
  const [cats, regras, ants] = await Promise.all([
    rest(`categorias?user_id=eq.${dono}&select=id,nome,grupo`) as Promise<Categoria[]>,
    rest(`regras?user_id=eq.${dono}&select=*`) as Promise<Regra[]>,
    rest(`movimentos?extrato_id=eq.${encodeURIComponent(x.gmail_id)}&select=id,categoria_id,categoria_manual,estado,nota`),
  ]);
  const porId = new Map(ants.map((m: any) => [m.id, m]));
  const linhas: any[] = [];
  for (let i = 0; i < ex.movs.length; i++) {
    const m = ex.movs[i], id = await idDe(x.gmail_id, i), ant: any = porId.get(id);
    linhas.push({ id, user_id: dono, gmail_id: null, extrato_id: x.gmail_id, origem: "extrato", tipo: m.tipo, data: m.data, montante: m.montante,
      estado: ant && ["cancelado", "duplicado"].includes(ant.estado) ? ant.estado : "efetivo", descritivo: m.descritivo, contraparte: m.contraparte, iban: "", ref: "",
      categoria_id: ant?.categoria_manual ? ant.categoria_id : categorizar(m, regras, cats), categoria_manual: !!ant?.categoria_manual, nota: ant?.nota || "" });
  }
  for (let i = 0; i < linhas.length; i += 500)
    await rest("movimentos?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(linhas.slice(i, i + 500)) });
  const sobra = ants.map((m: any) => m.id).filter((id: string) => !linhas.some((l) => l.id === id));
  if (sobra.length) await rest(`movimentos?id=in.(${sobra.join(",")})`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
  return resumo;
}

// Marca como duplicados os alertas que o extrato já tem (e os débitos diretos que não foram cobrados). Ver juntar() em logica.ts.
async function aplicarJuncao(dono: string) {
  const per = (await rest(`extratos?user_id=eq.${dono}&verificado=is.true&select=de,ate`)).filter((p: any) => p.de && p.ate);
  if (!per.length) return { duplicados: 0, cancelados: 0 };
  const d = (s: string, n: number) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
  const de = d(per.map((p: any) => p.de).sort()[0], -10), ate = d(per.map((p: any) => p.ate).sort().pop(), 10);
  const movs = await todos(`movimentos?user_id=eq.${dono}&data=gte.${de}&data=lte.${ate}&select=id,origem,tipo,data,montante,estado,contraparte,categoria_id,categoria_manual,nota`) as MovBD[];
  const r = juntar(movs.map((m) => ({ ...m, montante: +m.montante })), per);
  const porId = new Map(movs.map((m) => [m.id, m]));
  const patch = (ids: string[], body: unknown) => rest(`movimentos?id=in.(${ids.join(",")})`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify(body) });
  if (r.duplicados.length) await patch(r.duplicados.map((d) => d.alerta), { estado: "duplicado" });
  if (r.cancelados.length) await patch(r.cancelados, { estado: "cancelado" });
  // O que se pôs à mão no alerta (categoria, nota) passa para o movimento do extrato.
  for (const d of r.duplicados) {
    const a = porId.get(d.alerta)!, e = porId.get(d.extrato)!, b: any = {};
    if (a.categoria_manual && !e.categoria_manual) Object.assign(b, { categoria_id: a.categoria_id, categoria_manual: true });
    if (a.nota && !e.nota) b.nota = a.nota;
    if (Object.keys(b).length) await patch([e.id], b);
  }
  return { duplicados: r.duplicados.length, cancelados: r.cancelados.length };
}

// Corpo do Apps Script: { emails: [{ id, de, assunto, data, corpo }], origem? }
function normalizar(b: any): Email[] {
  const l = Array.isArray(b?.emails) ? b.emails : [];
  return l.filter((e: any) => e && /^[0-9a-f]{8,32}$/i.test(String(e.id || "")) && e.data).slice(0, 200).map((e: any) => ({
    gmail_id: String(e.id), remetente: String(e.de || "").slice(0, 300), assunto: String(e.assunto || "").slice(0, 500),
    recebido_em: new Date(e.data).toISOString(), corpo: String(e.corpo || "") }));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const t0 = Date.now();
  try {
    const tok = req.headers.get("x-ingest-token");
    if (tok) {
      const dono = await donoDoToken(tok.trim());
      if (!dono) return json(req, { erro: "Código inválido." }, 401);
      const b = await req.json();
      const emails = normalizar(b);
      const r: any = await processar(dono, emails, true);
      // Extratos: { extratos: [{ id, data, nome, pdf (base64) }] } — um ou dois de cada vez (o PDF tem ~200 KB).
      const lx = (Array.isArray(b?.extratos) ? b.extratos : []).filter((x: any) => x && /^[0-9a-f]{8,32}$/i.test(String(x.id || "")) && x.pdf).slice(0, 3);
      if (lx.length) {
        r.extratos = [];
        for (const x of lx) r.extratos.push(await gravarExtrato(dono, { gmail_id: String(x.id), recebido_em: new Date(x.data || Date.now()).toISOString(),
          nome: String(x.nome || ""), pedacos: await pedacosPDF(base64(x.pdf)) }));
      }
      if (lx.length || r.movimentos) r.juncao = await aplicarJuncao(dono);
      await rest("sincronizacoes", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: dono, recebidos: r.recebidos, novos: r.novos, origem: String(b?.origem || "apps-script").slice(0, 40) }) });
      console.log(JSON.stringify({ acao: "ingerir", ms: Date.now() - t0, recebidos: r.recebidos, novos: r.novos, tipos: r.tipos, extratos: r.extratos, juncao: r.juncao }));
      return json(req, r);
    }
    const u = await utilizador(req);
    if (!u) return json(req, { erro: "Sessão inválida." }, 401);
    const b = await req.json();
    if (b.acao === "reprocessar") {
      const emails = (await todos(`emails?user_id=eq.${u}&select=gmail_id,remetente,assunto,recebido_em,corpo&order=recebido_em`)) as Email[];
      const r: any = await processar(u, emails, false);
      r.extratos = [];
      for (const x of await rest(`extratos?user_id=eq.${u}&select=gmail_id,recebido_em,nome,pedacos&order=recebido_em`))
        r.extratos.push(await gravarExtrato(u, x));
      r.juncao = await aplicarJuncao(u);
      console.log(JSON.stringify({ acao: "reprocessar", ms: Date.now() - t0, emails: r.recebidos, tipos: r.tipos, extratos: r.extratos.length, juncao: r.juncao }));
      return json(req, r);
    }
    return json(req, { erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return json(req, { erro: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
