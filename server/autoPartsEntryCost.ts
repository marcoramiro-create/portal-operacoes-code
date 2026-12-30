import { classifyCfopCategory, type CfopCategory } from "./cfopCategory";
import { cleanSourceText, normalizeBranchCode, normalizeProductCode, parseSourceNumber } from "./operationalNormalization";

/**
 * Carteira de CFOPs aprovada em 10/12/2026.
 *
 * ATENÇÃO (30/12/2026): esta lista NÃO filtra mais nada. A regra do Marco é
 * que nenhum CFOP seja descartado — a classificação por categoria vive em
 * `cfopCategory.ts` e a leitura filtra por categoria. A lista fica aqui só
 * como referência histórica do que era considerado compra na primeira versão.
 */
export const AUTO_PARTS_ENTRY_CFOPS = [
  "1101", "1102", "1117", "1401", "1403", "1922", "2102", "2403",
] as const;

export type AutoPartsEntryRow = {
  sourceRowNumber: number;
  branchCode: string;
  warehouseCode: string;
  productCode: string;
  aggregateCode: string;
  effectiveDate: string;
  invoiceNumber: string;
  invoiceSeries: string;
  itemNumber: string;
  supplierCode: string;
  supplierStore: string;
  cfop: string;
  tes: string;
  quantity: number | string | null;
  unitValue: number | string | null;
  totalValue?: number | string | null;
};

export type EntryCostIssue = {
  sourceRowNumber: number;
  code: "DATA_INVALIDA" | "CHAVE_INCOMPLETA" | "VALOR_INVALIDO" | "DUPLICIDADE";
  message: string;
};

export type MonthlyEntryCost = {
  period: string;
  branchCode: string;
  warehouseCode: string;
  aggregateCode: string;
  productCode: string;
  cfopCategory: CfopCategory;
  quantity: number;
  totalValue: number;
  weightedAverageCost: number | null;
  sourceRowCount: number;
  loadedFromPreviousMonth: false;
};

export type EntryCostAnalysis = {
  rows: MonthlyEntryCost[];
  issues: EntryCostIssue[];
  acceptedRows: number;
  rejectedRows: number;
  duplicateRows: number;
  cfopsFound: string[];
  /** CFOPs que apareceram na origem e não estão na tabela oficial: ficam em OUTRAS. */
  unknownCfops: string[];
  /** Quantas linhas e quanto valor por categoria — o retrato de uma vez. */
  categorySummary: Record<string, { rows: number; totalValue: number }>;
};

