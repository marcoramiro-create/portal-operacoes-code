import { describe, expect, it } from "vitest";
import { reduceSb9ForAudit } from "../scripts/sb9AuditReducer";

describe("sb9AuditReducer", () => {
  it("remove BOM apenas do arquivo, preserva cabeçalho e códigos como texto", () => {
    const input = Buffer.from(
      "\uFEFFSB9 exportação\n\nFilial;Produto;Data Saldo;C Unit 1a M;Grupo;Cod. Produto;Descrição\n0101;00004088-MGT;31/01/2025;6,34;01;00004088-MGT;Peça çã\n0105;301010414-MGT1;28/02/2025;12,00;20;301010414-MGT1;Roda\n",
      "utf8",
    );
    const result = reduceSb9ForAudit("SB9 - nova.csv", input);

    expect(result.report.headerRow).toBe(3);
    expect(result.report.sourceColumns).toBe(7);
    expect(result.report.preservedColumns).toHaveLength(7);
    expect(result.report.discardedColumns).toEqual([]);
    expect(result.report.sourceRows).toBe(2);
    expect(result.report.validRows).toBe(2);
    expect(result.csv).toContain("00004088-MGT");
    expect(result.csv).toContain("301010414-MGT1");
    expect(result.csv).toContain("Peça çã");
    expect(result.csv.startsWith("\uFEFFFilial;Produto")).toBe(true);
  });

  it("preserva e audita código recebido em notação científica sem inventar conversão", () => {
    const input = "Filial;Produto;Data Saldo;C Unit 1a M\n0101;1E+11;31/01/2025;2,00\n";
    const result = reduceSb9ForAudit("SB9.csv", input);

    expect(result.report.validRows).toBe(1);
    expect(result.report.scientificCodeCount).toBe(1);
    expect(result.report.scientificCodeSamples[0]).toMatchObject({ column: "Produto", value: "1E+11" });
    expect(result.csv).toContain("1E+11");
    expect(result.csv).not.toContain("100000000000");
  });

  it("descarta e contabiliza somente linha com largura inválida", () => {
    const input = "Filial;Produto;Data Saldo;C Unit 1a M\n0101;ABC;31/01/2025;2,00\n0101;DEF;28/02/2025\n";
    const result = reduceSb9ForAudit("SB9.csv", input);

    expect(result.report.sourceRows).toBe(2);
    expect(result.report.validRows).toBe(1);
    expect(result.report.skippedRows).toBe(1);
    expect(result.report.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "INVALID_ROW_WIDTH", row: 3 }),
    ]));
  });

  it("processa a última linha mesmo sem quebra final", () => {
    const input = "Filial;Produto;Data Saldo;C Unit 1a M\n0101;ULTIMO-SUFIXO;31/03/2025;4,50";
    const result = reduceSb9ForAudit("SB9.csv", input);
    expect(result.report.validRows).toBe(1);
    expect(result.csv).toContain("ULTIMO-SUFIXO");
  });
});
