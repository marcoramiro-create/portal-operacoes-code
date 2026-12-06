import { createOneDriveWorkerRequest, listOneDriveFiles, streamOneDriveContent } from "../server/oneDriveOAuth";
import { SUMMARY_SCHEMAS, type ProductCode } from "../server/onedriveSummarySchemas";

const TABLES = Object.entries(SUMMARY_SCHEMAS)
  .filter(([, schema]) => schema.folder && schema.fileName && schema.columns.length > 0)
  .map(([table, schema]) => ({ table: table as ProductCode, schema }));

function clean(value: string): string {
  return value.replace(/^\uFEFF/, "").replace(/\r$/, "").trim();
}

function split(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i += 1;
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

function looksScientific(value: string): boolean {
  return /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(value.trim());
}

async function validateFile(req: Request, itemId: string, required: string[], selected: string[]) {
  let carry = "";
  let header: string[] | null = null;
  let rows = 0;
  let invalidWidth = 0;
  let scientificCells = 0;
  let firstScientific: { row: number; value: string } | null = null;
  let firstInvalid: { row: number; width: number } | null = null;
  let physicalLines = 0;
  const processLine = (raw: string) => {
    const line = raw.replace(/\r$/, "");
    physicalLines += 1;
    if (!line.trim()) return;
    const values = split(line);
    if (!header) {
      header = values;
      return;
    }
    rows += 1;
    if (values.length !== header.length) {
      invalidWidth += 1;
      if (!firstInvalid) firstInvalid = { row: rows, width: values.length };
    }
    values.forEach((value) => {
      if (looksScientific(value)) {
        scientificCells += 1;
        if (!firstScientific) firstScientific = { row: rows, value };
      }
    });
  };

  for await (const chunk of streamOneDriveContent(req, itemId)) {
    carry += chunk.toString("utf8");
    const lines = carry.split("\n");
    carry = lines.pop() ?? "";
    for (const line of lines) processLine(line);
  }
  if (carry) processLine(carry);

  const actual = header ?? [];
  const missingRequired = required.filter((column) => !actual.includes(column));
  const missingSelected = selected.filter((column) => !actual.includes(column));
  const unexpectedSelected = actual.filter((column) => !selected.includes(column));
  return {
    status: header && missingRequired.length === 0 && missingSelected.length === 0 && invalidWidth === 0 ? "ok" : "invalid",
    headerLine: header ? physicalLines - rows - 0 : 0,
    columns: actual.length,
    rows,
    invalidWidth,
    firstInvalid,
    scientificCells,
    firstScientific,
    missingRequired,
    missingSelected,
    unexpectedSelected,
    header: actual,
  };
}

async function main() {
  const req = createOneDriveWorkerRequest(process.env.ONEDRIVE_SERVICE_USER_ID ?? "");
  const listing = await listOneDriveFiles(req);
  const files = (listing as any).files as Array<{
    id: string;
    name: string;
    folderName: string;
    size?: number;
    modifiedAt?: string;
  }>;
  const results: Record<string, unknown> = {};

  for (const { table, schema } of TABLES) {
    const candidates = files.filter(
      (file) => file.folderName === schema.folder && file.name === schema.fileName,
    );
    const file = candidates[0];
    if (!file) {
      results[table] = { status: "reduced_file_not_found", expectedFolder: schema.folder, expectedFile: schema.fileName };
      continue;
    }
    results[table] = {
      table,
      folder: file.folderName,
      file: file.name,
      size: file.size ?? null,
      modifiedAt: file.modifiedAt ?? null,
      ...(await validateFile(req, file.id, schema.requiredColumns, schema.columns)),
    };
  }

  const values = Object.values(results) as Array<{ status?: string }>;
  const invalid = values.filter((value) => value.status !== "ok").length;
  console.log(JSON.stringify({
    mode: "read-only-reduced-output-validation",
    generatedAt: new Date().toISOString(),
    writesPerformed: false,
    tables: results,
    summary: { total: values.length, ok: values.length - invalid, invalid },
  }, null, 2));
  if (invalid > 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error("VALIDACAO_REDUZIDAS_ERRO", error instanceof Error ? error.message : error);
  process.exit(1);
});
