# Arquitetura de referência: app pessoal (PWA + Supabase, sem build)

Molde tirado da app **Garrafeira** (`pemanico/garrafeira`). Serve para começar outro projeto com a mesma arquitetura. Os exemplos usam nomes genéricos (`itens`, `minha-app`); troca pelos do teu domínio.

---

## 1. Quando usar (e quando não)

**Serve bem para:**
- Apps pessoais ou de poucos utilizadores, usadas sobretudo no telemóvel (PWA instalada no ecrã principal).
- Até ~3–4 mil linhas de JS no frontend.
- Dados próprios com login, fotos e algumas integrações externas (IA, pesquisa web, APIs pagas) com chaves secretas.
- Um programador (ou um agente como o Claude Code) a mexer, com publicação por `git push`.

**Não serve (muda de arquitetura) quando:**
- Há muitos utilizadores com permissões diferentes, ou equipas: aí vale a pena um framework (React/Vite) com tipos e componentes.
- O JS passa as ~4 mil linhas: a ordem dos scripts e o âmbito global começam a pesar → migrar para módulos ES (`import`/`export`) ou para Vite.
- Precisas de SEO, páginas públicas indexáveis ou renderização no servidor.

---

## 2. Visão geral

```
 Telemóvel (PWA)                     Vercel (estático)          Supabase
┌──────────────────┐   HTTPS   ┌───────────────────┐
│ index.html       │◀──────────│ index.html, css/, │
│ css/app.css      │           │ js/, icons/       │
│ js/*.js          │           └───────────────────┘
│ config.js (anon) │──────── supabase-js ──────────────▶ Auth (email+password)
│                  │                                    ▶ Postgres + RLS (dados do próprio)
│                  │                                    ▶ Storage privado (fotos, URLs assinadas)
│                  │── functions.invoke(JWT) ─────────▶ Edge Function (Deno)
└──────────────────┘                                        │  segredos: chaves IA / APIs
                                                            ▼
                                              APIs externas (IA, SerpApi, lojas…)
                     pg_cron ─ net.http_post + token do Vault ─▶ mesma Edge Function (tarefas diárias)
```

Princípios:
1. **Sem build.** HTML + CSS + JS clássico. Publicar = `git push`. Não há `node_modules` no frontend.
2. **O browser só tem a chave pública (anon).** A segurança está no RLS do Postgres.
3. **Tudo o que precisa de segredo passa pela Edge Function**, que valida o utilizador.
4. **Lógica pura separada da rede**, em ficheiros testáveis sem internet.
5. **Um `CLAUDE.md` vivo no repo**: arquitetura, decisões, pendentes. Atualizado a cada mudança.

---

## 3. Estrutura de pastas

```
minha-app/
├── index.html              # só a casca: <head>, #root e os <script> por ordem
├── config.js               # URL Supabase + anon key (pública por desenho)
├── manifest.webmanifest    # PWA
├── icons/                  # icone.svg, 180, 192, 512 (maskable)
├── css/app.css             # todo o CSS (variáveis para tema claro/escuro)
├── js/                     # scripts clássicos, ORDEM IMPORTA (ver §4.1)
│   ├── estado.js           # tipos, modelo (W), estado local (S)
│   ├── nuvem.js            # Supabase: sessão, linhas↔objetos, load/save, login, utilitários (esc, eur), estado UI (U)
│   ├── servicos.js         # regras de negócio e cálculos
│   ├── <dominio>.js        # um ficheiro por área funcional (mapa, alertas, …)
│   ├── vistas.js           # páginas: cabeçalho, início, listas, VISTAS, ficha
│   ├── ficha.js            # formulário de detalhe + chamadas à Edge Function
│   └── app.js              # render, navegação/histórico, eventos, arranque — SEMPRE o último
├── supabase/
│   ├── schema.sql          # esquema completo e idempotente (tabelas, RLS, storage, cron)
│   └── functions/<nome>/
│       ├── index.ts        # HTTP: autenticação, despacho por "acao", chamadas externas
│       └── <logica>.ts     # lógica pura (sem rede), testável com node
├── docs/                   # notas, esta arquitetura
└── CLAUDE.md               # contexto para continuar o trabalho (ver §11)
```

