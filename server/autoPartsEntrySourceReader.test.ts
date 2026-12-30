import { describe, it, expect } from "vitest";
import { readAutoPartsEntryRows } from "./autoPartsEntrySourceReader";
type Data = {
  aggregates?: { productCode: string; aggregateCode: string }[];
  productTypes?: { productCode: string; productType: string }[];
  rows?: Record<string, unknown>[];
};
function makeClient(data: Data) {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql);
      if (sql.includes("product_aggregate_members")) return { rows: data.aggregates ?? [] };
      if (sql.includes("public.products")) return { rows: data.productTypes ?? [] };
      return { rows: data.rows ?? [] };
    },
  };
  return { client: client as never, calls };
}
function row(over: Record<string, unknown> = {}) {
  return {
    sourceRowNumber: 1, branchCode: "0303", warehouseCode: "01",
    productCode: "1000000456", aggregateCodeFromRow: "",
    effectiveDate: "2025-01-10", invoiceNumber: "000007303", invoiceSeries: "100",
    itemNumber: "0001", supplierCode: "000480", supplierStore: "01",
    cfop: "2102", tes: "", quantity: "64.000000", unitValue: "420.350000",
    totalValue: "26902.4", sf1Matched: true,
    ...over,
  };
}
const OPTIONS = { sd1BatchId: "sd1-batch", sf1BatchId: "sf1-batch" };
describe("readAutoPartsEntryRows", () => {
  it("exclui produto de tipo VN e NU, inclusive em minúsculas", async () => {
    const { client } = makeClient({
      productTypes: [
        { productCode: "1000000456", productType: "VN" },
        { productCode: "1000000457", productType: "nu" },
        { productCode: "1000000458", productType: "ME" },
      ],
      rows: [
        row({ sourceRowNumber: 1, productCode: "1000000456" }),
        row({ sourceRowNumber: 2, productCode: "1000000457" }),
        row({ sourceRowNumber: 3, productCode: "1000000458" }),
      ],
    });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.rows.map(x => x.productCode)).toEqual(["1000000458"]);
    expect(r.excludedProductType).toBe(2);
    expect(r.excludedWarehouse).toBe(0);
  });
  it("exclui armazém VN, tolerando espaços e minúsculas", async () => {
    const { client } = makeClient({
      rows: [row({ sourceRowNumber: 1, warehouseCode: " vn " }), row({ sourceRowNumber: 2 })],
    });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].sourceRowNumber).toBe(2);
    expect(r.excludedWarehouse).toBe(1);
  });
  it("produto sem agregado no SB1 soma em separado pelo próprio código", async () => {
    const { client } = makeClient({ aggregates: [], rows: [row({ productCode: "021146" })] });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.rows[0].aggregateCode).toBe("021146");
    expect(r.withoutAggregate).toBe(1);
  });
  it("produto com vínculo ativo usa o código do agregado", async () => {
    const { client } = makeClient({
      aggregates: [{ productCode: "1000000456", aggregateCode: "301010414-MGT" }],
      rows: [row()],
    });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.rows[0].aggregateCode).toBe("301010414-MGT");
    expect(r.withoutAggregate).toBe(0);
  });
  it("repassa devolução e quantidade zero ao motor (não filtra aqui)", async () => {
    const { client } = makeClient({
      rows: [
        row({ sourceRowNumber: 1, cfop: "1202" }),
        row({ sourceRowNumber: 2, cfop: "2202" }),
        row({ sourceRowNumber: 3, quantity: "0.000000", unitValue: "416.870000", totalValue: "416.87" }),
      ],
    });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[2].quantity).toBe("0.000000");
  });
  it("conta SF1 casado e não casado", async () => {
    const { client } = makeClient({
      rows: [row({ sourceRowNumber: 1, sf1Matched: true }), row({ sourceRowNumber: 2, sf1Matched: false })],
    });
    const r = await readAutoPartsEntryRows(client, OPTIONS);
    expect(r.sd1Rows).toBe(2);
    expect(r.sf1Matched).toBe(1);
    expect(r.sf1Unmatched).toBe(1);
  });
  // Guarda contra remoção silenciosa do fallback. Não prova o SQL: a prova é
  // a consulta de verificação sobre dado real (item 10.2).
  it("mantém o fallback de coluna vazia pelo normalized_payload no SQL", async () => {
    const { client, calls } = makeClient({ rows: [] });
    await readAutoPartsEntryRows(client, OPTIONS);
    const sql = calls.find(s => s.includes("sourceRowNumber")) ?? "";
    expect(sql).toContain("normalized_payload->>'warehouse'");
    expect(sql).toContain("normalized_payload->>'totalValue'");
    expect(sql).toContain("normalized_payload->>'document'");
    expect(sql).toContain("normalized_payload->>'series'");
  });
});