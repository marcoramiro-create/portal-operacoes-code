import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";

export const REQUIRED_HEADERS = [
  "Filial",
  "Produto",
  "Data Saldo",
  "C Unit 1a M",
] as const;

const CODE_HEADERS = new Set(["Filial", "Produto", "Grupo", "Cod. Produto"]);
const SCIENTIFIC_CODE = /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)[eE][+-]?\d+$/;

export type AuditIssue = {
  code: "HEADER_NOT_FOUND" | "MISSING_COLUMN" | "INVALID_ROW_WIDTH" | "SCIENTIFIC_CODE";
  row?: number;
  column?: string;
  value?: string;
  message: string;
};

export type Sb9AuditReport = {
  sourceFile: string;
  sourceBytes: number;
  sourceSha256: string;
  headerRow: number;
  delimiter: ";";
  sourceColumns: number;
  preservedColumns: string[];
  discardedColumns: string[];
  sourceRows: number;
  validRows: number;
  skippedRows: number;
  scientificCodeCount: number;
  scientificCodeSamples: Array<{ row: number; column: string; value: string }>;
  issues: AuditIssue[];
};

export type Sb9AuditResult = {
  csv: string;
  report: Sb9AuditReport;
};

function stripBom(value: string): string {
  return value.replace(/^\uFEFF/, "");
}

function clean(value: string): string {
  return stripBom(value).replace(/\u00a0/g, " ").trim();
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

function sha256(content: Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

function findHeader(lines: string[]): { index: number; headers: string[] } | undefined {
  for (let index = 0; index < lines.length; index += 1) {
    if (!lines[index].trim()) continue;
    const headers = splitSemicolonLine(lines[index]);
    const hasRequired = REQUIRED_HEADERS.every((required) => headers.includes(required));
    if (hasRequired) return { index, headers };
  }
  return undefined;
}

export function reduceSb9ForAudit(sourceFile: string, input: Buffer | string): Sb9AuditResult {
  const raw = Buffer.isBuffer(input) ? input : Buffer.from(input, "utf8");
  const text = stripBom(raw.toString("utf8")).replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const found = findHeader(lines);
  const sourceName = basename(sourceFile);
  const baseReport: Sb9AuditReport = {
    sourceFile: sourceName,
    sourceBytes: raw.byteLength,
    sourceSha256: sha256(raw),
    headerRow: 0,
    delimiter: ";",
    sourceColumns: 0,
    preservedColumns: [],
    discardedColumns: [],
    sourceRows: 0,
    validRows: 0,
    skippedRows: 0,
    scientificCodeCount: 0,
    scientificCodeSamples: [],
    issues: [],
  };

  if (!found) {
    baseReport.issues.push({
      code: "HEADER_NOT_FOUND",
      message: `Cabeçalho não encontrado. Esperadas: ${REQUIRED_HEADERS.join(", ")}.`,
    });
    return { csv: "", report: baseReport };
  }

  const { index: headerIndex, headers } = found;
  baseReport.headerRow = headerIndex + 1;
  baseReport.sourceColumns = headers.length;
  // O modo de auditoria preserva todas as colunas; nenhuma coluna é descartada silenciosamente.
  baseReport.preservedColumns = [...headers];
  baseReport.discardedColumns = [];

  for (const required of REQUIRED_HEADERS) {
    if (!headers.includes(required)) {
      baseReport.issues.push({ code: "MISSING_COLUMN", column: required, message: `Coluna ausente: ${required}.` });
    }
  }

  const outputLines = [headers.join(";")];
  for (let lineIndex = headerIndex + 1; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!line.trim()) continue;
    baseReport.sourceRows += 1;
    const values = splitSemicolonLine(line);
    if (values.length !== headers.length) {
      baseReport.skippedRows += 1;
      baseReport.issues.push({
        code: "INVALID_ROW_WIDTH",
        row: lineIndex + 1,
        message: `Linha possui ${values.length} valores; esperado ${headers.length}.`,
      });
      continue;
    }

    values.forEach((value, columnIndex) => {
      const column = headers[columnIndex];
      if (CODE_HEADERS.has(column) && SCIENTIFIC_CODE.test(value)) {
        baseReport.scientificCodeCount += 1;
        if (baseReport.scientificCodeSamples.length < 100) {
          baseReport.scientificCodeSamples.push({ row: lineIndex + 1, column, value });
        }
        baseReport.issues.push({
          code: "SCIENTIFIC_CODE",
          row: lineIndex + 1,
          column,
          value,
          message: `Código recebido em notação científica; valor bruto preservado: ${value}.`,
        });
      }
    });

    // Re-serialização segura: campos que contêm ;, aspas ou quebra de linha continuam válidos.
    outputLines.push(values.map((value) => {
      if (/[;"\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
      return value;
    }).join(";"));
    baseReport.validRows += 1;
  }

  return { csv: `\uFEFF${outputLines.join("\n")}\n`, report: baseReport };
}

export function reduceSb9File(sourcePath: string, outputDirectory: string): Sb9AuditReport {
  const input = readFileSync(sourcePath);
  const result = reduceSb9ForAudit(sourcePath, input);
  mkdirSync(outputDirectory, { recursive: true });
  const stem = basename(sourcePath).replace(/\.csv$/i, "");
  writeFileSync(join(outputDirectory, `${stem}.audit.csv`), result.csv, "utf8");
  writeFileSync(join(outputDirectory, `${stem}.audit.json`), `${JSON.stringify(result.report, null, 2)}\n`, "utf8");
  return result.report;
}

if (process.argv[1] && process.argv[1].endsWith("sb9AuditReducer.ts")) {
  const [sourcePath, outputDirectory = "./tmp/sb9-audit"] = process.argv.slice(2);
  if (!sourcePath) {
    console.error("Uso: pnpm exec tsx scripts/sb9AuditReducer.ts <arquivo.csv> [diretorio-saida]");
    process.exit(2);
  }
  const report = reduceSb9File(sourcePath, outputDirectory);
  console.log(JSON.stringify(report, null, 2));
}