---

## 4. Frontend

### 4.1 Scripts clássicos partilhados (sem módulos)

`index.html`:

```html
<link rel="stylesheet" href="css/app.css">
…
<div id="root"></div>
<script src="config.js"></script>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"></script>
<script src="js/estado.js"></script>
<script src="js/nuvem.js"></script>
<script src="js/servicos.js"></script>
<script src="js/vistas.js"></script>
<script src="js/ficha.js"></script>
<script src="js/app.js"></script>
```

Regras:
- Todos os ficheiros partilham o âmbito global (`const`/`let`/`function` de topo são visíveis entre scripts).
- **Código que corre ao carregar** só pode usar o que já foi carregado antes. Arranque (`render()`, listeners, sessão) fica no fim de `app.js`.
- Funções chamadas só em runtime (cliques, render) podem estar em qualquer ficheiro.
- **Não usar nomes globais que existam em `window`** (`top`, `name`, `status`, `open`, `close`, `print`, `history`, `location`…). Verificar com: `ids.filter(n => n in window)` no browser.
- Cada ficheiro começa com um comentário de uma linha a dizer o que tem.
- Fixar a versão do supabase-js no URL do CDN.

### 4.2 Estado

Dois objetos globais:
- `S`: **dados** (ex.: `S.itens`). É o que se guarda.
- `U`: **estado da interface** (vista atual, filtros, ficha aberta `U.draft`, avisos, lotes em curso). Nunca se guarda.

Modelo com valores por omissão:

```js
const W = o => Object.assign({ id: uid(), nome: '', qtd: 1, preco: '', /* … */ }, o);
```

Conversão entre as colunas da base de dados e o objeto da app, num só sítio:

```js
const nul = v => v === '' || v == null ? null : v;
const toRow   = v => ({ id: v.id, nome: v.nome, preco: nul(v.preco), /* snake_case */ });
const fromRow = r => W({ id: r.id, nome: r.nome, preco: r.preco ?? '', /* camel/curto */ });
```

### 4.3 Render por strings

- `render()` reconstrói `#root.innerHTML` a partir de `S` e `U`. Sem virtual DOM, sem framework.
- **Tudo o que vem do utilizador ou de fora passa por `esc()`**:
  ```js
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  ```
- Funções de vista pequenas que devolvem strings: `vTop()`, `vInicio()`, `linha(item)`, `cabV(titulo, sub)`, `vSheet()`.
- Vistas internas num objeto: `const VISTAS = { regioes(){…}, alertas(){…} }`.
- Guardar o foco do input ativo antes do render e repô-lo depois (pesquisa enquanto se escreve).

### 4.4 Eventos delegados

Um só listener de `click`, um de `change` e um de `keydown` no `#root`:

```js
root.addEventListener('click', e => {
  const t = e.target.closest('button,[data-act],[data-vista],[data-open]'); if (!t) return;
  const d = t.dataset, a = d.act;
  if (d.vista !== undefined) { U.vista = d.vista; return render(); }
  if (d.open)               { abrirFicha(d.open); return; }
  if (a === 'guardar')      { commit(); U.draft = null; return render(); }
  // …
});
root.addEventListener('change', e => { const t = e.target; if (t.dataset.d && U.draft) U.draft[t.dataset.d] = t.value; });
```

Os campos de formulário usam `data-d="<campo>"`: o handler de `change` escreve diretamente em `U.draft`.

### 4.5 Navegação com "voltar" a sério

- **Início** = única página com cabeçalho (números, sino de alertas), pesquisa e cartões.
- **Páginas internas** = barra fixa no topo com ‹ e título (`cabV`), sem o cabeçalho.
- O histórico do browser acompanha o estado, para o botão "voltar" do telemóvel funcionar:

