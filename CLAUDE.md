# Gastos — contexto para continuar o trabalho

App **pessoal** do Pedro (Ordep) para ver despesas e créditos da conta Millennium BCP por categoria, no telemóvel. Os dados vêm dos alertas por email (Gmail). Fala-se em **português de Portugal**; o Pedro quer respostas diretas, que lhe questionem as ideias e apontem falhas, sem validações desnecessárias.

- Produção: https://gastos-rho-three.vercel.app (Vercel, projeto estático, sem build; push para `main` publica). Supabase Auth: Site URL e Redirect URLs têm de apontar para este domínio, senão os links de recuperação vão para localhost:3000.
- Repo: `pemanico/gastos` (privado, branch `main`)
- Supabase: projeto `gburtomzkjdnozatmjds` (eu-west-3, plano gratuito). Mesma org que a Garrafeira (`wybudgeuubkfjvotdhoi`).
- Utilizador único: registos desligados; o utilizador cria-se no painel (Authentication → Add user). `ingest_dono` só aceita emails se houver exatamente 1 utilizador.
- Arquitetura copiada da Garrafeira: `docs/ARQUITETURA.md`.

## Fluxo dos dados
Gmail → **Google Apps Script** na conta do Pedro (de hora a hora; `apps-script/Codigo.gs`) → POST para a Edge Function `gastos` com `x-ingest-token` → emails em bruto em `emails` + movimentos em `movimentos` → app.
- **Extrato Combinado** (PDF mensal de banco@millenniumbcp.pt, sem password, chega ~dia 2 do mês seguinte): o Apps Script (`enviarExtratos_`, dentro de `sincronizar`) envia cada um uma vez em base64 (ids enviados nas propriedades do script; só os recebidos depois de 15/12/2026, porque o Pedro só quer dados desde dezembro). A função tira o texto com `npm:unpdf` (`extrato.ts`), lê-o com `lerExtrato` (`logica.ts`) e grava em `extratos` (com os pedaços de texto, para reprocessar sem o PDF) e em `movimentos` (`origem` extrato, `extrato_id`, id fixo por hash). Só grava movimentos se o saldo bater linha a linha e do inicial ao final. Depois `juntar()` marca como `duplicado` os alertas que o extrato já tem e como `cancelado` os débitos diretos previstos que não aparecem. Um mês com extrato verificado aparece como "Fechado com o Extrato Combinado"; sem ele, "Provisório".
- Porquê Apps Script e não OAuth na função: um refresh token do Gmail guardado na Supabase lê o Gmail todo se vazar; o código do Apps Script só deixa injetar movimentos. E não há projeto GCP nem renovação de tokens.
- A app mostra o código do Apps Script já preenchido (Conta → Ligar o Gmail): lê `apps-script/Codigo.gs` do próprio site e troca `__URL__`, `__ANON__` e `__CODIGO__` (RPC `ingest_token`, só para o dono).
- O Apps Script envia sempre um pedido, mesmo sem emails: cada pedido grava uma linha em `sincronizacoes`, e a app avisa se a última tiver mais de 36 h. Este tráfego também evita que a Supabase gratuita pause o projeto.
- `importarHistorico()` no Apps Script: envia tudo (desde ~2010) em blocos de 300 conversas, agendando-se a si próprio.

## Arquitetura
| Peça | O quê |
|---|---|
| `index.html` | Casca: head, `#root`, scripts por ordem. supabase-js 2.45.4 UMD (jsdelivr). PWA sem service worker. |
| `css/app.css` | Todo o CSS; tema claro/escuro (`light-dark`, `[data-theme]`, `localStorage` `gastos-tema`). |
| `js/*.js` | Scripts clássicos, âmbito global, **a ordem importa**: `estado` (utilitários, `M`, `S`, `U`) → `nuvem` (Supabase, `toRow`/`fromRow`, `carregar`, `chamar`, `reprocessar`, login, `demo()`) → `servicos` (`conta`, `cobrado`, `previstoFuturo`, `resumo`, `regraDe`, `guardarMov`) → `vistas` (`vInicio`, `vTop`, `linha`, `VISTAS`, `vNav`, tema) → `ficha` (`vSheet`, categoria, `gerarScript`, `exportarCSV`) → `app` (render, histórico, eventos, sessão — último). |
| `config.js` | URL + anon key. Vazio = modo de demonstração com dados inventados. |
| `supabase/schema.sql` | Esquema completo e idempotente. |
| `supabase/functions/gastos/` | `index.ts` (HTTP, ingestão, extratos, junção, `reprocessar`), `logica.ts` (parser dos alertas, `lerExtrato`, `juntar`, regras; lógica pura), `extrato.ts` (PDF → pedaços com `npm:unpdf@3.0.0`). |
| `apps-script/Codigo.gs` | Script do Gmail (modelo com marcadores). |

