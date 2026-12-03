import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { SUMMARY_SCHEMAS, type ProductCode } from "../server/onedriveSummarySchemas";

export const REDUCIBLE_SOURCES = ["SB1", "SBZ", "SB9", "SF1", "SD1", "SD2", "SF2"] as const;
export type ReducibleSource = (typeof REDUCIBLE_SOURCES)[number];

type ReducerIssue = {
  code: "HEADER_NOT_FOUND" | "MISSING_COLUMN" | "DUPLICATE_HEADER" | "INVALID_ROW_WIDTH" | "SCIENTIFIC_CODE";
  row?: number;
  column?: string;
  value?: string;
  message: string;
};

export type ProtheusReductionReport = {
  source: ReducibleSource;
  sourceFile: string;
  sourceBytes: number;
  sourceSha256: string;
  headerRow: number;
  sourceColumns: number;
  selectedColumns: string[];
  discardedColumns: string[];
  sourceRows: number;
  validRows: number;
  skippedRows: number;
  scientificCodeCount: number;
  scientificCodeSamples: Array<{ row: number; column: string; value: string }>;
  issues: ReducerIssue[];
  outputFile: string;
  auditFile: string;
};

type ReductionOptions = {
  source: ReducibleSource;
  sourceFile: string;
  outputDirectory: string;
  input?: NodeJS.ReadableStream;
};

const SCIENTIFIC = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)[eE][+-]?\d+$/;
const CODE_HEADER = /(^|\b)(FILIAL|PRODUTO|CODIGO|C[ÓO]D|GRUPO|DOCUMENTO|NUMERO|N[UÚ]M|SERIE|FORNECEDOR|CLIENTE)(\b|$)/i;

function clean(value: string): string {
  return value.replace(/^\uFEFF/, "").replace(/\u00a0/g, " ").trim();
}

export function splitSemicolonLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === ";" && !quoted) {
      values.push(clean(current));
      current = "";
    } else {
      current += char;
    }
  }
  values.push(clean(current));
  return values;
}

function quoteCsv(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function schemaFor(source: ReducibleSource) {
  return SUMMARY_SCHEMAS[source as ProductCode];
}

function findHeader(lines: string[], required: string[]): { row: number; headers: string[] } | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    const headers = splitSemicolonLine(lines[index]);
    if (required.every(column => headers.includes(column))) return { row: index + 1, headers };
  }
  return undefined;
}

function codeColumn(column: string): boolean {
  return CODE_HEADER.test(column);
}

