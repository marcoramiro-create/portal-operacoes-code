import { cleanSourceText, normalizeBranchCode, normalizeProductCode, parseSourceNumber } from "./operationalNormalization";

export const AUTO_PARTS_ENTRY_CFOPS = [
  "1101", "1102", "1117", "1401", "1403", "1922", "2102", "2403",
] as const;

const ALLOWED_CFOPS = new Set<string>(AUTO_PARTS_ENTRY_CFOPS);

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
  code: "CFOP_NAO_APROVADO" | "DATA_INVALIDA" | "CHAVE_INCOMPLETA" | "VALOR_INVALIDO" | "DUPLICIDADE";
  message: string;
};

export type MonthlyEntryCost = {
  period: string;
  branchCode: string;
  warehouseCode: string;
  aggregateCode: string;
  productCode: string;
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

    const period = periodOf(row.effectiveDate);
    if (!ALLOWED_CFOPS.has(cfop)) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "CFOP_NAO_APROVADO", message: `CFOP ${cfop || "vazio"} fora do escopo de entradas.` });
      continue;
    }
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
    if (quantity == null || quantity <= 0 || value == null || !Number.isFinite(value)) {
      rejectedRows += 1;
      issues.push({ sourceRowNumber: row.sourceRowNumber, code: "VALOR_INVALIDO", message: "Quantidade deve ser positiva e o valor da entrada deve ser válido." });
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

    const key = [branchCode, cleanSourceText(row.warehouseCode), aggregateCode, productCode, period].join("|");
    const current = grouped.get(key) ?? {
      period, branchCode, warehouseCode: cleanSourceText(row.warehouseCode), aggregateCode, productCode,
      quantity: 0, totalValue: 0, weightedAverageCost: null, sourceRowCount: 0, loadedFromPreviousMonth: false,
    };
    current.quantity += quantity;
    current.totalValue += value;
    current.weightedAverageCost = current.quantity > 0 ? current.totalValue / current.quantity : null;
    current.sourceRowCount += 1;
    grouped.set(key, current);
  }

  return {
    rows: [...grouped.values()].sort((a, b) => `${a.period}|${a.branchCode}|${a.aggregateCode}|${a.productCode}`.localeCompare(`${b.period}|${b.branchCode}|${b.aggregateCode}|${b.productCode}`)),
    issues,
    acceptedRows,
    rejectedRows,
    duplicateRows,
    cfopsFound: [...cfopsFound].sort(),
  };
}
