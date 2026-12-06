import { describe, expect, it } from "vitest";
import { calculateAutoPartsEntryCost } from "./autoPartsEntryCost";

const base = {
  branchCode: "0303", warehouseCode: "01", productCode: "100000142456", aggregateCode: "301010414-MGT",
  effectiveDate: "2025-03-10", invoiceNumber: "000103043", invoiceSeries: "1", itemNumber: "01",
  supplierCode: "000123", supplierStore: "01", cfop: "2102", tes: "265", quantity: 0, unitValue: 0,
};

describe("calculateAutoPartsEntryCost", () => {
  it("calcula a média mensal ponderada pelo valor válido das entradas", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, quantity: 100, unitValue: "400,00", totalValue: "40000,00" },
      { ...base, sourceRowNumber: 2, invoiceNumber: "000103044", itemNumber: "02", quantity: 28, unitValue: "740,60", totalValue: "20736,80" },
    ] });

    expect(result.acceptedRows).toBe(2);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ period: "2025-03", quantity: 128, totalValue: 60736.8 });
    expect(result.rows[0].weightedAverageCost).toBeCloseTo(474.50625, 8);
  });

  it("rejeita CFOP fora do escopo e mantém os códigos como texto", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, branchCode: "303", productCode: "000001234", aggregateCode: "000045", cfop: "5102", quantity: 1, unitValue: "10" },
    ] });

    expect(result.acceptedRows).toBe(0);
    expect(result.rejectedRows).toBe(1);
    expect(result.issues[0]?.code).toBe("CFOP_NAO_APROVADO");
  });

  it("descarta repetição da mesma chave documental sem somar duas vezes", () => {
    const row = { ...base, sourceRowNumber: 1, quantity: 10, unitValue: "5", totalValue: "50" };
    const result = calculateAutoPartsEntryCost({ rows: [row, { ...row, sourceRowNumber: 99 }] });

    expect(result.acceptedRows).toBe(1);
    expect(result.duplicateRows).toBe(1);
    expect(result.rows[0]?.quantity).toBe(10);
    expect(result.issues.at(-1)?.code).toBe("DUPLICIDADE");
  });

  it("permite filtrar primeiro pela filial e pelo agregado", () => {
    const result = calculateAutoPartsEntryCost({
      branchCode: "0303",
      aggregateCode: "301010414-MGT",
      rows: [
        { ...base, sourceRowNumber: 1, quantity: 1, unitValue: "10", totalValue: "10" },
        { ...base, sourceRowNumber: 2, branchCode: "0101", invoiceNumber: "2", quantity: 2, unitValue: "20", totalValue: "40" },
      ],
    });

    expect(result.acceptedRows).toBe(1);
    expect(result.rows[0]?.branchCode).toBe("0303");
  });
});