export async function reduceProtheusFile(options: ReductionOptions): Promise<ProtheusReductionReport> {
  const schema = schemaFor(options.source);
  if (!schema || schema.columns.length === 0) throw new Error(`Fonte ${options.source} sem schema de redução.`);

  mkdirSync(options.outputDirectory, { recursive: true });
  const input = options.input ?? createReadStream(options.sourceFile, { encoding: "utf8" });
  const reader = createInterface({ input, crlfDelay: Infinity });
  const base = basename(options.sourceFile).replace(/\.csv$/i, "");
  const outputFile = join(options.outputDirectory, `${base}.reduzido.csv`);
  const auditFile = join(options.outputDirectory, `${base}.reduzido.audit.json`);
  const output = createWriteStream(outputFile, { encoding: "utf8" });
  const hash = createHash("sha256");
  const sourceStream = input as NodeJS.ReadableStream & { on?: (event: string, listener: (...args: any[]) => void) => void };
  let sourceBytes = 0;
  sourceStream.on?.("data", (chunk: Buffer | string) => {
    sourceBytes += Buffer.byteLength(chunk);
    hash.update(chunk);
  });

  const issues: ReducerIssue[] = [];
  const scientificCodeSamples: Array<{ row: number; column: string; value: string }> = [];
  let sourceRows = 0;
  let validRows = 0;
  let skippedRows = 0;
  let scientificCodeCount = 0;
  let headerRow = 0;
  let headers: string[] = [];
  let selectedIndexes: number[] = [];
  let buffered: string[] = [];
  let lineNumber = 0;
  let headerFound = false;

  const write = async (value: string) => {
    if (!output.write(value)) await once(output, "drain");
  };

  for await (const rawLine of reader) {
    const line = String(rawLine);
    lineNumber += 1;
    if (!headerFound) {
      buffered.push(line);
      const candidate = findHeader(buffered, schema.requiredColumns);
      if (!candidate) continue;
      headerFound = true;
      headerRow = candidate.row;
      headers = candidate.headers;
      const duplicates = headers.filter((h, i) => h && headers.indexOf(h) !== i);
      for (const column of [...new Set(duplicates)]) issues.push({ code: "DUPLICATE_HEADER", column, row: headerRow, message: `Coluna duplicada no cabeçalho: ${column}.` });
      const missing = schema.columns.filter(column => !headers.includes(column));
      for (const column of missing) issues.push({ code: "MISSING_COLUMN", column, row: headerRow, message: `Coluna necessária ausente: ${column}.` });
      selectedIndexes = schema.columns.map(column => headers.indexOf(column));
      await write("\uFEFF" + schema.columns.join(";") + "\n");
      buffered = [];
      continue;
    }

    if (!line.trim()) continue;
    sourceRows += 1;
    const values = splitSemicolonLine(line);
    if (values.length !== headers.length) {
      skippedRows += 1;
      issues.push({ code: "INVALID_ROW_WIDTH", row: lineNumber, message: `Linha possui ${values.length} valores; esperado ${headers.length}.` });
      continue;
    }
    for (let position = 0; position < values.length; position += 1) {
      const column = headers[position];
      const value = values[position];
      if (codeColumn(column) && SCIENTIFIC.test(value)) {
        scientificCodeCount += 1;
        if (scientificCodeSamples.length < 100) scientificCodeSamples.push({ row: lineNumber, column, value });
        issues.push({ code: "SCIENTIFIC_CODE", row: lineNumber, column, value, message: `Código recebido em notação científica; valor bruto preservado: ${value}.` });
      }
    }
    await write(selectedIndexes.map(index => quoteCsv(values[index] ?? "")).join(";") + "\n");
    validRows += 1;
  }

  if (!headerFound) issues.push({ code: "HEADER_NOT_FOUND", message: `Cabeçalho não encontrado para ${options.source}. Colunas obrigatórias: ${schema.requiredColumns.join(", ")}.` });
  output.end();
  await once(output, "close");

  const report: ProtheusReductionReport = {
    source: options.source,
    sourceFile: basename(options.sourceFile),
    sourceBytes,
    sourceSha256: hash.digest("hex"),
    headerRow,
    sourceColumns: headers.length,
    selectedColumns: schema.columns,
    discardedColumns: headers.filter(column => !schema.columns.includes(column)),
    sourceRows,
    validRows,
    skippedRows,
    scientificCodeCount,
    scientificCodeSamples,
    issues,
    outputFile,
    auditFile,
  };
  const auditStream = createWriteStream(auditFile, { encoding: "utf8" });
  auditStream.end(`${JSON.stringify(report, null, 2)}\n`);
  await once(auditStream, "close");
  return report;
}

if (process.argv[1]?.endsWith("protheusBatchReducer.ts")) {
  const [, , source, sourceFile, outputDirectory = "./tmp/protheus-reduzidas"] = process.argv;
  if (!source || !sourceFile || !REDUCIBLE_SOURCES.includes(source as ReducibleSource)) {
    console.error(`Uso: pnpm exec tsx scripts/protheusBatchReducer.ts <${REDUCIBLE_SOURCES.join("|")}> <arquivo.csv> [diretorio-saida]`);
    process.exit(2);
  }
  reduceProtheusFile({ source: source as ReducibleSource, sourceFile, outputDirectory })
    .then(report => console.log(JSON.stringify(report, null, 2)))
    .catch(error => { console.error(error); process.exit(1); });
}
