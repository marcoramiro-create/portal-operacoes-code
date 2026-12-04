import { createOneDriveWorkerRequest, listOneDriveFiles, streamOneDriveContent } from "../server/oneDriveOAuth";
import { SUMMARY_SCHEMAS, type ProductCode } from "../server/onedriveSummarySchemas";

const TABLES = Object.entries(SUMMARY_SCHEMAS)
  .filter(([, schema]) => schema.folder && schema.fileName && schema.columns.length > 0)
  .map(([table, schema]) => ({ table: table as ProductCode, schema }));
const MAX_HEADER_BYTES = 512 * 1024;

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

async function readHeader(req: Request, itemId: string, required: string[]) {
  let bytes = Buffer.alloc(0);
  let lineNumber = 0;
  for await (const chunk of streamOneDriveContent(req, itemId)) {
    bytes = Buffer.concat([bytes, chunk]);
    if (bytes.length > MAX_HEADER_BYTES) break;
    const text = bytes.toString("utf8");
    const lines = text.split(/\n/);
    for (const rawLine of lines) {
      lineNumber += 1;
      if (!rawLine.trim()) continue;
      const headers = split(rawLine);
      if (required.every((column) => headers.includes(column))) {
        return { headerLine: lineNumber, headers, encoding: "utf8" };
      }
    }
    lineNumber = 0;
  }
  return { headerLine: 0, headers: [], encoding: "utf8" };
}

async function main() {
  const req = createOneDriveWorkerRequest(process.env.ONEDRIVE_SERVICE_USER_ID ?? "");
  const listing = await listOneDriveFiles(req);
  const files = (listing as any).files as Array<{ id: string; name: string; size?: number; lastModifiedDateTime?: string }>;
  const result: Record<string, unknown> = {};

  for (const { table, schema } of TABLES) {
    const candidates = files
      .filter((file) => file.name.startsWith(`${table} - `) && /\.csv$/i.test(file.name))
      .sort((a, b) => b.name.localeCompare(a.name));
    const source = candidates[0];
    if (!source) {
      result[table] = { status: "source_not_found", expectedRequired: schema.requiredColumns };
      continue;
    }
    const header = await readHeader(req, source.id, schema.requiredColumns);
    const missingRequired = schema.requiredColumns.filter((column) => !header.headers.includes(column));
    const missingSelected = schema.columns.filter((column) => !header.headers.includes(column));
    result[table] = {
      status: header.headers.length ? "ok" : "header_not_found",
      sourceFile: source.name,
      sourceBytes: source.size ?? null,
      modifiedAt: source.lastModifiedDateTime ?? null,
      headerLine: header.headerLine,
      sourceColumns: header.headers.length,
      missingRequired,
      missingSelected,
      headers: header.headers,
    };
  }

  console.log(JSON.stringify({
    mode: "read-only-header-validation",
    generatedAt: new Date().toISOString(),
    tables: result,
  }, null, 2));
}

main().catch((error) => {
  console.error("VALIDACAO_CABECALHOS_ERRO", error instanceof Error ? error.message : error);
  process.exit(1);
});
