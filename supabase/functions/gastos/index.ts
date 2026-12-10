// Edge Function "gastos": recebe os emails do Apps Script (x-ingest-token), lê-os, categoriza e grava movimentos.
// Ações com sessão do utilizador: "reprocessar" (volta a ler todos os emails guardados com as regras atuais).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { lerEmail, categorizar, type Email, type Regra, type Categoria, type Mov } from "./logica.ts";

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
      const r = await processar(dono, emails, true);
      await rest("sincronizacoes", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ user_id: dono, recebidos: r.recebidos, novos: r.novos, origem: String(b?.origem || "apps-script").slice(0, 40) }) });
      console.log(JSON.stringify({ acao: "ingerir", ms: Date.now() - t0, recebidos: r.recebidos, novos: r.novos, tipos: r.tipos }));
      return json(req, r);
    }
    const u = await utilizador(req);
    if (!u) return json(req, { erro: "Sessão inválida." }, 401);
    const b = await req.json();
    if (b.acao === "reprocessar") {
      const emails = (await todos(`emails?user_id=eq.${u}&select=gmail_id,remetente,assunto,recebido_em,corpo&order=recebido_em`)) as Email[];
      const r = await processar(u, emails, false);
      console.log(JSON.stringify({ acao: "reprocessar", ms: Date.now() - t0, emails: r.recebidos, tipos: r.tipos }));
      return json(req, r);
    }
    return json(req, { erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return json(req, { erro: String((e as Error).message || e).slice(0, 300) }, 500);
  }
});
