// ============================================================
// rebuildAutoPartsEntryCost.ts — materializa o read model do CUSTO DE ENTRADA
// da Autopeças (SD1 x SF1 x SB1) na tabela auto_parts_entry_cost_*.
//
// Frente: Etapa 2 do custo de entrada (decisão do Marco, 10/12/2026).
// Migration: supabase/migrations/0064_auto_parts_entry_cost_store.sql
//            supabase/migrations/0065_auto_parts_entry_cost_cfop_category.sql
//
// Uso (na VM, dentro de /home/ubuntu/portal-operacoes-homolog):
//   npx tsx --env-file=.env scripts/rebuildAutoPartsEntryCost.ts
//   npx tsx --env-file=.env scripts/rebuildAutoPartsEntryCost.ts --branch 0303
//
// REGRAS DE NEGÓCIO (fechadas pelo Marco):
//  - Fonte: SD1 (itens) x SF1 (cabeçalho) x SB1 (agregado). Nada de RM BIS.
//  - NENHUM CFOP é descartado (regra de 30/12/2026): cada linha vira fato com
//    a categoria ao lado (server/cfopCategory.ts). A leitura filtra por
//    categoria; o rebuild nunca joga dado fora.
//  - Média ponderada mensal por filial+armazém+agregado+produto+mês.
//  - O motor e o leitor NÃO são alterados aqui: este script só os consome.
//  - Histórico preservado: versão anterior nunca é apagada.
//
// PERÍODO: o motor devolve 'YYYY-MM' (periodOf -> value.slice(0,7)); o schema
// só aceita YYYYMM. A conversão acontece aqui, antes do insert.
//
// PUBLICACAO: sem --branch publica (status ready + head). Com --branch o
// resultado é um RECORTE de conferência: fica ready, mas published_at nulo e
// metadata.partial = true, e NUNCA vai para o head.
// ============================================================
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { calculateAutoPartsEntryCost, type MonthlyEntryCost } from "../server/autoPartsEntryCost";
import { readAutoPartsEntryRows } from "../server/autoPartsEntrySourceReader";

const HOMOLOG_ROOT = "/home/ubuntu/portal-operacoes-homolog";
const LOCK_KEY = "portal_auto_parts_entry_cost_rebuild_v1";
const WRITE_BATCH = 500;

if (process.cwd() !== HOMOLOG_ROOT) {
  throw new Error(`Rebuild bloqueado: execute somente em ${HOMOLOG_ROOT}.`);
}

