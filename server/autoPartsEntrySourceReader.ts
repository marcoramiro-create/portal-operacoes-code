import type { Client } from "pg";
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
};

type Queryable = Pick<Client, "query">;

/**
 * Lê os lotes SD1/SF1 já gravados em operational_source_rows e devolve as
 * linhas no contrato de calculateAutoPartsEntryCost.
 *
 * Mapa de origem (SD1 -> campo do contrato):
 *   branch_code                 -> branchCode
 *   warehouse_code              -> warehouseCode
 *   product_code                -> productCode
 *   products/product_aggregate_members -> aggregateCode (SB1; não vem da SD1)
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
 */
const READ_ROWS_SQL = `
with sf1 as (
  select branch_code, invoice_number, invoice_series, supplier_code, supplier_store, event_date
    from public.operational_source_rows
   where batch_id = $2
)
select r.source_row_number as "sourceRowNumber",
       coalesce(r.branch_code, '') as "branchCode",
       coalesce(r.warehouse_code, '') as "warehouseCode",
       coalesce(r.product_code, '') as "productCode",
       coalesce(agg.aggregate_code, r.aggregate_product_code, '') as "aggregateCode",
       coalesce(s.event_date, r.event_date)::text as "effectiveDate",
       coalesce(r.invoice_number, '') as "invoiceNumber",
       coalesce(r.invoice_series, '') as "invoiceSeries",
       coalesce(r.normalized_payload->>'item', '') as "itemNumber",
       coalesce(r.supplier_code, '') as "supplierCode",
       coalesce(r.supplier_store, '') as "supplierStore",
       coalesce(r.normalized_payload->>'cfop', '') as "cfop",
       coalesce(r.normalized_payload->>'tes', '') as "tes",
       r.quantity::text as "quantity",
       r.unit_value::text as "unitValue",
       r.total_value::text as "totalValue",
       (s.event_date is not null) as "sf1Matched"
  from public.operational_source_rows r
  left join sf1 s
    on s.branch_code = r.branch_code
   and s.invoice_number = r.invoice_number
   and s.invoice_series is not distinct from r.invoice_series
   and s.supplier_code is not distinct from r.supplier_code
   and s.supplier_store is not distinct from r.supplier_store
  left join public.products p
    on p.product_code = r.product_code
  left join lateral (
    select a.aggregate_code
      from public.product_aggregate_members m
      join public.product_aggregates a on a.id = m.aggregate_id
     where m.product_id = p.id
       and m.active = true
     order by m.valid_to nulls first
     limit 1
  ) agg on true
 where r.batch_id = $1
`;

export async function readAutoPartsEntryRows(
  client: Queryable,
  options: AutoPartsEntryReaderOptions,
): Promise<AutoPartsEntryReadResult> {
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
    aggregateCode: string;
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
  for (const row of result.rows) {
    if (row.sf1Matched) sf1Matched += 1;
    if (!row.aggregateCode) withoutAggregate += 1;
    rows.push({
      sourceRowNumber: row.sourceRowNumber,
      branchCode: row.branchCode,
      warehouseCode: row.warehouseCode,
      productCode: row.productCode,
      aggregateCode: row.aggregateCode,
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
  };
}