```js
let VOLTANDO = false;
const chavePag = () => emInicio() ? null : (U.vista || 'todos');
function syncHist(){                       // chamado no fim de render()
  if (VOLTANDO) return;
  const st = history.state || {}, v = chavePag();
  const recuar = f => { VOLTANDO = true; setTimeout(() => VOLTANDO = false, 800); f(); };
  if (!U.draft && st.sheet) { recuar(() => history.back()); return; }          // ficha fechou por botão
  if (!st.sheet && (st.v || null) !== v) {
    if (v) history.pushState({ v, d: (st.d || 0) + 1 }, '', '#' + v);
    else if (st.d > 0) { recuar(() => history.go(-st.d)); return; }            // voltou ao início
    else history.replaceState({ v: null, d: 0 }, '', location.pathname);
  }
  const s2 = history.state || {};
  if (U.draft && !s2.sheet) history.pushState({ v, d: (s2.d || 0) + 1, sheet: true }, '', location.hash || location.pathname);
}
addEventListener('popstate', e => {
  VOLTANDO = false; const st = e.state || { v: null, d: 0 };
  if (!st.sheet && U.draft) U.draft = null;                                    // voltar fecha a ficha
  if (!st.sheet && chavePag() !== (st.v || null)) U.vista = st.v || null;
  render(); if (!st.sheet) scrollTo({ top: 0 });
});
history.replaceState({ v: null, d: 0 }, '', location.pathname);
```

### 4.6 PWA, tema e telemóvel

- `manifest.webmanifest` com `display: standalone`, ícones 192/512 (um `maskable`), `apple-touch-icon` 180.
- Sem service worker (evita caches presas). Depois de publicar, **fechar e reabrir a PWA** para carregar a versão nova.
- Tema: variáveis CSS (`--bg`, `--ink`, `--panel`, `--rule`, `--mute`, cor de marca) + `[data-theme=dark]`. Um script inline no `<head>` aplica o tema guardado em `localStorage` antes do primeiro desenho (evita o flash).
- Menu de baixo no telemóvel (≤760px), alvos de toque ≥44px, `env(safe-area-inset-*)`.
- Câmara: `<input type="file" accept="image/*" capture="environment">`. O `.click()` tem de acontecer **no mesmo toque** do utilizador, senão o telemóvel bloqueia.
- Reduzir fotos no browser antes de enviar (`createImageBitmap` + canvas, ~1600px, JPEG).

### 4.7 Modo local (opcional)

Com `config.js` vazio, a app funciona só com `localStorage`. Útil para demonstrar e testar sem Supabase:

```js
const CFG = window.APP_CONFIG || {};
const CLOUD = !!(CFG.url && CFG.anonKey && window.supabase && window.supabase.createClient);
```

---

## 5. Dados: Supabase

### 5.1 Tabelas com dono e RLS (molde)

```sql
create table if not exists public.itens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome        text not null default '',
  qtd         int  not null default 0 check (qtd >= 0),
  preco       numeric(10,2) check (preco >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists itens_user on public.itens(user_id);
alter table public.itens enable row level security;
drop policy if exists "itens do próprio" on public.itens;
create policy "itens do próprio" on public.itens
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
```

- `user_id default auth.uid()`: o cliente nunca envia o dono.
- `(select auth.uid())` em vez de `auth.uid()`: avaliado uma vez por consulta (mais rápido).
- Restrições `check` na base de dados (não confiar só no formulário).
- Colunas novas **sempre com `add column if not exists`**, e o SQL acrescentado ao fim de `schema.sql`. O ficheiro tem de poder correr do zero, várias vezes.
- Tabelas escritas só por triggers (ex.: histórico de preços): RLS só com `select`.

### 5.2 Storage

- Bucket **privado**, caminho `<user_id>/<item_id>.jpg`, uma política por operação:
  ```sql
  create policy "fotos: ler as próprias" on storage.objects for select to authenticated
    using (bucket_id = 'fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);
  -- igual para insert (with check), update e delete
  ```
- Mostrar com URLs assinadas (`createSignedUrls`, em lote).

### 5.3 Autenticação

- Email + palavra-passe. **Registos desligados** no painel (app de um só utilizador).
- Recuperação de palavra-passe via `onAuthStateChange('PASSWORD_RECOVERY')`.
- Ativar "leaked password protection" no painel Auth.