function periodOf(date: string): string | null {
  const value = cleanSourceText(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.slice(0, 7) : null;
}

function numberOrNull(value: number | string | null | undefined): number | null {
  return typeof value === "number" ? (Number.isFinite(value) ? value : null) : parseSourceNumber(value);
}

function deduplicationKey(row: AutoPartsEntryRow): string {
  return [
    normalizeBranchCode(row.branchCode), cleanSourceText(row.invoiceNumber),
    cleanSourceText(row.invoiceSeries), normalizeProductCode(row.productCode),
    cleanSourceText(row.itemNumber), cleanSourceText(row.supplierCode),
    cleanSourceText(row.supplierStore), periodOf(row.effectiveDate) ?? cleanSourceText(row.effectiveDate),
  ].join("|");
}

/**
 * Calcula somente o custo fiscal de entrada. SB9 não participa desta função.
 * A data deve ser a data efetiva já resolvida pelo cruzamento SD1/SF1.
 */
export function calculateAutoPartsEntryCost(input: {
  rows: AutoPartsEntryRow[];
  branchCode?: string;
  aggregateCode?: string;
  productCode?: string;
}): EntryCostAnalysis {
  const grouped = new Map<string, MonthlyEntryCost>();
  const issues: EntryCostIssue[] = [];
  const seen = new Set<string>();
  const cfopsFound = new Set<string>();
  const unknownCfops = new Set<string>();
  const categorySummary: Record<string, { rows: number; totalValue: number }> = {};
  let acceptedRows = 0;
  let rejectedRows = 0;
  let duplicateRows = 0;

  const branchFilter = input.branchCode ? normalizeBranchCode(input.branchCode) : null;
  const aggregateFilter = input.aggregateCode ? cleanSourceText(input.aggregateCode) : null;
  const productFilter = input.productCode ? normalizeProductCode(input.productCode) : null;

  for (const row of input.rows) {
    const branchCode = normalizeBranchCode(row.branchCode);
    const productCode = normalizeProductCode(row.productCode);
    const aggregateCode = cleanSourceText(row.aggregateCode);
    const cfop = cleanSourceText(row.cfop);
    cfopsFound.add(cfop);

    if (branchFilter && branchCode !== branchFilter) continue;
    if (aggregateFilter && aggregateCode !== aggregateFilter) continue;
    if (productFilter && productCode !== productFilter) continue;

    // REGRA 30/12/2026: nenhum CFOP é descartado. A categoria viaja com o fato
    // e a leitura escolhe o indicador (compra / transferência / ...).
    const cfopCategory = classifyCfopCategory(cfop);
    if (cfopCategory === "OUTRAS" && cfop) unknownCfops.add(cfop);

    const period = periodOf(row.effectiveDate);
    if (!period) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "DATA_INVALIDA", message: "Data efetiva de entrada inválida ou ausente." });
      continue;
    }
    if (!branchCode || !productCode || !aggregateCode || !cleanSourceText(row.invoiceNumber) || !cleanSourceText(row.invoiceSeries)) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "CHAVE_INCOMPLETA", message: "Entrada sem filial, produto, agregado, documento ou série." });
      continue;
    }

    const quantity = numberOrNull(row.quantity);
    const totalValue = numberOrNull(row.totalValue);
    const unitValue = numberOrNull(row.unitValue);
    const value = totalValue ?? (quantity != null && unitValue != null ? quantity * unitValue : null);

    // Quantidade zero é legítima fora de compra/transferência: serviço (1933),
    // frete (1352/1353), energia (1253) e lançamento simbólico (1601/1602/1605)
    // têm valor sem quantidade. Descartá-los seria voltar a jogar dado fora.
    const needsPositiveQuantity = cfopCategory === "COMPRA" || cfopCategory === "TRANSFERENCIA";
    if (quantity == null || quantity < 0 || value == null || !Number.isFinite(value)) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "VALOR_INVALIDO", message: "Quantidade ou valor da entrada inválido." });
      continue;
    }
    if (needsPositiveQuantity && quantity <= 0) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "VALOR_INVALIDO", message: "Compra/transferência exige quantidade positiva para formar custo." });
      continue;
    }

    const uniqueKey = deduplicationKey(row);
    if (seen.has(uniqueKey)) {
      duplicateRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "DUPLICIDADE", message: "Linha repetida pela chave filial/documento/série/produto/item/fornecedor." });
      continue;
    }
    seen.add(uniqueKey);
    acceptedRows += 1;

    const summary = categorySummary[cfopCategory] ?? { rows: 0, totalValue: 0 };
    summary.rows += 1;
    summary.totalValue += value;
    categorySummary[cfopCategory] = summary;

    // A categoria entra na chave: compra e transferência têm preço de natureza
    // diferente e não podem ser ponderadas juntas. Já duas compras do mesmo
    // produto (1101 + 1102) somam no mesmo fato, porque o que se apura ali é o
    // preço de aquisição.
    const key = [branchCode, cleanSourceText(row.warehouseCode), aggregateCode, productCode, period, cfopCategory].join("|");
    const current = grouped.get(key) ?? {
      period, branchCode, warehouseCode: cleanSourceText(row.warehouseCode), aggregateCode, productCode, cfopCategory,
      quantity: 0, totalValue: 0, weightedAverageCost: null, sourceRowCount: 0, loadedFromPreviousMonth: false,
    };
    current.quantity += quantity;
    current.totalValue += value;
    current.weightedAverageCost = current.quantity > 0 ? current.totalValue / current.quantity : null;
    current.sourceRowCount += 1;
    grouped.set(key, current);
  }

  return {
    rows: [...grouped.values()].sort((a, b) => `${a.period}|${a.branchCode}|${a.aggregateCode}|${a.productCode}|${a.cfopCategory}`.localeCompare(`${b.period}|${b.branchCode}|${b.aggregateCode}|${b.productCode}|${b.cfopCategory}`)),
    issues,
    acceptedRows,
    rejectedRows,
    duplicateRows,
    cfopsFound: [...cfopsFound].sort(),
    unknownCfops: [...unknownCfops].sort(),
    categorySummary,
  };
}
