import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { TRPCError } from "@trpc/server";
import { getSupabasePool } from "./supabasePortal";
import type { Sb1Row, Sb5Row, Sa2Row, Sb9Row, SbzRow } from "./protheusCatalogParsers";
import type { MaterialEntrySourceRow, StockEvolutionSourceRow } from "./operationalSourceParsers";
// ADITIVO 10/12/2026: tipos das reduzidas fiscais SD1/SF1 (frente custo de entrada Autopeças).
import type { Sd1FiscalRow, Sf1FiscalRow } from "./autoPartsEntrySourceParsers";
import { parseSourceNumber } from "./operationalNormalization";
export type CatalogSourceKind = "SB1" | "SBZ" | "SB5" | "SA2";
export type CatalogRow = Sb1Row | SbzRow | Sb5Row | Sa2Row;
export function calculateFileHash(content: Buffer | string) { return createHash("sha256").update(content).digest("hex"); }
function asJson(value: unknown) { return JSON.stringify(value ?? {}); }
function mapRow(source: CatalogSourceKind, row: CatalogRow) {
  if (source === "SB1") { const x = row as Sb1Row; return { productCode: x.productCode, aggregateProductCode: x.aggregateProductCode, normalizedPayload: x }; }
  if (source === "SBZ") { const x = row as SbzRow; return { branchCode: x.branchCode, productCode: x.productCode, normalizedPayload: x }; }
  if (source === "SB5") { const x = row as Sb5Row; return { productCode: x.productCode, normalizedPayload: x }; }
  const x = row as Sa2Row; return { supplierCode: x.supplierCode, supplierStore: x.store, normalizedPayload: x };
}
// REGRA DE NEGÓCIO (24/09/2026): importar cadastro novo NUNCA apaga a versão atual.
// Sobrescreve (upsert) ou mantém histórico (active_from/active_to); sempre vale a mais recente.
// A materialização do SB1 ocorre na MESMA transação do lote/source_rows: se qualquer passo
// falhar, nada fica gravado — "consta importado" somente quando tudo gravou de fato.
// Campos usados (fonte: protheusCatalogParsers.ts — Sb1Row): productCode, aggregateProductCode,
// description, type, family, subfamily, ncm, inclusionDate.
async function materializeSb1(client: PoolClient, batchId: string, rows: CatalogRow[]) {
  for (let i = 0; i < rows.length; i += 1) {
    const x = rows[i] as Sb1Row;
    if (!x.productCode) continue; // linha sem código não vira produto
    const name = x.description || `Produto ${x.productCode}`;
    const productType = x.type || null;
    const metadata = {
      familia: x.family || null,
      subfamilia: x.subfamily || null,
      ncm: x.ncm || "",
      inclusionDate: x.inclusionDate || "",
    };
    // 1) Produto — upsert pela chave única product_code (nunca apaga)
    const product = await client.query<{ id: string }>(
      `insert into public.products
         (product_code, name, product_type, active, metadata, source_batch_id, source_system, source_product_code, updated_at)
       values ($1, $2, $3, true, $4::jsonb, $5, 'SB1', $1, now())
       on conflict (product_code) do update set
         name = excluded.name,
         product_type = excluded.product_type,
         metadata = excluded.metadata,
         source_batch_id = excluded.source_batch_id,
         active = true,
         updated_at = now()
       returning id`,
      [x.productCode, name, productType, asJson(metadata), batchId]
    );
    const productId = product.rows[0].id;
    // 2) Agregado — só se o SB1 indicar código agregado
    if (x.aggregateProductCode) {
      const aggregate = await client.query<{ id: string }>(
        `insert into public.product_aggregates (aggregate_code, name, source_batch_id, source_system, active, updated_at)
         values ($1, $1, $2, 'SB1', true, now())
         on conflict (aggregate_code) do update set name = excluded.name, source_batch_id = excluded.source_batch_id, updated_at = now()
         returning id`,
        [x.aggregateProductCode, batchId]
      );
      const aggregateId = aggregate.rows[0].id;
      // 3) Vínculo com histórico: desativa vínculo ativo anterior de OUTRO agregado
      await client.query(
        `update public.product_aggregate_members set active = false, valid_to = CURRENT_DATE
         where product_id = $1 and active = true and aggregate_id <> $2`,
        [productId, aggregateId]
      );
      await client.query(
        `insert into public.product_aggregate_members (aggregate_id, product_id, source_batch_id, active)
         values ($1, $2, $3, true)
         on conflict (aggregate_id, product_id) do update set active = true, valid_to = null, source_batch_id = excluded.source_batch_id`,
        [aggregateId, productId, batchId]
      );
    } else {
      // Sem agregado nesta versão: desativa vínculo anterior, mantendo histórico (valid_to)
      await client.query(
        `update public.product_aggregate_members set active = false, valid_to = CURRENT_DATE
         where product_id = $1 and active = true`,
        [productId]
      );
    }
  }
}
export async function importCatalogRows(options: { sourceKind: CatalogSourceKind; fileName: string; content: Buffer | string; rows: CatalogRow[]; pool?: Pool }) {
  const pool = options.pool ?? getSupabasePool(); const client = await pool.connect(); const fileHash = calculateFileHash(options.content);
  try {
    await client.query("begin");
    const duplicate = await client.query<{ id: string }>("select id from public.operational_import_batches where source_kind=$1 and file_hash=$2 limit 1", [options.sourceKind, fileHash]);
    if (duplicate.rows[0]) throw new TRPCError({ code: "CONFLICT", message: `Este arquivo já foi importado para ${options.sourceKind}.` });
    const batchId = randomUUID();
    await client.query("insert into public.operational_import_batches (id,source_kind,file_name,file_hash,status,row_count,metadata) values ($1,$2,$3,$4,'received',$5,$6::jsonb)", [batchId, options.sourceKind, options.fileName, fileHash, options.rows.length, asJson({ parser: "protheusCatalogParsers", preservedRaw: true })]);
    for (let i=0; i<options.rows.length; i+=1) {
      const row = options.rows[i]; const mapped = mapRow(options.sourceKind, row);
      await insertSourceRow(client, batchId, i+1, row, mapped);
    }
    // BLOCO 1 (24/09/2026): materializa o cadastro SB1 (products + agregados) na mesma transação.
    // SBZ/SB5/SA2 seguem gravando apenas source_rows — materialização própria virá em bloco futuro.
    if (options.sourceKind === "SB1") {
      await materializeSb1(client, batchId, options.rows);
    }
    await client.query("update public.operational_import_batches set status='processed' where id=$1", [batchId]); await client.query("commit");
    return { batchId, fileHash, rowCount: options.rows.length, status: "processed" as const };
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
}
async function insertSourceRow(client: PoolClient, batchId: string, rowNumber: number, raw: CatalogRow, mapped: ReturnType<typeof mapRow>) {
  await client.query(`insert into public.operational_source_rows (id,batch_id,source_row_number,company_code,branch_code,product_code,aggregate_product_code,supplier_code,supplier_store,raw_payload,normalized_payload,issue_messages) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,'[]'::jsonb)`, [randomUUID(), batchId, rowNumber, null, "branchCode" in mapped ? mapped.branchCode : null, "productCode" in mapped ? mapped.productCode : null, "aggregateProductCode" in mapped ? mapped.aggregateProductCode : null, "supplierCode" in mapped ? mapped.supplierCode : null, "supplierStore" in mapped ? mapped.supplierStore : null, asJson(raw), asJson(mapped.normalizedPayload)]);
}
// ============================================================
// FONTES OPERACIONAIS (movimento)
// ------------------------------------------------------------
// ADITIVO 10/12/2026 (decisão do Marco): "SD1" e "SF1" entram para
// viabilizar a ingestão do custo de entrada da Autopeças.
// Este tipo é INDEPENDENTE de OPERATIONAL_SOURCE_KINDS em
// operationalSourceRowReader.ts (que também recebeu as duas fontes).
// A unificação das duas listas NÃO faz parte da Etapa 1.
// ============================================================
export type OperationalSourceKind = "PEDIDO_COMPRA" | "NF_LEGAL" | "NF_NATIVA" | "FECHAMENTO_ESTOQUE" | "ENTRADA_NF" | "SB9" | "SD1" | "SF1";
const OPERATIONAL_INSERT_BATCH_SIZE = 500;
type OperationalMappedRow = {
  companyCode: string | null;
  branchCode: string | null;
  productCode: string | null;
  aggregateProductCode: string | null;
  supplierCode: string | null;
  supplierStore: string | null;
  eventDate: string | null;
  quantity: number | null;
  unitValue: number | null;
  // ADITIVO 28/12/2026: colunas existentes em operational_source_rows que não
  // estavam no insert — documento, série, armazém e valor total da NF.
  warehouseCode?: string | null;
  invoiceNumber?: string | null;
  invoiceSeries?: string | null;
  totalValue?: number | null;
  normalizedPayload: unknown;
};
function mapOperationalRow(source: OperationalSourceKind, row: unknown): OperationalMappedRow {
  if (source === "SB9") {
    const x = row as Sb9Row;
    return { companyCode: null, branchCode: x.branchCode, productCode: x.productCode, aggregateProductCode: null, supplierCode: null, supplierStore: null, eventDate: x.balanceDateIso, quantity: parseSourceNumber(x.initialQuantity), unitValue: x.unitCost1aMValue, normalizedPayload: x };
  }
  if (source === "FECHAMENTO_ESTOQUE") {
    const x = row as StockEvolutionSourceRow;
    return { companyCode: x.company, branchCode: x.branch, productCode: x.productCode, aggregateProductCode: x.aggregateProductCode, supplierCode: null, supplierStore: null, eventDate: null, quantity: null, unitValue: null, normalizedPayload: x };
  }
  if (source === "ENTRADA_NF") {
    const x = row as MaterialEntrySourceRow;
    return { companyCode: x.company, branchCode: x.branch, productCode: x.productCode, aggregateProductCode: x.aggregateProductCode, supplierCode: x.supplier || null, supplierStore: x.supplierStore || null, eventDate: null, quantity: null, unitValue: null, normalizedPayload: x };
  }
  // ------------------------------------------------------------
  // SD1 — itens da nota fiscal de entrada (frente custo de entrada)
  // MAPA DE COLUNAS (SD1-resumida.csv -> campo interno):
  //   "Filial"        -> branch_code
  //   "Produto"       -> product_code
  //   "Item NF"       -> normalizedPayload.item
  //   "Documento"     -> invoice_number
  //   "Serie"         -> invoice_series
  //   "Forn/Cliente"  -> supplier_code
  //   "Loja"          -> supplier_store
  //   "Armazem"       -> warehouse_code
  //   "DT Emissao"    -> event_date
  //   "DT Digitacao"  -> normalizedPayload.digitizedDate
  //   "Quantidade"    -> quantity
  //   "Vlr.Unitario"  -> unit_value
  //   "Vlr.Total"     -> total_value
  //   "Cod. Fiscal"   -> normalizedPayload.cfop
  //   "Tipo Entrada"  -> normalizedPayload.tes
  // CHAVE DE VÍNCULO COM A SF1: filial | documento | série | fornecedor | loja.
  // ATENÇÃO: aggregate_product_code fica NULL de propósito (resolvido na Etapa 2 pelo SB1).
  // ------------------------------------------------------------
  if (source === "SD1") {
    const x = row as Sd1FiscalRow;
    return {
      companyCode: null,
      branchCode: x.branch,
      productCode: x.productCode,
      aggregateProductCode: null,
      supplierCode: x.supplier || null,
      supplierStore: x.supplierStore || null,
      eventDate: x.issueDate,
      quantity: x.quantity,
      unitValue: x.unitValue,
      warehouseCode: x.warehouse || null,
      invoiceNumber: x.document || null,
      invoiceSeries: x.series || null,
      totalValue: x.totalValue,
      normalizedPayload: x,
    };
  }
  // ------------------------------------------------------------
  // SF1 — cabeçalho da NF de entrada (frente custo de entrada)
  // MAPA DE COLUNAS (SF1-resumida.csv -> campo interno):
  //   "Filial"        -> branch_code
  //   "Numero"        -> invoice_number
  //   "Serie"         -> invoice_series
  //   "Fornecedor"    -> supplier_code
  //   "Loja"          -> supplier_store
  //   "Dt. Receb."    -> event_date (preferencial)
  //   "DT Emissao"    -> normalizedPayload.issueDate (fallback)
  //   "Status"        -> normalizedPayload.status
  // ------------------------------------------------------------
  if (source === "SF1") {
    const x = row as Sf1FiscalRow;
    return {
      companyCode: null,
      branchCode: x.branch,
      productCode: null,
      aggregateProductCode: null,
      supplierCode: x.supplier || null,
      supplierStore: x.supplierStore || null,
      eventDate: x.receivedDate ?? x.issueDate,
      quantity: null,
      unitValue: null,
      warehouseCode: null,
      invoiceNumber: x.document || null,
      invoiceSeries: x.series || null,
      totalValue: null,
      normalizedPayload: x,
    };
  }
  throw new Error(`Importação ainda não suportada para ${source}.`);
}
export async function importOperationalRows(options: { sourceKind: OperationalSourceKind; fileName: string; content: Buffer | string; rows: unknown[]; pool?: Pool }) {
  const pool = options.pool ?? getSupabasePool();
  const client = await pool.connect();
  const fileHash = calculateFileHash(options.content);
  try {
    await client.query("begin");
    const duplicate = await client.query<{ id: string }>("select id from public.operational_import_batches where source_kind=$1 and file_hash=$2 limit 1", [options.sourceKind, fileHash]);
    if (duplicate.rows[0]) throw new TRPCError({ code: "CONFLICT", message: `Este arquivo já foi importado para ${options.sourceKind}.` });
    const batchId = randomUUID();
    await client.query("insert into public.operational_import_batches (id,source_kind,file_name,file_hash,status,row_count,metadata) values ($1,$2,$3,$4,'received',$5,$6::jsonb)", [batchId, options.sourceKind, options.fileName, fileHash, options.rows.length, asJson({ parser: "operationalSourceParsers", preservedRaw: true })]);
    for (let start = 0; start < options.rows.length; start += OPERATIONAL_INSERT_BATCH_SIZE) {
      await insertOperationalSourceRowsBatch(
        client,
        batchId,
        options.sourceKind,
        options.rows.slice(start, start + OPERATIONAL_INSERT_BATCH_SIZE),
        start,
      );
    }
    await client.query("update public.operational_import_batches set status='processed' where id=$1", [batchId]);
    await client.query("commit");
    return { batchId, fileHash, rowCount: options.rows.length, status: "processed" as const };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
async function insertOperationalSourceRowsBatch(
  client: PoolClient,
  batchId: string,
  source: OperationalSourceKind,
  rows: unknown[],
  startIndex: number,
) {
  if (rows.length === 0) return;
  const values: unknown[] = [];
  const tuples = rows.map((raw, index) => {
    const mapped = mapOperationalRow(source, raw);
    const offset = values.length;
    values.push(
      randomUUID(),
      batchId,
      startIndex + index + 1,
      mapped.companyCode,
      mapped.branchCode,
      mapped.productCode,
      mapped.aggregateProductCode,
      mapped.supplierCode,
      mapped.supplierStore,
      mapped.eventDate,
      mapped.quantity,
      mapped.unitValue,
      mapped.warehouseCode ?? null,
      mapped.invoiceNumber ?? null,
      mapped.invoiceSeries ?? null,
      mapped.totalValue ?? null,
      asJson(raw),
      asJson(mapped.normalizedPayload),
    );
    const placeholders = Array.from({ length: 18 }, (_, valueIndex) => `$${offset + valueIndex + 1}`);
    return `(${placeholders.join(",")},'[]'::jsonb)`;
  });
  await client.query(
    `insert into public.operational_source_rows
      (id,batch_id,source_row_number,company_code,branch_code,product_code,
       aggregate_product_code,supplier_code,supplier_store,event_date,quantity,
       unit_value,warehouse_code,invoice_number,invoice_series,total_value,
       raw_payload,normalized_payload,issue_messages)
     values ${tuples.join(",")}`,
    values,
  );
}