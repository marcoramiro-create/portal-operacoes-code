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
//
// ALTERAÇÃO 29/12/2026: gravação e materialização passam a ser POR CONJUNTO (set-based).
// Antes: 1 insert por linha de origem + 3 a 4 consultas por produto na materialização
// (~400 mil idas ao banco para a SB1 de 81.628 linhas) → "timeout exceeded when trying to connect".
// Agora: inserts em lote de 500 linhas e materialização em blocos de 5.000 linhas (5 comandos por bloco).
//
// CORREÇÃO 30/12/2026 (achado de auditoria — regressão do 783c225): o insert em lote volta a gravar
// as 18 colunas do e148863 — warehouse_code, invoice_number, invoice_series e total_value.
// REGRA: a coluna É gravada. O normalized_payload (que guarda o Sd1FiscalRow inteiro) serve
// APENAS como fallback de leitura no leitor, para lotes antigos com a coluna vazia.
//
// Campos usados (fonte: protheusCatalogParsers.ts — Sb1Row): productCode, aggregateProductCode,
// description, type, family, subfamily, ncm, inclusionDate.
const CATALOG_INSERT_BATCH_SIZE = 500;
const SB1_CHUNK_SIZE = 5000;
type Sb1Record = {
  product_code: string;
  aggregate_code: string;
  name: string;
  product_type: string;
  familia: string | null;
  subfamilia: string | null;
  ncm: string;
  inclusion_date: string;
};
function sb1Record(x: Sb1Row): Sb1Record {
  return {
    product_code: x.productCode,
    aggregate_code: x.aggregateProductCode || "",
    name: x.description || `Produto ${x.productCode}`,
    product_type: x.type || "",
    familia: x.family || null,
    subfamilia: x.subfamily || null,
    ncm: x.ncm || "",
    inclusion_date: x.inclusionDate || "",
  };
}
async function materializeSb1SetBased(client: PoolClient, batchId: string, rows: Sb1Row[]) {
  for (let start = 0; start < rows.length; start += SB1_CHUNK_SIZE) {
    const payload = JSON.stringify(rows.slice(start, start + SB1_CHUNK_SIZE).map(sb1Record));
    // 1) Produtos — upsert pela chave única product_code (nunca apaga)
    await client.query(
      `insert into public.products
         (product_code, name, product_type, active, metadata, source_batch_id, source_system, source_product_code, updated_at)
       select s.product_code,
              s.name,
              nullif(s.product_type, ''),
              true,
              jsonb_build_object('familia', s.familia, 'subfamilia', s.subfamilia, 'ncm', s.ncm, 'inclusionDate', s.inclusion_date),
              $2,
              'SB1',
              s.product_code,
              now()
         from jsonb_to_recordset($1::jsonb) as s(
           product_code text, aggregate_code text, name text, product_type text,
           familia text, subfamilia text, ncm text, inclusion_date text)
       on conflict (product_code) do update set
         name = excluded.name,
         product_type = excluded.product_type,
         metadata = excluded.metadata,
         source_batch_id = excluded.source_batch_id,
         active = true,
         updated_at = now()`,
      [payload, batchId],
    );
    // 2) Agregados — só os códigos agregados informados no SB1
    await client.query(
      `insert into public.product_aggregates (aggregate_code, name, source_batch_id, source_system, active, updated_at)
       select distinct s.aggregate_code, s.aggregate_code, $2, 'SB1', true, now()
         from jsonb_to_recordset($1::jsonb) as s(aggregate_code text)
        where s.aggregate_code <> ''
       on conflict (aggregate_code) do update set
         name = excluded.name,
         source_batch_id = excluded.source_batch_id,
         updated_at = now()`,
      [payload, batchId],
    );
    // 3) Vínculo com histórico: desativa vínculo ativo anterior de OUTRO agregado
    await client.query(
      `with src as (
         select * from jsonb_to_recordset($1::jsonb) as s(product_code text, aggregate_code text)
       ), mapped as (
         select p.id as product_id, a.id as aggregate_id
           from src
           join public.products p on p.product_code = src.product_code
           join public.product_aggregates a on a.aggregate_code = src.aggregate_code
          where src.aggregate_code <> ''
       )
       update public.product_aggregate_members m
          set active = false, valid_to = current_date
         from mapped
        where m.product_id = mapped.product_id
          and m.active = true
          and m.aggregate_id <> mapped.aggregate_id`,
      [payload],
    );
    // 4) Vínculos ativos
    await client.query(
      `with src as (
         select * from jsonb_to_recordset($1::jsonb) as s(product_code text, aggregate_code text)
       ), mapped as (
         select p.id as product_id, a.id as aggregate_id
           from src
           join public.products p on p.product_code = src.product_code
           join public.product_aggregates a on a.aggregate_code = src.aggregate_code
          where src.aggregate_code <> ''
       )
       insert into public.product_aggregate_members (aggregate_id, product_id, source_batch_id, active)
       select aggregate_id, product_id, $2, true from mapped
       on conflict (aggregate_id, product_id) do update set
         active = true, valid_to = null, source_batch_id = excluded.source_batch_id`,
      [payload, batchId],
    );
    // 5) Sem agregado nesta versão: desativa vínculo anterior, mantendo histórico (valid_to)
    await client.query(
      `with src as (
         select * from jsonb_to_recordset($1::jsonb) as s(product_code text, aggregate_code text)
       )
       update public.product_aggregate_members m
          set active = false, valid_to = current_date
         from public.products p
        where p.id = m.product_id
          and m.active = true
          and p.product_code in (select product_code from src where aggregate_code = '')`,
      [payload],
    );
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
    for (let start = 0; start < options.rows.length; start += CATALOG_INSERT_BATCH_SIZE) {
      await insertCatalogSourceRowsBatch(client, options.sourceKind, batchId, options.rows.slice(start, start + CATALOG_INSERT_BATCH_SIZE), start);
    }
    // BLOCO 1 (24/09/2026): materializa o cadastro SB1 (products + agregados) na mesma transação.
    // SBZ/SB5/SA2 seguem gravando apenas source_rows — materialização própria virá em bloco futuro.
    if (options.sourceKind === "SB1") {
      await materializeSb1SetBased(client, batchId, options.rows as Sb1Row[]);
    }
    await client.query("update public.operational_import_batches set status='processed' where id=$1", [batchId]); await client.query("commit");
    return { batchId, fileHash, rowCount: options.rows.length, status: "processed" as const };
  } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
}
async function insertCatalogSourceRowsBatch(
  client: PoolClient,
  source: CatalogSourceKind,
  batchId: string,
  rows: CatalogRow[],
  startIndex: number,
) {
  if (!rows.length) return;
  const values: unknown[] = [];
  const tuples = rows.map((row, index) => {
    const mapped = mapRow(source, row);
    const offset = values.length;
    values.push(
      randomUUID(),
      batchId,
      startIndex + index + 1,
      null,
      "branchCode" in mapped ? mapped.branchCode : null,
      "productCode" in mapped ? mapped.productCode : null,
      "aggregateProductCode" in mapped ? mapped.aggregateProductCode : null,
      "supplierCode" in mapped ? mapped.supplierCode : null,
      "supplierStore" in mapped ? mapped.supplierStore : null,
      asJson(row),
      asJson(mapped.normalizedPayload),
    );
    const placeholders = Array.from({ length: 11 }, (_, i) => `$${offset + i + 1}`);
    return `(${placeholders.join(",")},'[]'::jsonb)`;
  });
  await client.query(
    `insert into public.operational_source_rows
      (id,batch_id,source_row_number,company_code,branch_code,product_code,
       aggregate_product_code,supplier_code,supplier_store,raw_payload,normalized_payload,issue_messages)
     values ${tuples.join(",")}`,
    values,
  );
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
  // ADITIVO 30/12/2026 — colunas de documento, série, armazém e total da NF (insert de 18 colunas).
  warehouseCode: string | null;
  invoiceNumber: string | null;
  invoiceSeries: string | null;
  totalValue: number | null;
  normalizedPayload: unknown;
};
function mapOperationalRow(source: OperationalSourceKind, row: unknown): OperationalMappedRow {
  if (source === "SB9") {
    const x = row as Sb9Row;
    return { companyCode: null, branchCode: x.branchCode, productCode: x.productCode, aggregateProductCode: null, supplierCode: null, supplierStore: null, eventDate: x.balanceDateIso, quantity: parseSourceNumber(x.initialQuantity), unitValue: x.unitCost1aMValue, warehouseCode: null, invoiceNumber: null, invoiceSeries: null, totalValue: null, normalizedPayload: x };
  }
  if (source === "FECHAMENTO_ESTOQUE") {
    const x = row as StockEvolutionSourceRow;
    return { companyCode: x.company, branchCode: x.branch, productCode: x.productCode, aggregateProductCode: x.aggregateProductCode, supplierCode: null, supplierStore: null, eventDate: null, quantity: null, unitValue: null, warehouseCode: null, invoiceNumber: null, invoiceSeries: null, totalValue: null, normalizedPayload: x };
  }
  if (source === "ENTRADA_NF") {
    const x = row as MaterialEntrySourceRow;
    return { companyCode: x.company, branchCode: x.branch, productCode: x.productCode, aggregateProductCode: x.aggregateProductCode, supplierCode: x.supplier || null, supplierStore: x.supplierStore || null, eventDate: null, quantity: null, unitValue: null, warehouseCode: null, invoiceNumber: null, invoiceSeries: null, totalValue: null, normalizedPayload: x };
  }
  // ------------------------------------------------------------
  // SD1 — itens da nota fiscal de entrada (frente custo de entrada)
  // MAPA DE COLUNAS (SD1-resumida.csv -> campo interno):
  //   "Filial"        -> branch_code          (normalizado p/ 4 dígitos na origem)
  //   "Produto"       -> product_code         (zeros à esquerda preservados)
  //   "Item NF"       -> normalizedPayload.item
  //   "Documento"     -> invoice_number       (coluna; fallback de leitura: normalizedPayload.document)
  //   "Serie"         -> invoice_series       (coluna; fallback de leitura: normalizedPayload.series)
  //   "Forn/Cliente"  -> supplier_code        (campo de fornecedor na SD1)
  //   "Loja"          -> supplier_store
  //   "Armazem"       -> warehouse_code       (coluna; fallback de leitura: normalizedPayload.warehouse)
  //   "DT Emissao"    -> event_date           (data de EMISSÃO, não a efetiva)
  //   "DT Digitacao"  -> normalizedPayload.digitizedDate
  //   "Quantidade"    -> quantity
  //   "Vlr.Unitario"  -> unit_value
  //   "Vlr.Total"     -> total_value          (coluna; fallback de leitura: normalizedPayload.totalValue)
  //   "Cod. Fiscal"   -> normalizedPayload.cfop
  //   "Tipo Entrada"  -> normalizedPayload.tes
  //
  // CHAVE DE VÍNCULO COM A SF1: filial | documento | série | fornecedor | loja.
  // É a MESMA composição usada em resolveFiscalEntries (autoPartsEntrySourceParsers.ts).
  // A DATA EFETIVA DE ENTRADA não existe aqui: ela é resolvida no cruzamento
  // SD1 x SF1 (SF1.receivedDate), nunca nesta camada.
  //
  // ATENÇÃO: aggregate_product_code fica NULL de propósito. A SD1 não carrega
  // código agregado no Protheus. O agregado é resolvido na Etapa 2 (read model),
  // pelo cadastro SB1 (products / product_aggregate_members).
  // ------------------------------------------------------------
  if (source === "SD1") {
    const x = row as Sd1FiscalRow;
    return { companyCode: null, branchCode: x.branch, productCode: x.productCode, aggregateProductCode: null, supplierCode: x.supplier || null, supplierStore: x.supplierStore || null, eventDate: x.issueDate, quantity: x.quantity, unitValue: x.unitValue, warehouseCode: x.warehouse || null, invoiceNumber: x.document || null, invoiceSeries: x.series || null, totalValue: x.totalValue, normalizedPayload: x };
  }
  // ------------------------------------------------------------
  // SF1 — cabeçalho da NF de entrada (frente custo de entrada)
  // MAPA DE COLUNAS (SF1-resumida.csv -> campo interno):
  //   "Filial"        -> branch_code          (normalizado p/ 4 dígitos na origem)
  //   "Numero"        -> invoice_number       (coluna; fallback de leitura: normalizedPayload.document)
  //   "Serie"         -> invoice_series       (coluna; fallback de leitura: normalizedPayload.series)
  //   "Fornecedor"    -> supplier_code
  //   "Loja"          -> supplier_store
  //   "Dt. Receb."    -> event_date           (data efetiva de entrada — preferencial)
  //   "DT Emissao"    -> normalizedPayload.issueDate (fallback quando não há recebimento)
  //   "Status"        -> normalizedPayload.status
  //
  // Não há produto nesta fonte: productCode é NULL de propósito.
  // A SF1 é cabeçalho — ela não gera fato de custo sozinha, só qualifica a SD1.
  // ------------------------------------------------------------
  if (source === "SF1") {
    const x = row as Sf1FiscalRow;
    return { companyCode: null, branchCode: x.branch, productCode: null, aggregateProductCode: null, supplierCode: x.supplier || null, supplierStore: x.supplierStore || null, eventDate: x.receivedDate ?? x.issueDate, quantity: null, unitValue: null, warehouseCode: null, invoiceNumber: x.document || null, invoiceSeries: x.series || null, totalValue: null, normalizedPayload: x };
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
      randomUUID(),                     // 1  id
      batchId,                          // 2  batch_id
      startIndex + index + 1,           // 3  source_row_number
      mapped.companyCode,               // 4  company_code
      mapped.branchCode,                // 5  branch_code
      mapped.productCode,               // 6  product_code
      mapped.aggregateProductCode,      // 7  aggregate_product_code
      mapped.supplierCode,              // 8  supplier_code
      mapped.supplierStore,             // 9  supplier_store
      mapped.eventDate,                 // 10 event_date
      mapped.quantity,                  // 11 quantity
      mapped.unitValue,                 // 12 unit_value
      mapped.warehouseCode,             // 13 warehouse_code
      mapped.invoiceNumber,             // 14 invoice_number
      mapped.invoiceSeries,             // 15 invoice_series
      mapped.totalValue,                // 16 total_value
      asJson(raw),                      // 17 raw_payload
      asJson(mapped.normalizedPayload), // 18 normalized_payload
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