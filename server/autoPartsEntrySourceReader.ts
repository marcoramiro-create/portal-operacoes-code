import type { Client } from "pg";
import { normalizeProductCode } from "./operationalNormalization";
import type { AutoPartsEntryRow } from "./autoPartsEntryCost";
export type AutoPartsEntryReaderOptions = {
  sd1BatchId: string;
  sf1BatchId: string;
  branchCode?: string;
};
export type AutoPartsEntryReadResult = {
  rows: AutoPartsEntryRow[];
  sd1Rows: number;
  sf1Matched: number;
  sf1Unmatched: number;
  withoutAggregate: number;
  excludedProductType: number;
  excludedWarehouse: number;
};
type Queryable = Pick<Client, "query">;
/**
 * Decisões do Marco (29/12/2026):
 *  - Produto com tipo VN ou NU NÃO entra no projeto (excluído neste leitor).
 *  - Linha com armazém VN NÃO entra no projeto (excluída neste leitor).
 *  - Produto sem agregado no SB1 soma em separado: aggregateCode = próprio código.
 *  - Devoluções (1202/2202) e linhas com quantidade zero continuam rejeitadas
 *    pelo motor (autoPartsEntryCost.ts); nada muda aqui.
 *
 * CORREÇÃO 30/12/2026 (achado de auditoria): o leitor tolera as DUAS origens de lote —
 * coluna preenchida (lote antigo/script operationalSummaryImport) e coluna vazia com o dado
 * só em normalized_payload (lote da tela antes da correção do insert).
 *   warehouse_code   -> normalized_payload->>'warehouse'
 *   total_value      -> normalized_payload->>'totalValue'
 *   invoice_number   -> normalized_payload->>'document'
 *   invoice_series   -> normalized_payload->>'series'
 */
const EXCLUDED_PRODUCT_TYPES = new Set(["VN", "NU"]);
const EXCLUDED_WAREHOUSE_CODES = new Set(["VN"]);
/**
 * Lê os lotes SD1/SF1 já gravados em operational_source_rows e devolve as
 * linhas no contrato de calculateAutoPartsEntryCost.
 *
 * Mapa de origem (SD1 -> campo do contrato):
 *   branch_code                 -> branchCode
 *   warehouse_code              -> warehouseCode
 *   product_code                -> productCode
 *   SB1 (products -> product_aggregate_members -> product_aggregates) -> aggregateCode
 *   SF1.event_date ?? SD1.event_date -> effectiveDate (data efetiva de entrada)
 *   invoice_number              -> invoiceNumber
 *   invoice_series              -> invoiceSeries
 *   normalized_payload.item     -> itemNumber
 *   supplier_code               -> supplierCode
 *   supplier_store              -> supplierStore
 *   normalized_payload.cfop     -> cfop
 *   normalized_payload.tes      -> tes
 *   quantity / unit_value / total_value -> quantity / unitValue / totalValue
 *
 * Chave SD1 x SF1: filial | documento | série | fornecedor | loja
 * (a mesma de resolveFiscalEntries em autoPartsEntrySourceParsers.ts).
 *
 * O agregado vem do cadastro SB1 (não da SD1). O vínculo é feito pelo
 * código de produto NORMALIZADO (sem zero à esquerda), porque products
 * guarda o código cru da SB1 e a SD1 guarda o normalizado.
 * Sem vínculo ativo: aggregateCode = productCode (soma em separado).
 */