### 5.4 Carregar e gravar

- Carregar tudo no arranque (`select('*, filhos(*)')`): com centenas de registos chega e simplifica tudo.
- Gravar por registo (`upsert(toRow(v))`) logo a seguir a cada alteração, com mensagem de estado ("Sincronizado", "A guardar…", erro).

---

## 6. Edge Function (o único sítio com segredos)

### 6.1 Esqueleto

```ts
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { regraPura } from "./logica.ts";

const ORIGENS = (Deno.env.get("ORIGENS") || "https://minha-app.vercel.app,http://localhost:8000").split(",");
const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  return { "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
           "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
           "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin" };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

// Chaves coladas no painel trazem espaços, mudanças de linha ou aspas a mais.
const segredo = (n: string) => (Deno.env.get(n) || "").trim().replace(/^["'](.*)["']$/, "$1").trim();

// O gateway (verify_jwt) também aceita a anon key: exigir um utilizador real.
async function utilizador(req: Request) {
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return null;
  const r = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user",
    { headers: { Authorization: auth, apikey: Deno.env.get("SUPABASE_ANON_KEY") || "" } });
  const u = r.ok ? await r.json().catch(() => null) : null;
  return u?.id && u.role === "authenticated" ? u.id : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  try {
    if (req.headers.get("x-cron-token")) { /* §7 */ }
    if (!(await utilizador(req))) return json(req, { erro: "Sessão inválida." }, 401);
    const b = await req.json();
    if (b.acao === "x") return json(req, await fazerX(b));
    return json(req, { erro: "Ação desconhecida." }, 400);
  } catch (e) {
    console.error(e);
    return json(req, { erro: String((e as Error).message || e) }, 500);
  }
});
```

### 6.2 Do lado da app

```js
async function chamar(body){
  const { data, error } = await sb.functions.invoke('minha-funcao', { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); if (j?.erro) m = j.erro } catch(e){} throw new Error(m) }
  if (data?.erro) throw new Error(data.erro);
  return data;
}
```

### 6.3 Regras que pouparam dores de cabeça

- **Uma função, várias ações** (`acao`): um só deploy e um só sítio de autenticação.
- **Lógica pura noutro ficheiro** (`logica.ts`): filtros, médias, leitura de HTML, correspondência de nomes. Testa-se com `node` sem rede.
- **Vários fornecedores de IA com recurso**: tenta o primeiro com chave; se falhar (quota, 429, 5xx) passa ao seguinte e devolve a lista do que falhou.
- **Nunca confiar num número dito por uma IA sem o validar**: o número tem de aparecer no texto da fonte, e tem de haver fonte citada. Sem isso, guarda-se como "não encontrado" (exemplo real: a IA deu 59,90 € para um preço que era 39 €).
- **Dados externos são ruidosos**: excluir em vez de adivinhar (moeda diferente, formato diferente, ano em falta), guardar o motivo de cada exclusão e mostrá-lo na app.
- **O valor posto à mão ganha sempre** ao calculado ou pesquisado. A app mostra os dois e deixa voltar ao automático.
- `console.log(JSON.stringify({ acao, ms, … }))` por chamada: os logs da função servem de telemetria.
- Logs e respostas **sem segredos nem dados pessoais**.

---

## 7. Tarefas agendadas (pg_cron + Vault)

Sem servidor próprio: o Postgres chama a Edge Function.

```sql
-- Código secreto no Vault (gerado uma vez)
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'minha_app_cron', 'Código das tarefas automáticas')
where not exists (select 1 from vault.secrets where name = 'minha_app_cron');

-- A função valida o código sem o conhecer: pergunta à BD (só service_role pode)
create or replace function public.cron_token_ok(t text) returns boolean
language sql security definer set search_path = '' stable as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'minha_app_cron' and decrypted_secret = t);
$$;
revoke execute on function public.cron_token_ok(text) from public, anon, authenticated;
grant execute on function public.cron_token_ok(text) to service_role;

-- Agendamento (substituir <PROJETO> e <ANON_KEY>)
select cron.schedule('minha-app-diaria', '17 4 * * *', $$
  select net.http_post(url := 'https://<PROJETO>.supabase.co/functions/v1/minha-funcao',
    headers := jsonb_build_object('content-type','application/json','authorization','Bearer <ANON_KEY>',
      'x-cron-token',(select decrypted_secret from vault.decrypted_secrets where name='minha_app_cron')),
    body := '{"acao":"atualizar"}'::jsonb, timeout_milliseconds := 150000); $$);
```

