import { describe, expect, it, vi } from "vitest";
import { calculateFileHash, importCatalogRows, importOperationalRows } from "./operationalImportService";
describe("importCatalogRows", () => {
  it("gera hash estável", () => expect(calculateFileHash("abc")).toBe(calculateFileHash("abc")));
  it("grava lote e payload em transação", async () => {
    const queries: string[] = [];
    // CORREÇÃO 10/12/2026: o mock antigo devolvia { rows: [] } para TODA query,
    // inclusive para o insert de products. materializeSb1 lê product.rows[0].id
    // e quebrava. O teste estava latente (nunca rodou — o arquivo falhava antes).
    // Agora cada insert devolve o id que o código real devolveria.
    const client = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        if (sql.startsWith("select id")) return { rows: [] };
        if (sql.includes("insert into public.products")) return { rows: [{ id: "product-1" }] };
        if (sql.includes("insert into public.product_aggregates")) return { rows: [{ id: "aggregate-1" }] };
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = { connect: vi.fn(async () => client) } as any;
    const row = { productCode: "00000136-MGT", normalizedProductCode: "00000136-MGT", aggregateProductCode: "00000136", normalizedAggregateProductCode: "00000136", description: "Produto", type: "ME", family: "", subfamily: "", ncm: "", inclusionDate: "" };
    const result = await importCatalogRows({ pool, sourceKind: "SB1", fileName: "sb1.csv", content: "abc", rows: [row] });
    expect(result.rowCount).toBe(1);
    expect(queries[0]).toBe("begin");
    expect(queries.some(x => x.startsWith("insert into public.operational_source_rows"))).toBe(true);
    expect(queries.at(-1)).toBe("commit");
  });
});
// ============================================================
// ADITIVO 10/12/2026 — cobertura de importOperationalRows.
// Antes desta data não havia NENHUM teste para esta função
// (que já era usada por SB9, FECHAMENTO_ESTOQUE e ENTRADA_NF).
//
// ATUALIZAÇÃO 30/12/2026: o insert de operational_source_rows voltou a
// gravar 18 colunas (restauradas warehouse_code, invoice_number,
// invoice_series e total_value). O IDX e o seletor do insert acompanham.
// ============================================================
describe("importOperationalRows", () => {
  // Ordem dos 18 parâmetros do insert em operational_source_rows:
  // 0 id | 1 batch_id | 2 source_row_number | 3 company_code | 4 branch_code
  // 5 product_code | 6 aggregate_product_code | 7 supplier_code | 8 supplier_store
  // 9 event_date | 10 quantity | 11 unit_value | 12 warehouse_code
  // 13 invoice_number | 14 invoice_series | 15 total_value
  // 16 raw_payload | 17 normalized_payload
  const IDX = { branch: 4, product: 5, aggregate: 6, eventDate: 9, quantity: 10, warehouse: 12, invoice: 13, series: 14, total: 15, normalized: 17 } as const;
  function createPool() {
    const queries: string[] = [];
    const params: unknown[][] = [];
    const client = { query: vi.fn(async (sql: string, values?: unknown[]) => { queries.push(sql); if (values) params.push(values); return { rows: [] }; }), release: vi.fn() };
    return { pool: { connect: vi.fn(async () => client) } as any, queries, params };
  }
  // Seleciona APENAS o insert de source_rows (18 colunas), não o insert do lote (6).
  function sourceRowValues(params: unknown[][]): unknown[] {
    const found = params.find(values => values.length === 18);
    if (!found) throw new Error("Nenhum insert de operational_source_rows foi executado.");
    return found;
  }
  it("grava lote SD1 e mapeia filial, produto, data e payload", async () => {
    const { pool, queries, params } = createPool();
    const row = { source: "SD1" as const, rowNumber: 2, branch: "0105", productCode: "00000136", item: "1", document: "12345", series: "1", supplier: "000123", supplierStore: "01", warehouse: "01", issueDate: "2026-01-10", digitizedDate: "2026-01-11", quantity: 10, unitValue: 5, totalValue: 50, cfop: "1101", tes: "T01", costCurrency1: null, raw: {} };
    const result = await importOperationalRows({ pool, sourceKind: "SD1", fileName: "SD1-resumida.csv", content: "abc", rows: [row] });
    expect(result.rowCount).toBe(1);
    expect(result.status).toBe("processed");
    expect(queries[0]).toBe("begin");
    expect(queries.some(x => x.includes("insert into public.operational_source_rows"))).toBe(true);
    expect(queries.at(-1)).toBe("commit");
    const values = sourceRowValues(params);
    expect(values[IDX.branch]).toBe("0105");
    expect(values[IDX.product]).toBe("00000136");
    expect(values[IDX.eventDate]).toBe("2026-01-10"); // data de EMISSÃO na SD1
    expect(values[IDX.quantity]).toBe(10);
    // aggregate_product_code fica NULL de propósito: a SD1 não carrega agregado.
    expect(values[IDX.aggregate]).toBeNull();
    // CORREÇÃO 30/12/2026: documento, série, armazém e total voltam a ser colunas da tabela
    // (e continuam no normalized_payload, que é o fallback de leitura dos lotes antigos).
    expect(values[IDX.warehouse]).toBe("01");
    expect(values[IDX.invoice]).toBe("12345");
    expect(values[IDX.series]).toBe("1");
    expect(values[IDX.total]).toBe(50);
    expect(JSON.parse(String(values[IDX.normalized])).document).toBe("12345");
  });
  it("grava lote SF1 com productCode nulo e data de recebimento", async () => {
    const { pool, queries, params } = createPool();
    const row = { source: "SF1" as const, rowNumber: 2, branch: "0105", document: "12345", series: "1", supplier: "000123", supplierStore: "01", receivedDate: "2026-01-12", issueDate: "2026-01-10", status: "02", raw: {} };
    const result = await importOperationalRows({ pool, sourceKind: "SF1", fileName: "SF1-resumida.csv", content: "abc", rows: [row] });
    expect(result.rowCount).toBe(1);
    expect(queries.at(-1)).toBe("commit");
    const values = sourceRowValues(params);
    // SF1 é cabeçalho: não gera produto.
    expect(values[IDX.product]).toBeNull();
    expect(values[IDX.aggregate]).toBeNull();
    expect(values[IDX.quantity]).toBeNull();
    // eventDate da SF1 é o RECEBIMENTO (preferencial), não a emissão.
    expect(values[IDX.eventDate]).toBe("2026-01-12");
    expect(JSON.parse(String(values[IDX.normalized])).status).toBe("02");
  });
  it("faz rollback e propaga erro quando a chave de deduplicação já existe", async () => {
    const queries: string[] = [];
    const client = { query: vi.fn(async (sql: string) => { queries.push(sql); return sql.startsWith("select id") ? { rows: [{ id: "existente" }] } : { rows: [] }; }), release: vi.fn() };
    const pool = { connect: vi.fn(async () => client) } as any;
    await expect(importOperationalRows({ pool, sourceKind: "SD1", fileName: "dup.csv", content: "abc", rows: [] })).rejects.toThrow();
    expect(queries).toContain("rollback");
  });
  it("mantém a regressão: fonte declarada e não mapeada continua lançando", async () => {
    const { pool } = createPool();
    await expect(
      importOperationalRows({ pool, sourceKind: "PEDIDO_COMPRA", fileName: "x.csv", content: "abc", rows: [{ qualquer: 1 }] }),
    ).rejects.toThrow(/não suportada/i);
  });
});