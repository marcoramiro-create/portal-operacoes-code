-- ============================================================
-- 0065_auto_parts_entry_cost_cfop_category.sql
-- CFOP nao se descarta (regra de Marco, 30/12/2026):
--   "os dados nao podem ser desprezados. As compras serao tratadas por um
--    indicador e as transferencias por outro. Importacao, se houver, tem que
--    entrar nas compras."
--
-- O QUE MUDA
--   auto_parts_entry_cost_monthly ganha a coluna cfop_category, que entra na
--   chave primaria. O rebuild passa a CLASSIFICAR em vez de DESCARTAR: toda
--   linha da SD1 gera fato mensal, com a categoria ao lado. A leitura filtra
--   por categoria (compra / transferencia / ...), nunca o rebuild.
--
-- POR QUE A CATEGORIA E NAO O CFOP NA CHAVE
--   A metrica e o custo medio ponderado do agregado no mes. Duas compras do
--   mesmo produto (1101 industrializacao + 1102 comercializacao) sao o MESMO
--   preco de aquisicao e devem ser ponderadas juntas: separar por CFOP
--   quebraria o calculo. Ja compra e transferencia tem preco de natureza
--   diferente (transferencia interna nao e preco de mercado) e nao podem ser
--   somadas. A categoria e a granularidade certa; a lista de CFOPs
--   encontrados continua registrada em versions.metadata.cfops_found.
--
-- CATEGORIAS (derivadas do titulo oficial do Anexo II do Convenio SINIEF
-- s/n/1970, IT 2023.002 v2.10, nunca de lista fixa de codigos):
--   COMPRA          compra de mercadoria para industrializacao/producao rural
--                   ou comercializacao, inclusive com substituicao tributaria
--                   e inclusive do exterior (importacao entra em compras;
--                   separar em indicador proprio e evolucao futura)
--   TRANSFERENCIA   entrada por transferencia de outro estabelecimento da
--                   mesma empresa (indicador proprio)
--   DEVOLUCAO       devolucao de venda (mercadoria que volta ao estoque)
--   SIMBOLICO       lancamento de credito ou saldo de ICMS: nao e mercadoria
--   NAO_MERCADORIA  servico, ativo imobilizado, uso e consumo, combustivel,
--                   energia, conserto, consignacao, comodato, encomenda
--   OUTRAS          residual (1949/2949/3949) e o sem CFOP
--
-- COMPATIBILIDADE
--   A coluna entra com DEFAULT 'COMPRA' porque tudo o que esta gravado hoje
--   foi filtrado pela carteira de compras. O proximo rebuild reclassifica
--   linha a linha e o default deixa de ter efeito.
--
-- GUARDA DE BANCO: recusa rodar fora de portal_operacoes (padrao 0063/0064).
-- Sem begin/commit: o psql roda o arquivo em uma transacao (padrao do repo).
-- Sem CREATE INDEX CONCURRENTLY: este arquivo pode rodar dentro de transacao.
--
-- NAO APLICAR sem autorizacao do Marco.
-- ============================================================

do $$
begin
  if current_database() <> 'portal_operacoes' then
    raise exception 'Migration 0065 bloqueada: banco corrente e %, esperado portal_operacoes.', current_database();
  end if;
end $$;

-- 1) A coluna. DEFAULT 'COMPRA' preserva as linhas ja gravadas.
alter table public.auto_parts_entry_cost_monthly
  add column if not exists cfop_category text not null default 'COMPRA';

-- 2) O CHECK das categorias, em passo separado para ser reexecutavel.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'auto_parts_entry_cost_monthly_cfop_category_check'
       and conrelid = 'public.auto_parts_entry_cost_monthly'::regclass
  ) then
    alter table public.auto_parts_entry_cost_monthly
      add constraint auto_parts_entry_cost_monthly_cfop_category_check
      check (cfop_category in ('COMPRA', 'TRANSFERENCIA', 'DEVOLUCAO', 'SIMBOLICO', 'NAO_MERCADORIA', 'OUTRAS'));
  end if;
end $$;

-- 3) A chave primaria passa a incluir a categoria.
--    O nome do indice da PK e o padrao do Postgres para a tabela; trocamos
--    pelo nome explicito para o DROP ser determinista.
do $$
declare
  pk_nome text;
begin
  select conname into pk_nome
    from pg_constraint
   where conrelid = 'public.auto_parts_entry_cost_monthly'::regclass
     and contype = 'p';

  if pk_nome is not null
     and pk_nome <> 'auto_parts_entry_cost_monthly_pkey_v2' then
    execute format('alter table public.auto_parts_entry_cost_monthly drop constraint %I', pk_nome);
  end if;

  if not exists (
    select 1 from pg_constraint
     where conname = 'auto_parts_entry_cost_monthly_pkey_v2'
       and conrelid = 'public.auto_parts_entry_cost_monthly'::regclass
  ) then
    alter table public.auto_parts_entry_cost_monthly
      add constraint auto_parts_entry_cost_monthly_pkey_v2
      primary key (version_id, branch_code, warehouse_code, aggregate_code, product_code, period, cfop_category);
  end if;
end $$;

-- 4) Leitura por categoria: o indicador de compras eh o caminho quente.
create index if not exists ix_auto_parts_entry_cost_monthly_category
  on public.auto_parts_entry_cost_monthly (version_id, cfop_category, branch_code, aggregate_code, period);

-- 5) Contadores por categoria na versao, para o rebuild publicar o retrato
--    de uma vez (sem varrer a tabela de fatos para saber o que entrou).
alter table public.auto_parts_entry_cost_versions
  add column if not exists category_rows jsonb not null default '{}'::jsonb;

-- 6) Grants (padrao 0056/0057/0058): condicionais por papel existente.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'portal_app') then
    grant select, insert, update, delete on public.auto_parts_entry_cost_monthly to portal_app;
    grant select, insert, update, delete on public.auto_parts_entry_cost_versions to portal_app;
  end if;
  if exists (select 1 from pg_roles where rolname = 'portal_app_homolog') then
    grant select, insert, update, delete on public.auto_parts_entry_cost_monthly to portal_app_homolog;
    grant select, insert, update, delete on public.auto_parts_entry_cost_versions to portal_app_homolog;
  end if;
end $$;

comment on column public.auto_parts_entry_cost_monthly.cfop_category is
  'Categoria de negocio do CFOP da entrada: COMPRA | TRANSFERENCIA | DEVOLUCAO | SIMBOLICO | NAO_MERCADORIA | OUTRAS. Classificada pelo titulo oficial do Anexo II do Convenio SINIEF s/n/1970. Importacao entra em COMPRA.';