Na função, o ramo do cron usa a `SUPABASE_SERVICE_ROLE_KEY` (só existe no servidor) para ler e escrever via REST.

Boas práticas:
- **Lotes pequenos** (ex.: 5 itens por execução), por causa do limite de tempo da função (~150 s no plano gratuito).
- **Guarda de quota**: antes de gastar chamadas pagas, consultar o saldo e parar quando restar uma reserva (ex.: 10) para uso manual.
- **Um corpo `{"acao": …, "ids": […]}`** permite correr tarefas à mão a partir do SQL Editor (útil para reprocessar depois de mudar regras). A resposta lê-se em `net._http_response`.
- Minuto "esquisito" (ex.: 04:17) para não coincidir com toda a gente à hora certa.

---

## 8. Publicação

| O quê | Como |
|---|---|
| Frontend | `git push origin main` → Vercel publica (projeto estático, sem build). Confirmar no estado do commit (`gh api repos/<owner>/<repo>/commits/<sha>/statuses`). |
| Edge Function | `supabase functions deploy <nome>` ou o conector Supabase (`deploy_edge_function`). **O deploy substitui todos os ficheiros**: enviar sempre todos os `.ts` da função. |
| Base de dados | Migração (`apply_migration` / SQL Editor) **e** o mesmo SQL acrescentado a `schema.sql`. |
| Segredos | Painel Supabase → Edge Functions → Secrets. Nunca no repo, nunca no `config.js`. |

Plano gratuito da Supabase: projetos parados ~1 semana são pausados. Uma app usada com frequência, ou um ping externo, evita isso.

---

## 9. Testes sem rede

1. **Sintaxe do frontend:** `for f in js/*.js; do node --check $f; done`
2. **Lógica pura da função:** `node --experimental-strip-types teste.mjs`, a importar `logica.ts` diretamente. Para importar `index.ts`, simular o `Deno`:
   ```js
   globalThis.Deno = { env: { get: () => '' }, serve: () => {} };
   await import('./index.ts');   // (tirar antes a linha `import "jsr:…"`)
   ```
3. **Interface com Playwright + Chrome**, a servir os ficheiros do repo e um **mock do supabase-js** no lugar do CDN:
   ```js
   // mock.js — substitui window.supabase
   (function(){
     const DADOS = [ /* linhas de exemplo */ ];
     window.__calls = [];
     const q = data => { const p = Promise.resolve({ data, error: null });
       const o = { select(){return o}, order(){return o}, eq(){return o}, single(){return o},
         upsert(r){ __calls.push(['upsert', r]); return o }, insert(r){ __calls.push(['insert', r]); return q(r) },
         delete(){ __calls.push(['delete']); return o }, then:(a,b)=>p.then(a,b) }; return o; };
     window.supabase = { createClient(){ return {
       auth: { onAuthStateChange(cb){ setTimeout(() => cb('SIGNED_IN', { user: { id: 'u', email: 'eu@x.pt' } }), 0);
               return { data: { subscription: { unsubscribe(){} } } } }, signOut(){} },
       from(t){ return q(t === 'itens' ? DADOS : []) },
       storage: { from(){ return { createSignedUrls: async () => ({ data: [] }), upload: async () => ({}) } } },
       functions: { invoke: async (n, { body }) => { __calls.push(['fn', body]); return { data: {} } } }
     } } };
   })();
   ```
   ```python
   async def route(r):
       u = r.request.url
       if 'supabase-js' in u: return await r.fulfill(path='mock.js', content_type='application/javascript')
       if u.startswith('http://app/'): return await r.fulfill(path=os.path.join(REPO, u[11:].split('?')[0].split('#')[0] or 'index.html'))
       await r.fulfill(status=404, body='')
   await page.route('**/*', route); await page.goto('http://app/index.html')
   ```
   Verificar: erros de página (`pageerror` deve ficar vazio), texto visível, chamadas registadas em `window.__calls`, capturas em 400px (telemóvel) e 1200px, tema claro e escuro, e o "voltar" (`page.go_back()`).

