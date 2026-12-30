import { describe, expect, it } from "vitest";
import { calculateAutoPartsEntryCost, type AutoPartsEntryRow } from "./autoPartsEntryCost";

// ============================================================
// Regra de negócio fechada pelo Marco em 10/12/2026:
// "Mesmo produto, dois itens na mesma nota e no mesmo mês →
//  AGRUPAR E SOMAR."
//
// O que separa AGRUPAR de DESCARTAR é o itemNumber:
//   - itemNumber diferente  → chaves de deduplicação distintas,
//                             ambas aceitas, somadas no mesmo grupo
//                             [filial|armazém|agregado|produto|período]
//   - itemNumber igual      → chave idêntica, DUPLICIDADE, uma aceita
//
// Estes testes existem para que uma refatoração futura não derrube
// essa regra em silêncio: hoje ela só está garantida por leitura de
// código.
// ============================================================

function row(overrides: Partial<AutoPartsEntryRow> = {}): AutoPartsEntryRow {
  return {
    sourceRowNumber: 1,
    branchCode: "0303",
    warehouseCode: "01",
    productCode: "100000458614",
    aggregateCode: "100000458",
    effectiveDate: "2026-11-03",
    invoiceNumber: "000123",
    invoiceSeries: "1",
    itemNumber: "001",
    supplierCode: "F001",
    supplierStore: "01",
    cfop: "2102",
    tes: "265",
    quantity: 10,
    totalValue: 1000,
    ...overrides,
  };
}

describe("calculateAutoPartsEntryCost — agrupamento por item", () => {
  it("soma dois itens do mesmo produto na mesma nota em vez de descartar um", () => {
    const result = calculateAutoPartsEntryCost({
      rows: [
        row({ sourceRowNumber: 1, itemNumber: "001", quantity: 10, totalValue: 1000 }),
        row({ sourceRowNumber: 2, itemNumber: "002", quantity: 5, totalValue: 500 }),
      ],
    });

    // Nenhuma linha perdida como duplicidade: são itens diferentes.
    expect(result.acceptedRows).toBe(2);
    expect(result.duplicateRows).toBe(0);
    expect(result.rejectedRows).toBe(0);
    expect(result.issues).toHaveLength(0);

    // Um único grupo no mês, com quantidade e valor somados.
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      period: "2026-11",
      branchCode: "0303",
      warehouseCode: "01",
      aggregateCode: "100000458",
      productCode: "100000458614",
      quantity: 15,
      totalValue: 1500,
      sourceRowCount: 2,
      loadedFromPreviousMonth: false,
    });
    // Média ponderada = 1500 / 15.
    expect(result.rows[0]?.weightedAverageCost).toBe(100);
  });

  it("marca DUPLICIDADE quando a chave documental é idêntica, inclusive o item", () => {
    const result = calculateAutoPartsEntryCost({
      rows: [
        row({ sourceRowNumber: 1, itemNumber: "001", quantity: 10, totalValue: 1000 }),
        row({ sourceRowNumber: 2, itemNumber: "001", quantity: 10, totalValue: 1000 }),
      ],
    });

    expect(result.acceptedRows).toBe(1);
    expect(result.duplicateRows).toBe(1);
    expect(result.issues.map(i => i.code)).toEqual(["DUPLICIDADE"]);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.quantity).toBe(10);
  });

  it("mantém separados itens do mesmo produto em notas diferentes", () => {
    const result = calculateAutoPartsEntryCost({
      rows: [
        row({ sourceRowNumber: 1, invoiceNumber: "000123", itemNumber: "001", quantity: 10, totalValue: 1000 }),
        row({ sourceRowNumber: 2, invoiceNumber: "000124", itemNumber: "001", quantity: 4, totalValue: 600 }),
      ],
    });

    // Deduplicação distinta (documento diferente), mas mesmo grupo no mês.
    expect(result.acceptedRows).toBe(2);
    expect(result.duplicateRows).toBe(0);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.quantity).toBe(14);
    expect(result.rows[0]?.totalValue).toBe(1600);
    expect(result.rows[0]?.weightedAverageCost).toBeCloseTo(1600 / 14, 10);
  });

  it("mantém o CFOP fora do escopo antigo, classificado em OUTRAS (regra 30/12/2026)", () => {
    const result = calculateAutoPartsEntryCost({
      rows: [row({ cfop: "5102" })],
    });

    // A regra mudou: o dado não é descartado. 5102 é saída (não entrada),
    // então cai em OUTRAS — mas o fato existe e é auditável.
    expect(result.acceptedRows).toBe(1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.cfopCategory).toBe("OUTRAS");
    expect(result.cfopsFound).toEqual(["5102"]);
  });
});