const connectionString = process.env.PORTAL_DATABASE_URL ?? process.env.SUPABASE_DATABASE_URL;
if (!connectionString || decodeURIComponent(new URL(connectionString).pathname.replace(/^\//, "")) !== "portal_operacoes") {
  throw new Error("Rebuild bloqueado: a conexão deve apontar para portal_operacoes.");
}

// --branch 0303 roda uma filial isolada (usado para bater com a prévia).
const branchIndex = process.argv.indexOf("--branch");
const branchArg = branchIndex >= 0 ? process.argv[branchIndex + 1] : undefined;
if (branchIndex >= 0 && !branchArg) throw new Error("--branch exige o código da filial (ex.: --branch 0303).");

const pool = new Pool({
  connectionString,
  ssl: { rejectUnauthorized: false },
  max: 2,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 10_000,
  application_name: "portal-auto-parts-entry-cost-rebuild-homolog",
});

type Batch = { id: string; file_hash: string; file_name: string; row_count: number };

/** Converte o período do motor ('2025-03') para o formato do schema ('202503'). */
function toStorePeriod(period: string): string {
  const source = String(period ?? "").trim();
  // O motor devolve sempre 'YYYY-MM' (periodOf -> value.slice(0,7)). Formato
  // diferente disso é sinal de que algo mudou no motor: falhar alto, não adivinhar.
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(source)) {
    throw new Error(`Período fora do formato esperado (YYYY-MM) vindo do motor: '${source}'.`);
  }
  const compact = source.replace("-", "");
  if (!/^[0-9]{4}(0[1-9]|1[0-2])$/.test(compact)) {
    throw new Error(`Período inválido após conversão: '${source}' -> '${compact}'.`);
  }
  return compact;
}

async function latestBatch(client: Pick<PoolClient, "query">, kind: "SD1" | "SF1"): Promise<Batch | null> {
  const result = await client.query<Batch>(
    `select id::text, file_hash, file_name, row_count
       from public.operational_import_batches
      where source_kind = $1 and status = 'processed'
      order by imported_at desc, id desc limit 1`,
    [kind],
  );
  return result.rows[0] ?? null;
}

async function insertFacts(client: PoolClient, versionId: string, facts: MonthlyEntryCost[], mapPeriod: (p: string) => string) {
  if (!facts.length) return;
  const params: unknown[] = [];
  const tuples = facts.map((fact, index) => {
    const n = index * 11;
    params.push(
      versionId,
      fact.branchCode,
      fact.warehouseCode,
      fact.aggregateCode,
      fact.productCode,
      mapPeriod(fact.period),
      fact.cfopCategory,
      fact.quantity,
      fact.totalValue,
      fact.weightedAverageCost,
      fact.sourceRowCount,
    );
    return `($${n + 1}::uuid,$${n + 2}::text,$${n + 3}::text,$${n + 4}::text,$${n + 5}::text,$${n + 6}::text,$${n + 7}::text,$${n + 8}::numeric,$${n + 9}::numeric,$${n + 10}::numeric,$${n + 11}::integer)`;
  });
  await client.query(
    `insert into public.auto_parts_entry_cost_monthly
       (version_id, branch_code, warehouse_code, aggregate_code, product_code,
        period, cfop_category, quantity, total_value, weighted_average_cost, source_row_count)
     values ${tuples.join(",")}
     on conflict (version_id, branch_code, warehouse_code, aggregate_code, product_code, period, cfop_category) do update
       set quantity = excluded.quantity,
           total_value = excluded.total_value,
           weighted_average_cost = excluded.weighted_average_cost,
           source_row_count = excluded.source_row_count`,
    params,
  );
}

async function main() {
  const lock = await pool.connect();
  let locked = false;
  let versionId: string | null = null;
  try {
    const db = await lock.query<{ name: string }>("select current_database() as name");
    if (db.rows[0]?.name !== "portal_operacoes") throw new Error("Conexão ativa não é portal_operacoes.");

    await lock.query("select pg_advisory_lock(hashtext($1))", [LOCK_KEY]);
    locked = true;

    const sd1Batch = await latestBatch(lock, "SD1");
    const sf1Batch = await latestBatch(lock, "SF1");
    if (!sd1Batch) throw new Error("Não existe lote SD1 'processed' para materializar.");
    if (!sf1Batch) throw new Error("Não existe lote SF1 'processed' para materializar.");

    // Mesmos lotes já publicados e íntegros: só repara o head e sai.
    // Só considera versão GLOBAL: ignora qualquer versão gerada com --branch.
    // A checagem usa metadata->>'branch' (não só metadata.partial), porque
    // versões antigas podem não ter a chave partial.
    if (!branchArg) {
      const already = await lock.query<{ id: string }>(
        `select id::text from public.auto_parts_entry_cost_versions
          where sd1_batch_id = $1::uuid and sf1_batch_id = $2::uuid and status = 'ready'
            and coalesce(metadata->>'branch', '') = ''
            and coalesce((metadata->>'partial')::boolean, false) = false
          limit 1`,
        [sd1Batch.id, sf1Batch.id],
      );
      if (already.rows[0]) {
        await lock.query(
          `insert into public.auto_parts_entry_cost_head(singleton, version_id)
           values (true, $1::uuid)
           on conflict (singleton) do update set version_id = excluded.version_id, updated_at = now()`,
          [already.rows[0].id],
        );
        console.log(JSON.stringify({
          status: "already_materialized",
          sd1BatchId: sd1Batch.id,
          sf1BatchId: sf1Batch.id,
          versionId: already.rows[0].id,
          headRepaired: true,
        }));
        return;
      }
    }

    versionId = randomUUID();
    await lock.query(
      `insert into public.auto_parts_entry_cost_versions
         (id, sd1_batch_id, sf1_batch_id, status, metadata)
       values ($1::uuid, $2::uuid, $3::uuid, 'building', $4::jsonb)`,
      [versionId, sd1Batch.id, sf1Batch.id, JSON.stringify({ branch: branchArg ?? null, partial: Boolean(branchArg), builder: "rebuildAutoPartsEntryCost" })],
    );

    // Leitura no mesmo pool do serviço: o leitor devolve as linhas no contrato do motor.
    const read = await readAutoPartsEntryRows(lock, {
      sd1BatchId: sd1Batch.id,
      sf1BatchId: sf1Batch.id,
      branchCode: branchArg,
    });

    const analysis = calculateAutoPartsEntryCost({
      rows: read.rows,
      branchCode: branchArg,
    });

    const facts = analysis.rows;
    if (!facts.length) throw new Error("O motor não produziu fatos mensais; a versão não será publicada.");

    let written = 0;
    for (let start = 0; start < facts.length; start += WRITE_BATCH) {
      const chunk = facts.slice(start, start + WRITE_BATCH);
      await insertFacts(lock, versionId, chunk, toStorePeriod);
      written += chunk.length;
      console.log(`[auto parts entry cost] monthly_facts_written=${written}/${facts.length}`);
    }

    const periods = facts.map(fact => toStorePeriod(fact.period)).sort();
    const periodStart = periods[0];
    const periodEnd = periods[periods.length - 1];

    // A carga não pode ter mudado durante o rebuild.
    const sd1Now = await latestBatch(lock, "SD1");
    const sf1Now = await latestBatch(lock, "SF1");
    if (!sd1Now || !sf1Now || sd1Now.id !== sd1Batch.id || sd1Now.file_hash !== sd1Batch.file_hash
        || sf1Now.id !== sf1Batch.id || sf1Now.file_hash !== sf1Batch.file_hash) {
      throw new Error("A carga SD1/SF1 mais recente mudou durante o rebuild; a nova versão não será publicada.");
    }

    await lock.query("analyze public.auto_parts_entry_cost_monthly");

    // ATENÇÃO: com --branch o resultado é um RECORTE. Ele fica pronto para
    // conferência, mas NUNCA vai para o head — senão qualquer leitor passaria a
    // ver uma filial só como se fosse a base inteira.
    if (branchArg) {
      await lock.query(
        `update public.auto_parts_entry_cost_versions
            set status = 'ready',
                published_at = null,
                built_at = now(),
                period_start = $2,
                period_end = $3,
                sd1_rows = $4,
                sf1_matched = $5,
                sf1_unmatched = $6,
                without_aggregate = $7,
                excluded_product_type = $8,
                excluded_warehouse = $9,
                accepted_rows = $10,
                rejected_rows = $11,
                duplicate_rows = $12,
                monthly_rows = $13,
                category_rows = $14::jsonb,
                error_message = null,
                metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('partial', true, 'published_to_head', false, 'cfops_found', $15::jsonb, 'unknown_cfops', $16::jsonb),
                updated_at = now()
          where id = $1::uuid`,
        [
          versionId, periodStart, periodEnd,
          read.sd1Rows, read.sf1Matched, read.sf1Unmatched, read.withoutAggregate,
          read.excludedProductType, read.excludedWarehouse,
          analysis.acceptedRows, analysis.rejectedRows, analysis.duplicateRows, facts.length,
          JSON.stringify(analysis.categorySummary), JSON.stringify(analysis.cfopsFound), JSON.stringify(analysis.unknownCfops),
        ],
      );
    } else {
      await lock.query(
        `update public.auto_parts_entry_cost_versions
            set status = 'ready',
                published_at = now(),
                built_at = now(),
                period_start = $2,
                period_end = $3,
                sd1_rows = $4,
                sf1_matched = $5,
                sf1_unmatched = $6,
                without_aggregate = $7,
                excluded_product_type = $8,
                excluded_warehouse = $9,
                accepted_rows = $10,
                rejected_rows = $11,
                duplicate_rows = $12,
                monthly_rows = $13,
                category_rows = $14::jsonb,
                error_message = null,
                metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('cfops_found', $15::jsonb, 'unknown_cfops', $16::jsonb),
                updated_at = now()
          where id = $1::uuid`,
        [
          versionId, periodStart, periodEnd,
          read.sd1Rows, read.sf1Matched, read.sf1Unmatched, read.withoutAggregate,
          read.excludedProductType, read.excludedWarehouse,
          analysis.acceptedRows, analysis.rejectedRows, analysis.duplicateRows, facts.length,
          JSON.stringify(analysis.categorySummary), JSON.stringify(analysis.cfopsFound), JSON.stringify(analysis.unknownCfops),
        ],
      );
      await lock.query(
        `insert into public.auto_parts_entry_cost_head(singleton, version_id)
         values (true, $1::uuid)
         on conflict (singleton) do update set version_id = excluded.version_id, updated_at = now()`,
        [versionId],
      );
    }

    console.log(JSON.stringify({
      status: "ready",
      database: "portal_operacoes",
      branch: branchArg ?? null,
      partial: Boolean(branchArg),
      publishedToHead: !branchArg,
      sd1BatchId: sd1Batch.id,
      sf1BatchId: sf1Batch.id,
      versionId,
      periodStart,
      periodEnd,
      sd1Rows: read.sd1Rows,
      sf1Matched: read.sf1Matched,
      sf1Unmatched: read.sf1Unmatched,
      withoutAggregate: read.withoutAggregate,
      excludedProductType: read.excludedProductType,
      excludedWarehouse: read.excludedWarehouse,
      acceptedRows: analysis.acceptedRows,
      rejectedRows: analysis.rejectedRows,
      duplicateRows: analysis.duplicateRows,
      monthlyRows: facts.length,
      categorySummary: analysis.categorySummary,
      cfopsFound: analysis.cfopsFound.length,
      unknownCfops: analysis.unknownCfops,
    }));
  } catch (error) {
    if (versionId) {
      await lock.query(
        `update public.auto_parts_entry_cost_versions
            set status = 'failed', error_message = left($2, 2000), updated_at = now()
          where id = $1::uuid and status = 'building'`,
        [versionId, error instanceof Error ? error.message : String(error)],
      ).catch(() => undefined);
    }
    throw error;
  } finally {
    if (locked) await lock.query("select pg_advisory_unlock(hashtext($1))", [LOCK_KEY]).catch(() => undefined);
    lock.release();
  }
}

main().catch(error => {
  console.error("[auto parts entry cost] rebuild falhou; a versão publicada anterior não foi alterada:", error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}).finally(async () => {
  await pool.end();
});
