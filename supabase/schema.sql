-- Gastos — esquema completo e idempotente (pode correr do zero, várias vezes).
-- Tabelas: categorias, regras, emails (em bruto, vindos do Gmail), movimentos. RLS: cada utilizador só vê o que é seu.
-- Colunas novas: acrescentar no fim com "add column if not exists".

create extension if not exists pgcrypto with schema extensions;

/* ---------- Categorias ---------- */
create table if not exists public.categorias (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  nome        text not null check (length(trim(nome)) > 0),
  grupo       text not null check (grupo in ('despesa','credito','fora')),
  cor         text not null default '#8a8a8a',
  ordem       int  not null default 100,
  created_at  timestamptz not null default now(),
  unique (user_id, nome)
);
alter table public.categorias enable row level security;
drop policy if exists "categorias do próprio" on public.categorias;
create policy "categorias do próprio" on public.categorias for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

/* ---------- Regras de categorização (a primeira por prioridade ganha; a categoria posta à mão ganha sempre) ---------- */
create table if not exists public.regras (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  campo        text not null default 'contraparte' check (campo in ('contraparte','descritivo','iban','qualquer')),
  operador     text not null default 'contem' check (operador in ('contem','termina','igual')),
  padrao       text not null default '',
  sinal        text check (sinal in ('debito','credito')),
  min          numeric(12,2) check (min >= 0),
  max          numeric(12,2) check (max >= 0),
  prioridade   int  not null default 100,
  categoria_id uuid not null references public.categorias(id) on delete cascade,
  created_at   timestamptz not null default now()
);
create index if not exists regras_user on public.regras(user_id);
create index if not exists regras_categoria on public.regras(categoria_id);
alter table public.regras enable row level security;
drop policy if exists "regras do próprio" on public.regras;
create policy "regras do próprio" on public.regras for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

/* ---------- Emails em bruto (escritos só pela Edge Function; a app só lê) ---------- */
create table if not exists public.emails (
  gmail_id      text primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  remetente     text not null default '',
  assunto       text not null default '',
  recebido_em   timestamptz not null,
  corpo         text not null default '',
  tipo          text not null default 'desconhecido',
  motivo        text,
  processado_em timestamptz not null default now()
);
create index if not exists emails_user on public.emails(user_id, recebido_em desc);
alter table public.emails enable row level security;
drop policy if exists "emails do próprio (ler)" on public.emails;
create policy "emails do próprio (ler)" on public.emails for select to authenticated using (user_id = (select auth.uid()));

