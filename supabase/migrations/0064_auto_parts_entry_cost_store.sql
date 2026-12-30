-- ============================================================
-- 0064_auto_parts_entry_cost_store.sql
-- Read model do CUSTO DE ENTRADA da Autopecas (SD1 x SF1 x SB1).
--
-- TABELA NOVA: NAO estende cost_records (intocada — regra de 10/12/2026).
-- Padrao da 0058: versions com status building/ready/failed + published_at,
-- tabela HEAD singleton com a versao publicada, monthly com version_id,
-- GRANT condicional para portal_app e portal_app_homolog.
-- Guarda de banco: recusa rodar fora de portal_operacoes (igual a 0063).
-- Sem begin/commit: o psql roda o arquivo em uma transacao (padrao do repo).
--
-- CHECK (<> '') em branch_code, aggregate_code e product_code (padrao da 0058):
-- a SD1 tem linhas sem armazem e produto sem vinculo no SB1 pode cair no
-- proprio codigo, mas filial/agregado/produto vazios nunca devem virar indice.
--
-- PERIODO: formato YYYYMM (6 digitos, sem hifen) — mesmo padrao de todas as
-- fontes de periodo do portal:
--   cost_records.period           -> aaaaMMdd reduzido aos 6 primeiros
--   read model 0058 (custos SB9)  -> CHECK period ~ '^[0-9]{4}(0[1-9]|1[0-2])$'
--   read model 0057 (vendas)      -> idem
--   scripts/rebuildSb9Monthly.ts  -> to_char(event_date, 'YYYYMM')
--   get_cost_evolution            -> to_char(current_date, 'YYYYMM')
-- A Etapa 3 vai cruzar este read model com cost_records e com o SB9 —
-- os periodos precisam ser comparaveis direto, sem conversao.
--
-- O motor (autoPartsEntryCost.ts, periodOf -> value.slice(0,7)) devolve
-- 'YYYY-MM'. A conversao para YYYYMM e feita NO REBUILD, antes do insert:
--   const period = row.period.replace('-', '');   // '2025-03' -> '202503'
--
-- NAO APLICAR sem autorizacao do Marco.
-- ============================================================

do $$
begin
  if current_database() <> 'portal_operacoes' then
    raise exception 'Migration 0064 bloqueada: banco corrente e %, esperado portal_operacoes.', current_database();
  end if;
end $$;

create table if not exists public.auto_parts_entry_cost_versions (
  id uuid primary key default gen_random_uuid(),
  status text not null default 'building'
    check (status in ('building', 'ready', 'failed')),
  published_at timestamptz,
  built_at timestamptz,
  sd1_batch_id uuid references public.operational_import_batches (id),
  sf1_batch_id uuid references public.operational_import_batches (id),
  period_start text check (period_start is null or period_start ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  period_end text check (period_end is null or period_end ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  sd1_rows integer not null default 0,
  sf1_matched integer not null default 0,
  sf1_unmatched integer not null default 0,
  without_aggregate integer not null default 0,
  excluded_product_type integer not null default 0,
  excluded_warehouse integer not null default 0,
  accepted_rows integer not null default 0,
  rejected_rows integer not null default 0,
  duplicate_rows integer not null default 0,
  monthly_rows integer not null default 0,
  error_message text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists ix_auto_parts_entry_cost_versions_status
  on public.auto_parts_entry_cost_versions (status, published_at desc);

-- HEAD singleton (padrao da 0058): uma unica linha diz qual versao esta publicada.
create table if not exists public.auto_parts_entry_cost_head (
  singleton boolean primary key default true check (singleton),
  version_id uuid not null references public.auto_parts_entry_cost_versions (id),
  updated_at timestamptz not null default now()
);

create table if not exists public.auto_parts_entry_cost_monthly (
  version_id uuid not null references public.auto_parts_entry_cost_versions (id) on delete cascade,
  branch_code text not null check (branch_code <> ''),
  warehouse_code text not null,
  aggregate_code text not null check (aggregate_code <> ''),
  product_code text not null check (product_code <> ''),
  period text not null check (period ~ '^[0-9]{4}(0[1-9]|1[0-2])$'),
  quantity numeric(18, 6) not null,
  total_value numeric(18, 6) not null,
  weighted_average_cost numeric(18, 6),
  source_row_count integer not null default 0,
  primary key (version_id, branch_code, warehouse_code, aggregate_code, product_code, period)
);

create index if not exists ix_auto_parts_entry_cost_monthly_period
  on public.auto_parts_entry_cost_monthly (version_id, period);

create index if not exists ix_auto_parts_entry_cost_monthly_agg
  on public.auto_parts_entry_cost_monthly (version_id, branch_code, aggregate_code, period);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'portal_app') then
    grant select, insert, update, delete on public.auto_parts_entry_cost_versions to portal_app;
    grant select, insert, update, delete on public.auto_parts_entry_cost_head to portal_app;
    grant select, insert, update, delete on public.auto_parts_entry_cost_monthly to portal_app;
  end if;
  if exists (select 1 from pg_roles where rolname = 'portal_app_homolog') then
    grant select, insert, update, delete on public.auto_parts_entry_cost_versions to portal_app_homolog;
    grant select, insert, update, delete on public.auto_parts_entry_cost_head to portal_app_homolog;
    grant select, insert, update, delete on public.auto_parts_entry_cost_monthly to portal_app_homolog;
  end if;
end $$;