### Base de dados (RLS "do próprio" em tudo)
- `categorias`: nome, `grupo` (`despesa` | `credito` | `fora` = fora dos totais, ex.: transferência interna), cor, ordem. Semeadas pelo trigger `semear_utilizador` em `auth.users` (função `semear`).
- `regras`: `campo` (contraparte | descritivo | iban | qualquer), `operador` (contem | termina | igual), `padrao`, `sinal`, `min`/`max` (valor absoluto), `prioridade` (menor ganha), `categoria_id`. Sem acentos e sem maiúsculas na comparação. Regras iniciais: IBANs das contas próprias (fins `6432305` e `4396194`) → Transferência interna; Gold Energy/EDP, DIGI/MEO, Solinca, Sindicato, comissões.
- `emails`: em bruto, escritos só pela função (RLS só select). `tipo`: credito_transf, transf_enviada, transf_agendada, debito_direto, saldo, antigo, mbway, ignorado, desconhecido. O corpo dos alertas do banco é guardado sem o aviso legal.
- `movimentos`: `montante` com sinal (negativo = despesa), `estado` (efetivo | previsto | cancelado | duplicado), `categoria_manual` (a categoria posta à mão ganha sempre às regras), `gmail_id` (único; nulo nos postos à mão), `origem` (millennium | mbway | manual | csv).
- `sincronizacoes`: uma linha por pedido do Apps Script.
- `extratos`: um por email (gmail_id), período `de`/`ate`, saldos, `verificado`, `erros`, `pedacos` (jsonb). RLS só select. `movimentos.extrato_id` com `on delete cascade`.
- `semear_extrato(u)`: categoria Levantamentos + regras para os descritivos do extrato (pe de meia → interna, vencimento → salário, comissões/imposto do selo, lev atm, Via Verde/Brisa/combustível, supermercados). A regra com o nome do Pedro (→ interna) existe só na base de dados, não no repo.
- Vault `gastos_ingest`: código do Apps Script. `ingest_dono(t)` (só service_role) valida-o e devolve o utilizador; `ingest_token()` mostra-o ao dono.

### Regras de negócio
- Aviso de débito direto = **previsto** na data de cobrança. O banco não manda alerta da cobrança: depois da data conta como cobrado ("cobrança presumida"), a não ser que se marque "Não foi cobrado" (`cancelado`).
- Categoria do grupo `fora`, `cancelado` e `duplicado` não contam nos totais.
- Reprocessar (`acao: reprocessar`) volta a ler todos os `emails` com o parser e as regras atuais; mantém categoria manual, `cancelado`/`duplicado` e nota.
- "Aplicar a movimentos parecidos" cria uma regra (prioridade 40) pela contraparte (sem "S.A") ou pelo fim do IBAN e reprocessa.

### Edge Function `gastos` (verify_jwt = true; o Apps Script manda a anon key + `x-ingest-token`)
- Com `x-ingest-token`: `{ emails: [{ id, de, assunto, data, corpo }], origem }` (até 200) → grava e devolve `{ recebidos, novos, movimentos, tipos }`.
- Com sessão: `{ acao: "reprocessar" }`.
- `ORIGENS` (secret opcional) para CORS; por omissão aceita `https://gastos*.vercel.app` e localhost:8000.

## Como trabalhar aqui
- Commits: `git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit` com os trailers pedidos na sessão; push `git -c push.negotiate=true push origin main`.
- Deploy da função pelo conector Supabase (`deploy_edge_function`, nome `gastos`, entrypoint `index.ts`, verify_jwt true) **com os 3 ficheiros** (index.ts, logica.ts, extrato.ts).
- Migrações pelo conector (`apply_migration`) e o mesmo SQL em `supabase/schema.sql`. O conector pede confirmação ao Pedro quando há `drop`.
- Testes sem rede: `node --experimental-strip-types testes/logica.test.mjs` (parser com amostras reais anonimizadas); `for f in js/*.js; do node --check $f; done`; UI: `NODE_PATH=$(npm root -g) node testes/ui.test.mjs` (Playwright + Chrome, mock do supabase-js em `testes/mock-supabase.js`, capturas em /tmp/gastos-capturas).
- O container das sessões Claude não chega a `*.supabase.co` por HTTP: testar a função a partir da base de dados (`net.http_post`) ou pelos logs.

## Pendentes / decisões
- Layout do extrato (pdf.js): descritivo ~1 pt acima da linha da data `MM.DD MM.DD` (x 56,7); DEBITO x 330–415, CREDITO 415–500, SALDO ≥500; milhares num pedaço à parte; saldo negativo termina em " -"; a 1.ª conta (cabeçalho `CONTA:`) é a à ordem, a secção `N. <conta>` muda de conta (a Apparte é ignorada). O teste usa pedaços inventados; o extrato real de novembro deu 90 movimentos com saldo certo.
- **Cobertura**: desde 2022 o Millennium não manda alertas de compras com cartão nem levantamentos. Alertas de cartão ativados a 10/12/2026; formato ainda desconhecido. Quando chegar um, aparece em "Emails não percebidos": acrescentar o padrão em `logica.ts` + teste, publicar a função e reprocessar. O Extrato Combinado cobre o cartão no fecho do mês; os alertas de cartão só fazem falta para ver o mês corrente.
- MB WAY: só se viu `operationType` 101 (transferência enviada). Falta confirmar recebidas, compras e se o banco manda também um alerta da mesma operação (se mandar, marcar um como duplicado; dedupe automático por fazer).
- Créditos de transferência não dizem quem pagou: salário vs. reembolso só com regra por valor (ex.: crédito ≥ 1.500 € → Salário).
- Ativar "leaked password protection" na Auth.
- banco@millenniumbcp.pt "Documentos em formato digital" traz PDFs "Nota de Lançamento" (irregulares, duplicam MB WAY). Hoje são ignorados (assunto sem "ALERTA"); se um dia forem lidos, deduplicar por valor e data.
- O MB WAY de teste (1 €) não gerou alerta do banco: para já não há duplicação MB WAY ↔ alertas.