/* ---------- Movimentos ---------- */
create table if not exists public.movimentos (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  gmail_id         text references public.emails(gmail_id) on delete set null,
  origem           text not null default 'manual' check (origem in ('millennium','mbway','manual','csv')),
  tipo             text not null default 'manual',
  data             date not null,
  montante         numeric(12,2) not null check (montante <> 0),
  estado           text not null default 'efetivo' check (estado in ('efetivo','previsto','cancelado','duplicado')),
  descritivo       text not null default '',
  contraparte      text not null default '',
  iban             text not null default '',
  ref              text not null default '',
  categoria_id     uuid references public.categorias(id) on delete set null,
  categoria_manual boolean not null default false,
  nota             text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index if not exists movimentos_gmail on public.movimentos(gmail_id) where gmail_id is not null;
create index if not exists movimentos_user_data on public.movimentos(user_id, data desc);
create index if not exists movimentos_categoria on public.movimentos(categoria_id);
alter table public.movimentos enable row level security;
drop policy if exists "movimentos do próprio" on public.movimentos;
create policy "movimentos do próprio" on public.movimentos for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create or replace function public.tocar_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists movimentos_updated on public.movimentos;
create trigger movimentos_updated before update on public.movimentos for each row execute function public.tocar_updated_at();

/* ---------- Categorias e regras iniciais (para cada utilizador novo) ---------- */
create or replace function public.semear(u uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c_int uuid; c_casa uuid; c_tel uuid; c_gin uuid; c_quot uuid; c_com uuid;
begin
  if exists (select 1 from public.categorias where user_id = u) then return; end if;
  insert into public.categorias (user_id, nome, grupo, cor, ordem) values
    (u,'Casa e energia','despesa','#c2410c',10),
    (u,'Supermercado','despesa','#15803d',20),
    (u,'Restaurantes e cafés','despesa','#b45309',30),
    (u,'Transportes e combustível','despesa','#1d4ed8',40),
    (u,'Telecomunicações','despesa','#7c3aed',50),
    (u,'Saúde e ginásio','despesa','#0f766e',60),
    (u,'Compras','despesa','#be185d',70),
    (u,'Quotas e associações','despesa','#4d7c0f',80),
    (u,'Transferências para terceiros','despesa','#475569',90),
    (u,'Comissões bancárias','despesa','#9f1239',95),
    (u,'Outras despesas','despesa','#78716c',99),
    (u,'Salário','credito','#047857',10),
    (u,'Transferências recebidas','credito','#0e7490',20),
    (u,'Outros créditos','credito','#65a30d',99),
    (u,'Transferência interna','fora','#a8a29e',10);
  select id into c_int  from public.categorias where user_id=u and nome='Transferência interna';
  select id into c_casa from public.categorias where user_id=u and nome='Casa e energia';
  select id into c_tel  from public.categorias where user_id=u and nome='Telecomunicações';
  select id into c_gin  from public.categorias where user_id=u and nome='Saúde e ginásio';
  select id into c_quot from public.categorias where user_id=u and nome='Quotas e associações';
  select id into c_com  from public.categorias where user_id=u and nome='Comissões bancárias';
  insert into public.regras (user_id, campo, operador, padrao, sinal, prioridade, categoria_id) values
    -- Contas próprias (confirmado pelo utilizador, dez. 2026): fora dos totais.
    (u,'iban','termina','6432305',null,10,c_int),
    (u,'iban','termina','4396194',null,10,c_int),
    (u,'contraparte','contem','gold energy',null,50,c_casa),
    (u,'contraparte','contem','edp',null,50,c_casa),
    (u,'contraparte','contem','digi',null,50,c_tel),
    (u,'contraparte','contem','meo',null,50,c_tel),
    (u,'contraparte','contem','solinca',null,50,c_gin),
    (u,'contraparte','contem','sindicato',null,50,c_quot),
    (u,'descritivo','contem','comissao','debito',50,c_com);
end $$;
revoke execute on function public.semear(uuid) from public, anon, authenticated;

create or replace function public.semear_novo() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.semear(new.id); return new; end $$;
revoke execute on function public.semear_novo() from public, anon, authenticated;
drop trigger if exists semear_utilizador on auth.users;
create trigger semear_utilizador after insert on auth.users for each row execute function public.semear_novo();
select public.semear(id) from auth.users;

/* ---------- Ligação ao Gmail (Apps Script → Edge Function) ---------- */
-- Código secreto no Vault (gerado uma vez). O Apps Script envia-o no cabeçalho x-ingest-token.
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'gastos_ingest', 'Código do Apps Script que envia os emails')
where not exists (select 1 from vault.secrets where name = 'gastos_ingest');

-- A função valida o código sem o conhecer e fica a saber de quem são os emails (app de um só utilizador).
create or replace function public.ingest_dono(t text) returns uuid
language sql security definer set search_path = '' stable as $$
  select case when exists (select 1 from vault.decrypted_secrets where name = 'gastos_ingest' and decrypted_secret = t)
              and (select count(*) from auth.users) = 1
         then (select id from auth.users limit 1) end;
$$;
revoke execute on function public.ingest_dono(text) from public, anon, authenticated;
grant execute on function public.ingest_dono(text) to service_role;

-- O dono vê o código na app (Conta → Ligar o Gmail), para o colar no Apps Script.
create or replace function public.ingest_token() returns text
language sql security definer set search_path = '' stable as $$
  select case when (select auth.uid()) = (select id from auth.users order by created_at limit 1)
         then (select decrypted_secret from vault.decrypted_secrets where name = 'gastos_ingest') end;
$$;
revoke execute on function public.ingest_token() from public, anon;
grant execute on function public.ingest_token() to authenticated;

-- Última sincronização (para o aviso "o Gmail não sincroniza há mais de 36 h").
create table if not exists public.sincronizacoes (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users(id) on delete cascade,
  em        timestamptz not null default now(),
  recebidos int not null default 0,
  novos     int not null default 0,
  origem    text not null default 'apps-script'
);
create index if not exists sinc_user on public.sincronizacoes(user_id, em desc);
alter table public.sincronizacoes enable row level security;
drop policy if exists "sincronizações do próprio (ler)" on public.sincronizacoes;
create policy "sincronizações do próprio (ler)" on public.sincronizacoes for select to authenticated using (user_id = (select auth.uid()));

/* ---------- Extrato Combinado (PDF mensal) ---------- */
-- Um extrato por email. Os pedaços de texto do PDF ficam guardados para se poder voltar a ler sem o PDF.
create table if not exists public.extratos (
  gmail_id      text primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  recebido_em   timestamptz not null,
  nome          text not null default '',
  conta         text not null default '',
  de            date,
  ate           date,
  saldo_ini     numeric(12,2),
  saldo_fim     numeric(12,2),
  n             int not null default 0,
  verificado    boolean not null default false,
  erros         jsonb not null default '[]',
  pedacos       jsonb not null default '[]',
  processado_em timestamptz not null default now()
);
create index if not exists extratos_user on public.extratos(user_id, ate desc);
alter table public.extratos enable row level security;
drop policy if exists "extratos do próprio (ler)" on public.extratos;
create policy "extratos do próprio (ler)" on public.extratos for select to authenticated using (user_id = (select auth.uid()));

alter table public.movimentos add column if not exists extrato_id text references public.extratos(gmail_id) on delete cascade;
create index if not exists movimentos_extrato on public.movimentos(extrato_id) where extrato_id is not null;
alter table public.movimentos drop constraint if exists movimentos_origem_check;
alter table public.movimentos add constraint movimentos_origem_check check (origem in ('millennium','mbway','extrato','manual','csv'));

-- Categorias e regras para os descritivos do extrato (também para quem já existe).
create or replace function public.semear_extrato(u uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c_int uuid; c_sal uuid; c_com uuid; c_tra uuid; c_sup uuid; c_din uuid;
begin
  if exists (select 1 from public.regras where user_id = u and padrao = 'pe de meia') then return; end if;
  insert into public.categorias (user_id, nome, grupo, cor, ordem)
    select u, 'Levantamentos', 'despesa', '#57534e', 97
    where not exists (select 1 from public.categorias where user_id = u and nome = 'Levantamentos');
  select id into c_int from public.categorias where user_id=u and nome='Transferência interna';
  select id into c_sal from public.categorias where user_id=u and nome='Salário';
  select id into c_com from public.categorias where user_id=u and nome='Comissões bancárias';
  select id into c_tra from public.categorias where user_id=u and nome='Transportes e combustível';
  select id into c_sup from public.categorias where user_id=u and nome='Supermercado';
  select id into c_din from public.categorias where user_id=u and nome='Levantamentos';
  insert into public.regras (user_id, campo, operador, padrao, sinal, prioridade, categoria_id)
  select u, campo, operador, padrao, sinal, prioridade, cat from (values
    ('descritivo','contem','pe de meia',null::text,10,c_int),
    ('descritivo','contem','vencimento','credito',20,c_sal),
    ('descritivo','contem','com.man','debito',30,c_com),
    ('descritivo','contem','imposto selo','debito',30,c_com),
    ('descritivo','contem','imposto do selo','debito',30,c_com),
    ('descritivo','contem','custo de servico','debito',30,c_com),
    ('descritivo','contem','lev atm','debito',30,c_din),
    ('contraparte','contem','viaverde',null,60,c_tra),
    ('contraparte','contem','brisa',null,60,c_tra),
    ('contraparte','contem','est servico',null,60,c_tra),
    ('contraparte','contem','galp',null,60,c_tra),
    ('contraparte','contem','repsol',null,60,c_tra),
    ('contraparte','contem','continente',null,60,c_sup),
    ('contraparte','contem','pingo doce',null,60,c_sup),
    ('contraparte','contem','lidl',null,60,c_sup),
    ('contraparte','contem','intermarche',null,60,c_sup),
    ('contraparte','contem','mercadona',null,60,c_sup),
    ('contraparte','contem','auchan',null,60,c_sup),
    ('contraparte','contem','minipreco',null,60,c_sup),
    ('contraparte','contem','aldi',null,60,c_sup)
  ) v(campo, operador, padrao, sinal, prioridade, cat) where cat is not null;
end $$;
revoke execute on function public.semear_extrato(uuid) from public, anon, authenticated;
create or replace function public.semear_novo() returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.semear(new.id); perform public.semear_extrato(new.id); return new; end $$;
revoke execute on function public.semear_novo() from public, anon, authenticated;
select public.semear_extrato(id) from auth.users;
