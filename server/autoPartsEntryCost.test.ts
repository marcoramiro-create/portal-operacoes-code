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

  it("NÃO descarta CFOP fora da carteira antiga: classifica e mantém (regra 30/12/2026)", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, quantity: 1, unitValue: "10", totalValue: "10", cfop: "5102" },
    ] });

    // 5102 é saída, não entrada: fica em OUTRAS, mas o dado NÃO é jogado fora.
    expect(result.acceptedRows).toBe(1);
    expect(result.rejectedRows).toBe(0);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.cfopCategory).toBe("OUTRAS");
  });

  it("classifica importação como COMPRA e transferência como TRANSFERENCIA", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, cfop: "3102", quantity: 260, totalValue: "274628,65" },
      { ...base, sourceRowNumber: 2, cfop: "1152", invoiceNumber: "0009", quantity: 10, totalValue: "1000" },
      { ...base, sourceRowNumber: 3, cfop: "1933", invoiceNumber: "0010", quantity: 0, totalValue: "5967,24" },
    ] });

    expect(result.acceptedRows).toBe(3);
    expect(result.rejectedRows).toBe(0);
    const porCategoria = new Map(result.rows.map(r => [r.cfopCategory, r]));
    expect(porCategoria.get("COMPRA")?.quantity).toBe(260);          // importação entra em COMPRA
    expect(porCategoria.get("TRANSFERENCIA")?.quantity).toBe(10);
    expect(porCategoria.get("NAO_MERCADORIA")?.totalValue).toBeCloseTo(5967.24, 2);
  });

  it("compra e transferência do mesmo produto no mês NÃO se somam (preços de natureza diferente)", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, cfop: "1102", quantity: 10, totalValue: "100" },
      { ...base, sourceRowNumber: 2, cfop: "1152", invoiceNumber: "0011", quantity: 10, totalValue: "500" },
    ] });

    expect(result.rows).toHaveLength(2);
    expect(result.rows.find(r => r.cfopCategory === "COMPRA")?.weightedAverageCost).toBeCloseTo(10, 6);
    expect(result.rows.find(r => r.cfopCategory === "TRANSFERENCIA")?.weightedAverageCost).toBeCloseTo(50, 6);
  });

  it("duas compras do mesmo produto no mês somam no mesmo fato (mesmo preço de aquisição)", () => {
    const result = calculateAutoPartsEntryCost({ rows: [
      { ...base, sourceRowNumber: 1, cfop: "1101", quantity: 10, totalValue: "100" },
      { ...base, sourceRowNumber: 2, cfop: "1102", invoiceNumber: "0012", quantity: 10, totalValue: "300" },
    ] });

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].cfopCategory).toBe("COMPRA");
    expect(result.rows[0].quantity).toBe(20);
    expect(result.rows[0].weightedAverageCost).toBeCloseTo(20, 6);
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