const READ_ROWS_SQL = `
with sf1 as (
  select branch_code,
         coalesce(nullif(invoice_number, ''), normalized_payload->>'document', '') as invoice_number,
         coalesce(nullif(invoice_series, ''), normalized_payload->>'series', '') as invoice_series,
         supplier_code, supplier_store, event_date
    from public.operational_source_rows
   where batch_id = $2
)
select r.source_row_number as "sourceRowNumber",
       coalesce(r.branch_code, '') as "branchCode",
       coalesce(nullif(r.warehouse_code, ''), r.normalized_payload->>'warehouse', '') as "warehouseCode",
       coalesce(r.product_code, '') as "productCode",
       coalesce(r.aggregate_product_code, '') as "aggregateCodeFromRow",
       coalesce(s.event_date, r.event_date)::text as "effectiveDate",
       coalesce(nullif(r.invoice_number, ''), r.normalized_payload->>'document', '') as "invoiceNumber",
       coalesce(nullif(r.invoice_series, ''), r.normalized_payload->>'series', '') as "invoiceSeries",
       coalesce(r.normalized_payload->>'item', '') as "itemNumber",
       coalesce(r.supplier_code, '') as "supplierCode",
       coalesce(r.supplier_store, '') as "supplierStore",
       coalesce(r.normalized_payload->>'cfop', '') as "cfop",
       coalesce(r.normalized_payload->>'tes', '') as "tes",
       r.quantity::text as "quantity",
       r.unit_value::text as "unitValue",
       coalesce(r.total_value, nullif(r.normalized_payload->>'totalValue', '')::numeric)::text as "totalValue",
       (s.event_date is not null) as "sf1Matched"
  from public.operational_source_rows r
  left join sf1 s
    on s.branch_code = r.branch_code
   and s.invoice_number = coalesce(nullif(r.invoice_number, ''), r.normalized_payload->>'document', '')
   and s.invoice_series = coalesce(nullif(r.invoice_series, ''), r.normalized_payload->>'series', '')
   and s.supplier_code is not distinct from r.supplier_code
   and s.supplier_store is not distinct from r.supplier_store
 where r.batch_id = $1
`;
const READ_AGGREGATES_SQL = `
select p.product_code as "productCode",
       a.aggregate_code as "aggregateCode"
  from public.product_aggregate_members m
  join public.products p on p.id = m.product_id
  join public.product_aggregates a on a.id = m.aggregate_id
 where m.active = true
`;
const READ_PRODUCT_TYPES_SQL = `
select product_code as "productCode",
       coalesce(product_type, '') as "productType"
  from public.products
`;
export async function readAutoPartsEntryRows(
  client: Queryable,
  options: AutoPartsEntryReaderOptions,
): Promise<AutoPartsEntryReadResult> {
  // Mapa produto -> agregado pelo código normalizado (products guarda o cru).
  const aggregateRows = await client.query<{ productCode: string; aggregateCode: string }>(READ_AGGREGATES_SQL);
  const aggregateByProduct = new Map<string, string>();
  for (const row of aggregateRows.rows) {
    aggregateByProduct.set(normalizeProductCode(row.productCode), row.aggregateCode);
  }
  // Mapa produto -> tipo (VN / NU / ...), também pelo código normalizado.
  const productTypeRows = await client.query<{ productCode: string; productType: string }>(READ_PRODUCT_TYPES_SQL);
  const productTypeByCode = new Map<string, string>();
  for (const row of productTypeRows.rows) {
    productTypeByCode.set(normalizeProductCode(row.productCode), row.productType.trim().toUpperCase());
  }
  const params: unknown[] = [options.sd1BatchId, options.sf1BatchId];
  let branchFilter = "";
  if (options.branchCode) {
    params.push(options.branchCode);
    branchFilter = " and r.branch_code = $3";
  }
  const result = await client.query<{
    sourceRowNumber: number;
    branchCode: string;
    warehouseCode: string;
    productCode: string;
    aggregateCodeFromRow: string;
    effectiveDate: string | null;
    invoiceNumber: string;
    invoiceSeries: string;
    itemNumber: string;
    supplierCode: string;
    supplierStore: string;
    cfop: string;
    tes: string;
    quantity: string | null;
    unitValue: string | null;
    totalValue: string | null;
    sf1Matched: boolean;
  }>(`${READ_ROWS_SQL}${branchFilter} order by r.source_row_number`, params);
  const rows: AutoPartsEntryRow[] = [];
  let sf1Matched = 0;
  let withoutAggregate = 0;
  let excludedProductType = 0;
  let excludedWarehouse = 0;
  for (const row of result.rows) {
    if (row.sf1Matched) sf1Matched += 1;
    const normalizedCode = normalizeProductCode(row.productCode);
    const productType = productTypeByCode.get(normalizedCode) ?? "";
    // Decisão 3 (29/12/2026): tipo de produto VN ou NU não entra no projeto.
    if (EXCLUDED_PRODUCT_TYPES.has(productType)) {
      excludedProductType += 1;
      continue;
    }
    // Decisão 5 (29/12/2026): armazém VN não entra no projeto.
    const warehouseCode = (row.warehouseCode || "").trim().toUpperCase();
    if (EXCLUDED_WAREHOUSE_CODES.has(warehouseCode)) {
      excludedWarehouse += 1;
      continue;
    }
    // Agregado pelo vínculo ativo do SB1; sem vínculo, soma em separado pelo próprio código (decisão 4).
    const linked = aggregateByProduct.get(normalizedCode) ?? "";
    const aggregateCode = linked || row.productCode || row.aggregateCodeFromRow || "";
    if (!linked) withoutAggregate += 1;
    rows.push({
      sourceRowNumber: row.sourceRowNumber,
      branchCode: row.branchCode,
      warehouseCode: row.warehouseCode,
      productCode: row.productCode,
      aggregateCode,
      effectiveDate: row.effectiveDate ?? "",
      invoiceNumber: row.invoiceNumber,
      invoiceSeries: row.invoiceSeries,
      itemNumber: row.itemNumber,
      supplierCode: row.supplierCode,
      supplierStore: row.supplierStore,
      cfop: row.cfop,
      tes: row.tes,
      quantity: row.quantity,
      unitValue: row.unitValue,
      totalValue: row.totalValue,
    });
  }
  return {
    rows,
    sd1Rows: result.rows.length,
    sf1Matched,
    sf1Unmatched: result.rows.length - sf1Matched,
    withoutAggregate,
    excludedProductType,
    excludedWarehouse,
  };
}