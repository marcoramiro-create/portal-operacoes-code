import { describe, expect, it } from "vitest";
import { parseSd1Fiscal, parseSf1Fiscal, parseSf4Fiscal, resolveFiscalEntries } from "./autoPartsEntrySourceParsers";

describe("autoPartsEntrySourceParsers", () => {
  const sd1 = [
    "Filial;Item NF;Produto;Quantidade;Vlr.Unitario;Vlr.Total;Forn/Cliente;Loja;Documento;Serie;DT Emissao;Armazem;DT Digitacao;Cod. Fiscal;Tipo Entrada;Custo Moeda1",
    "0303;001;100000458614;10;100,00;1000,00;F001;01;000123;1;01/11/2026;01;02/11/2026;2102;265;95,00",
  ].join("\n");
  const sf1 = [
    "Filial;Numero;Serie;Dt. Receb.;Fornecedor;Loja;DT Emissao;Status",
    "0303;000123;1;03/11/2026;F001;01;01/11/2026;OK",
  ].join("\n");
  const sf4 = [
    "Filial;Cod. do Tipo;Tipo do TES;Cod. Fiscal;CFOP Estend;Atu.Estoque;Atu.Pr.Compr",
    "03;265;Entrada;2102;2102;S;S",
  ].join("\n");

  it("preserva códigos e lê o cabeçalho reduzido SD1", () => {
    const result = parseSd1Fiscal(sd1);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ branch: "0303", productCode: "100000458614", document: "000123", tes: "265", cfop: "2102" });
    expect(result.rows[0]?.quantity).toBe(10);
  });

  it("resolve a data efetiva pela SF1 e a regra TES pela SF4", () => {
    const resolved = resolveFiscalEntries(parseSd1Fiscal(sd1).rows, parseSf1Fiscal(sf1).rows, parseSf4Fiscal(sf4).rows);
    expect(resolved.rows[0]).toMatchObject({ effectiveDate: "2026-11-03", sf1Matched: true, sf4Matched: true, auditIssues: [] });
  });

  it("registra ausência de SF1, TES e CFOP sem inventar substituição", () => {
    const altered = sd1.replace("2102;265", ";");
    const resolved = resolveFiscalEntries(parseSd1Fiscal(altered).rows, [], []);
    expect(resolved.rows[0]?.effectiveDate).toBe("2026-11-01");
    expect(resolved.rows[0]?.auditIssues).toEqual(expect.arrayContaining(["SD1_SEM_SF1", "SD1_SEM_TES", "SD1_SEM_CFOP"]));
    expect(resolved.rows[0]?.sf4Matched).toBe(false);
  });
});
