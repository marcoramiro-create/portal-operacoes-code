import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reduceProtheusFile } from "../scripts/protheusBatchReducer";

describe("protheusBatchReducer", () => {
  it("seleciona somente o schema, preserva códigos e remove BOM apenas do cabeçalho", async () => {
    const dir = await mkdtemp(join(tmpdir(), "protheus-reducer-"));
    const source = join(dir, "SB1 - teste.csv");
    const output = join(dir, "out");
    await writeFile(source, "\uFEFFGrupo;Cod Agregado;Codigo;Descricao;Tipo;Coluna Extra\n0001;00099;000000123-MGT;Produto;ME;descartar\n", "utf8");

    const report = await reduceProtheusFile({ source: "SB1", sourceFile: source, outputDirectory: output });
    const csv = await readFile(report.outputFile, "utf8");

    expect(report.validRows).toBe(1);
    expect(report.skippedRows).toBe(0);
    expect(report.scientificCodeCount).toBe(0);
    expect(report.discardedColumns).toContain("Coluna Extra");
    expect(csv).toContain("Codigo;Descricao");
    expect(csv).toContain("000000123-MGT;Produto");
    expect(csv).not.toContain("descartar");
    await rm(dir, { recursive: true, force: true });
  });

  it("audita E+11 recebido na origem sem converter nem inventar o código", async () => {
    const dir = await mkdtemp(join(tmpdir(), "protheus-reducer-"));
    const source = join(dir, "SD1 - teste.csv");
    const output = join(dir, "out");
    await writeFile(source, "Filial;Item NF;Produto;Desc.Produto;Unidade;Quantidade;Vlr.Unitario;Vlr.Total;Documento;DT Emissao;Forn/Cliente;Loja\n0101;001;1E+11;Produto;UN;2;10;20;0001;01/01/2026;000001;01\n", "utf8");

    const report = await reduceProtheusFile({ source: "SD1", sourceFile: source, outputDirectory: output });
    const csv = await readFile(report.outputFile, "utf8");

    expect(report.scientificCodeCount).toBe(1);
    expect(report.scientificCodeSamples[0]).toMatchObject({ column: "Produto", value: "1E+11" });
    expect(csv).toContain("1E+11");
    await rm(dir, { recursive: true, force: true });
  });

  it("contabiliza linha com largura inválida e processa a linha seguinte", async () => {
    const dir = await mkdtemp(join(tmpdir(), "protheus-reducer-"));
    const source = join(dir, "SB9 - teste.csv");
    const output = join(dir, "out");
    await writeFile(source, "Filial;Produto;Armazem;Data Saldo;C Unit 1a M;C Unit 2a M;C Unit 3a M;C Unit 4a M;C Unit 5a M;Qtd.Inic.Mes;Sld.Ini.Mes;Grupo;Cod. Produto;Custo Stand.;R Unitario\n0101;ABC;01;31/01/2026;1;2;3;4;5;2;2;0001;ABC;0;9\n0101;DEF;01;28/02/2026;1\n0101;GHI;01;31/03/2026;1;2;3;4;5;2;2;0001;GHI;0;9", "utf8");

    const report = await reduceProtheusFile({ source: "SB9", sourceFile: source, outputDirectory: output });
    const csv = await readFile(report.outputFile, "utf8");

    expect(report.sourceRows).toBe(3);
    expect(report.validRows).toBe(2);
    expect(report.skippedRows).toBe(1);
    expect(report.issues.some(issue => issue.code === "INVALID_ROW_WIDTH")).toBe(true);
    expect(csv.split("\n")[0]).toContain("C Unit 1a M");
    expect(csv.split("\n")[0]).not.toContain("C Unit 2a M");
    expect(csv).toContain("1;2;2;0001;ABC;0;9");
    await rm(dir, { recursive: true, force: true });
  });
});
