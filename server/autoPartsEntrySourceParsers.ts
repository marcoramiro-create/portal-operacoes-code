import { cleanSourceText, normalizeBranchCode, normalizeProductCode, parseSourceNumber } from "./operationalNormalization";

export type FiscalReducedKind = "SD1" | "SF1" | "SF4";
export type FiscalIssue = { row: number; source: FiscalReducedKind; field: string; message: string };
export type ParsedFiscalRows<T> = {
  rows: T[];
  sourceRows: number;
  skippedRows: number;
  duplicateRows: number;
  issues: FiscalIssue[];
  header: string[];
  delimiter: ";" | ",";
};

export type Sd1FiscalRow = {
  source: "SD1";
  rowNumber: number;
  branch: string;
  productCode: string;
  item: string;
  document: string;
  series: string;
  supplier: string;
  supplierStore: string;
  warehouse: string;
  issueDate: string | null;
  digitizedDate: string | null;
  quantity: number | null;
  unitValue: number | null;
  totalValue: number | null;
  cfop: string;
  tes: string;
  costCurrency1: number | null;
  raw: Record<string, string>;
};

export type Sf1FiscalRow = {
  source: "SF1";
  rowNumber: number;
  branch: string;
  document: string;
  series: string;
  supplier: string;
  supplierStore: string;
  receivedDate: string | null;
  issueDate: string | null;
  status: string;
  raw: Record<string, string>;
};

export type Sf4FiscalRow = {
  source: "SF4";
  rowNumber: number;
  branchBase: string;
  tes: string;
  cfop: string;
  stockUpdate: string;
  purchasePriceUpdate: string;
  raw: Record<string, string>;
};

