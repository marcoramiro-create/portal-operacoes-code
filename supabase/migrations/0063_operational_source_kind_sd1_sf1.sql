-- ============================================================
-- 0063 — Habilita SD1 e SF1 como fontes operacionais importáveis.
-- ------------------------------------------------------------
-- Frente: custo de entrada da NF na Evolução de Custos (Autopeças).
-- Decisão de negócio: Marco, 10/12/2026.
--
-- MOTIVO: o CHECK vigente (migration 0054) lista 15 valores e não
-- inclui SD1 nem SF1. Sem esta migration, o insert do lote em
-- public.operational_import_batches falha por violação de constraint
-- — o código compila, os testes passam e a importação quebra no banco.
--
-- ESCOPO: puramente aditivo. Nenhum valor existente foi removido.
-- SB9, PEDIDO_COMPRA, NF_LEGAL, NF_NATIVA, ENTRADA_NF, FECHAMENTO_ESTOQUE,
-- MAPA_OPERACOES, FATOS_INSIGHTS e os cadastros seguem aceitos.
--
-- NÃO TOCA: portal_onedrive_reference_state (alterada na 0054 e na 0062),
-- nem cost_records, nem SB9, nem qualquer tabela de carga.
--
-- Homologação somente: não aplicar automaticamente em Produção.
-- Autorização de execução: Marco (pendente).
-- ============================================================

BEGIN;

-- Mesma trava da 0054: a migration se recusa a rodar fora de portal_operacoes.
DO $$
BEGIN
  IF current_database() <> 'portal_operacoes' THEN
    RAISE EXCEPTION 'Migração autorizada somente para portal_operacoes (Homologação)';
  END IF;
END $$;

-- A constraint vigente é a da 0054; a da 0052 foi superada por ela.
-- Lista = 15 valores da 0054 + 'SD1' + 'SF1' = 17 valores.
ALTER TABLE public.operational_import_batches
  DROP CONSTRAINT IF EXISTS operational_import_batches_source_kind_check;
ALTER TABLE public.operational_import_batches
  ADD CONSTRAINT operational_import_batches_source_kind_check
  CHECK (source_kind IN (
    'SB1','SBZ','SB5','SA2','SB9','ZFM','ZSF',
    'ENTRADA_NF','PEDIDO_COMPRA','NF_FISCAL','NF_LEGAL','NF_NATIVA',
    'FECHAMENTO_ESTOQUE','MAPA_OPERACOES','FATOS_INSIGHTS',
    'SD1','SF1'
  ));

COMMIT;