Cada funcionalidade nova leva o seu pequeno script de teste, e os anteriores voltam a correr (regressão).

---

## 10. Convenções

- Interface, comentários e commits em **português de Portugal**.
- Commits pequenos, um tema cada, com mensagem que explica o porquê.
- Nomes de campos curtos no objeto da app (`pmed`, `pman`), nomes claros na base de dados (`preco_medio`, `preco_manual`); a tradução vive só em `toRow`/`fromRow`.
- Todo o texto externo passa por `esc()`; links externos com `target="_blank" rel="noopener noreferrer"`.
- Valores monetários com `toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' })`.
- Nada de dados de exemplo misturados com dados reais (marca `ex: true` se existirem).

---

## 11. `CLAUDE.md` (o que deve ter)

É o que permite a outra sessão, ou outra pessoa, continuar sem perguntar. Secções:

1. **O que é** a app, para quem, língua, tom das respostas.
2. **Produção:** URL, repo, branch, projeto Supabase (id, região, plano).
3. **Arquitetura:** tabela de ficheiros, ordem dos scripts, tabelas e colunas com o significado, ações da Edge Function, cron, segredos (só os nomes).
4. **App:** cada vista e funcionalidade numa linha, com o nome da função/estado principal.
5. **Como trabalhar aqui:** comandos de commit/push, deploy da função, migrações, testes.
6. **Pendentes / ideias / decisões:** o que ficou por fazer e porquê se escolheu cada caminho (ex.: "ofertas sem ano não contam desde dez. 2026, porque…").

Atualiza-se **no mesmo commit** da mudança.

---

## 12. Armadilhas aprendidas

- **Ordem dos scripts / nomes globais:** um `const` global com nome de propriedade do `window` rebenta a app sem erro óbvio. Verificar sempre depois de acrescentar globais.
- **Âmbito por blocos:** não embrulhar o código em `{ … }` (fica tudo local e os outros scripts deixam de o ver).
- **Histórico do browser:** sem a guarda `VOLTANDO`, o `history.back()` dentro do `render` cria ciclos.
- **Deploy da função apaga ficheiros** que não forem enviados.
- **Operações destrutivas no SQL** (update/delete em massa) podem pedir confirmação ao utilizador no conector: fazê-las numa chamada separada e dizer o que vão mudar.
- **Pesquisas pagas (SerpApi):** contar a quota antes de lotes; com centenas de itens, o primeiro mês esgota o plano gratuito.
- **Dados de terceiros:** comparadores de preços e agregadores parecem lojas mas não são; manter uma lista de exclusões (`NAO_LOJAS`).
- **"Funcionou no simulador" ≠ "funciona no telemóvel":** a câmara, a PWA instalada e a cache só se confirmam no aparelho.

---

## 13. Checklist para um projeto novo

1. Criar o repo com a estrutura do §3 (copiar `index.html`, `css/app.css` base, `js/estado.js`, `js/nuvem.js`, `js/vistas.js`, `js/app.js` deste projeto e esvaziar o domínio).
2. Criar o projeto Supabase (região UE) → desligar registos → criar o utilizador.
3. Escrever `supabase/schema.sql` com as tabelas no molde do §5.1 e correr.
4. Criar o bucket privado e as políticas, se houver fotos.
5. Preencher `config.js` (URL + anon key).
6. Ligar o repo à Vercel (projeto estático, sem comando de build).
7. Se houver segredos: criar a Edge Function (§6), os secrets e testar uma ação.
8. Se houver tarefas diárias: Vault + `cron_token_ok` + `cron.schedule` (§7).
9. Manifest e ícones → instalar no telemóvel.
10. Escrever o `CLAUDE.md` (§11) e o primeiro teste de UI (§9).