function normalizeHeader(value: unknown) {
  return cleanSourceText(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

function parseDelimited(content: string): { rows: string[][]; delimiter: ";" | "," } {
  const first = content.split(/\r?\n/, 1)[0] ?? "";
  const delimiter: ";" | "," = (first.split(";").length >= first.split(",").length) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < content.length; i += 1) {
    const c = content[i];
    const next = content[i + 1];
    if (c === '"' && quoted && next === '"') { cell += '"'; i += 1; continue; }
    if (c === '"') { quoted = !quoted; continue; }
    if (c === delimiter && !quoted) { row.push(cell); cell = ""; continue; }
    if ((c === "\n" || c === "\r") && !quoted) {
      if (c === "\r" && next === "\n") i += 1;
      row.push(cell);
      if (row.some(value => cleanSourceText(value) !== "")) rows.push(row);
      row = []; cell = ""; continue;
    }
    cell += c;
  }
  if (cell || row.length) { row.push(cell); if (row.some(value => cleanSourceText(value) !== "")) rows.push(row); }
  return { rows, delimiter };
}

function dateText(value: string): string | null {
  const text = cleanSourceText(value);
  if (!text) return null;
  if (/^\d{8}$/.test(text)) return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

function mapHeader(header: string[]) {
  const map = new Map<string, number>();
  header.forEach((value, index) => { const key = normalizeHeader(value); if (!map.has(key)) map.set(key, index); });
  return map;
}

function value(row: string[], map: Map<string, number>, ...aliases: string[]) {
  for (const alias of aliases) {
    const index = map.get(normalizeHeader(alias));
    if (index !== undefined) return cleanSourceText(row[index] ?? "");
  }
  return "";
}

function rawObject(row: string[], header: string[]) {
  return Object.fromEntries(header.map((name, index) => [name, row[index] ?? ""]));
}

function findHeader(rows: string[][], required: string[]) {
  return rows.findIndex(row => required.every(name => row.some(cell => normalizeHeader(cell) === normalizeHeader(name))));
}

function empty<T>(header: string[], delimiter: ";" | ","): ParsedFiscalRows<T> {
  return { rows: [], sourceRows: 0, skippedRows: 0, duplicateRows: 0, issues: [], header, delimiter };
}

export function parseSd1Fiscal(content: Buffer | string): ParsedFiscalRows<Sd1FiscalRow> {
  const text = typeof content === "string" ? content : new TextDecoder("utf-8").decode(content);
  const parsed = parseDelimited(text.replace(/^\uFEFF/, ""));
  const headerIndex = findHeader(parsed.rows, ["Filial", "Produto", "Documento", "Quantidade"]);
  if (headerIndex < 0) throw new Error("SD1: cabeçalho reduzido não encontrado.");
  const header = parsed.rows[headerIndex];
  const map = mapHeader(header);
  const result = empty<Sd1FiscalRow>(header, parsed.delimiter);
  const seen = new Set<string>();
  parsed.rows.slice(headerIndex + 1).forEach((row, offset) => {
    const rowNumber = headerIndex + offset + 2;
    if (!row.some(value => cleanSourceText(value))) return;
    result.sourceRows += 1;
    const branch = normalizeBranchCode(value(row, map, "Filial"));
    const productCode = normalizeProductCode(value(row, map, "Produto"));
    const document = value(row, map, "Documento");
    const quantity = parseSourceNumber(value(row, map, "Quantidade"));
    if (!branch || !productCode || !document || quantity === null) {
      result.skippedRows += 1;
      result.issues.push({ row: rowNumber, source: "SD1", field: "chave", message: "Linha sem filial, produto, documento ou quantidade válida." });
      return;
    }
    const item = value(row, map, "Item NF", "Item");
    const series = value(row, map, "Serie", "Série");
    const supplier = value(row, map, "Forn/Cliente", "Fornecedor");
    const supplierStore = value(row, map, "Loja");
    const key = [branch, document, series, supplier, supplierStore, item, productCode, value(row, map, "Num.Sequenc.")].join("|");
    if (seen.has(key)) { result.duplicateRows += 1; result.issues.push({ row: rowNumber, source: "SD1", field: "duplicidade", message: `Chave documental duplicada: ${key}.` }); return; }
    seen.add(key);
    result.rows.push({ source: "SD1", rowNumber, branch, productCode, item, document, series, supplier, supplierStore, warehouse: value(row, map, "Armazem", "Armazém"), issueDate: dateText(value(row, map, "DT Emissao")), digitizedDate: dateText(value(row, map, "DT Digitacao")), quantity, unitValue: parseSourceNumber(value(row, map, "Vlr.Unitario")), totalValue: parseSourceNumber(value(row, map, "Vlr.Total")), cfop: value(row, map, "Cod. Fiscal", "CFOP"), tes: value(row, map, "Tipo Entrada", "TES", "D1_TES"), costCurrency1: parseSourceNumber(value(row, map, "Custo Moeda1")), raw: rawObject(row, header) });
  });
  return result;
}

export function parseSf1Fiscal(content: Buffer | string): ParsedFiscalRows<Sf1FiscalRow> {
  const text = typeof content === "string" ? content : new TextDecoder("utf-8").decode(content);
  const parsed = parseDelimited(text.replace(/^\uFEFF/, ""));
  const headerIndex = findHeader(parsed.rows, ["Filial", "Numero", "Fornecedor"]);
  if (headerIndex < 0) throw new Error("SF1: cabeçalho reduzido não encontrado.");
  const header = parsed.rows[headerIndex]; const map = mapHeader(header); const result = empty<Sf1FiscalRow>(header, parsed.delimiter);
  parsed.rows.slice(headerIndex + 1).forEach((row, offset) => {
    const rowNumber = headerIndex + offset + 2; if (!row.some(value => cleanSourceText(value))) return; result.sourceRows += 1;
    const branch = normalizeBranchCode(value(row, map, "Filial")); const document = value(row, map, "Numero", "Número");
    if (!branch || !document) { result.skippedRows += 1; result.issues.push({ row: rowNumber, source: "SF1", field: "chave", message: "Linha sem filial ou número." }); return; }
    result.rows.push({ source: "SF1", rowNumber, branch, document, series: value(row, map, "Serie", "Série"), supplier: value(row, map, "Fornecedor"), supplierStore: value(row, map, "Loja"), receivedDate: dateText(value(row, map, "Dt. Receb.", "Data Recebimento")), issueDate: dateText(value(row, map, "DT Emissao")), status: value(row, map, "Status"), raw: rawObject(row, header) });
  });
  return result;
}

export function parseSf4Fiscal(content: Buffer | string): ParsedFiscalRows<Sf4FiscalRow> {
  const text = typeof content === "string" ? content : new TextDecoder("utf-8").decode(content);
  const parsed = parseDelimited(text.replace(/^\uFEFF/, ""));
  const headerIndex = findHeader(parsed.rows, ["Cod. do Tipo", "Tipo do TES"]);
  if (headerIndex < 0) throw new Error("SF4: cabeçalho reduzido não encontrado.");
  const header = parsed.rows[headerIndex]; const map = mapHeader(header); const result = empty<Sf4FiscalRow>(header, parsed.delimiter);
  parsed.rows.slice(headerIndex + 1).forEach((row, offset) => {
    const rowNumber = headerIndex + offset + 2; if (!row.some(value => cleanSourceText(value))) return; result.sourceRows += 1;
    const tes = value(row, map, "Cod. do Tipo", "TES");
    if (!tes) { result.skippedRows += 1; result.issues.push({ row: rowNumber, source: "SF4", field: "TES", message: "Linha sem TES." }); return; }
    result.rows.push({ source: "SF4", rowNumber, branchBase: normalizeBranchCode(value(row, map, "Filial")), tes, cfop: value(row, map, "CFOP Estend", "Cod. Fiscal"), stockUpdate: value(row, map, "Atu.Estoque"), purchasePriceUpdate: value(row, map, "Atu.Pr.Compr"), raw: rawObject(row, header) });
  });
  return result;
}

export type ResolvedEntry = Sd1FiscalRow & { effectiveDate: string | null; sf1Matched: boolean; sf4Matched: boolean; auditIssues: string[] };

export function resolveFiscalEntries(sd1: Sd1FiscalRow[], sf1: Sf1FiscalRow[], sf4: Sf4FiscalRow[]): { rows: ResolvedEntry[]; unmatchedSf1: number; unmatchedSf4: number } {
  const sf1ByKey = new Map(sf1.map(row => [`${row.branch}|${row.document}|${row.series}|${row.supplier}|${row.supplierStore}`, row]));
  const sf4ByTes = new Map(sf4.map(row => [row.tes, row]));
  let unmatchedSf1 = 0; let unmatchedSf4 = 0;
  const rows = sd1.map(row => {
    const header = sf1ByKey.get(`${row.branch}|${row.document}|${row.series}|${row.supplier}|${row.supplierStore}`) ?? sf1.find(item => item.branch === row.branch && item.document === row.document);
    const tes = row.tes;
    const tesRule = tes ? sf4ByTes.get(tes) : undefined;
    const auditIssues: string[] = [];
    if (!header) { unmatchedSf1 += 1; auditIssues.push("SD1_SEM_SF1"); }
    if (!tes) auditIssues.push("SD1_SEM_TES");
    if (!row.cfop) auditIssues.push("SD1_SEM_CFOP");
    if (tes && !tesRule) { unmatchedSf4 += 1; auditIssues.push("TES_SEM_SF4"); }
    return { ...row, effectiveDate: header?.receivedDate ?? row.issueDate, sf1Matched: Boolean(header), sf4Matched: Boolean(tesRule), auditIssues };
  });
  return { rows, unmatchedSf1, unmatchedSf4 };
}
