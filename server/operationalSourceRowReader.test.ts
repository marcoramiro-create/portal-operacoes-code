import { describe, expect, it } from "vitest";
import { createOperationalSourceRowReader, OPERATIONAL_SOURCE_KINDS } from "./operationalSourceRowReader";

// ============================================================
// Este teste protege UMA coisa: a lista de fontes vai para o
// Postgres como um único parâmetro em ANY($1::text[]), e não
// como 7 (ou 9) parâmetros separados.
//
// ATUALIZADO 16/12/2026: a asserção deixa de repetir a lista de
// fontes em literal e passa a comparar com OPERATIONAL_SOURCE_KINDS
// importado. Motivo: com SD1/SF1 acrescentadas na Etapa 1, o
// literal antigo (7 fontes) acusava diferença a cada fonte nova,
// sem que houvesse defeito. Comparando com a constante, o teste
// segue válido e continua falhando de verdade se o formato do
// parâmetro mudar.
// ============================================================

describe("operationalSourceRowReader", () => {
  it("passa as fontes como um único array para ANY($1::text[])", async () => {
    let params: unknown[] = [];
    const reader = createOperationalSourceRowReader({
      query: async (_sql, values) => { params = values ?? []; return { rows: [] }; },
    });
    await reader.listLatestProcessedBatchIds();

    // Um único parâmetro: o array de fontes.
    expect(params).toHaveLength(1);
    expect(Array.isArray(params[0])).toBe(true);

    // O conteúdo é exatamente a lista oficial, na mesma ordem.
    expect(params[0]).toEqual([...OPERATIONAL_SOURCE_KINDS]);
  });

  it("inclui SD1 e SF1 na lista de fontes", () => {
    // Regra de negócio (Etapa 1, 14/12/2026): sem SD1 e SF1 nesta
    // lista, as reduzidas fiscais do OneDrive não entram no banco.
    expect(OPERATIONAL_SOURCE_KINDS).toContain("SD1");
    expect(OPERATIONAL_SOURCE_KINDS).toContain("SF1");
  });
});