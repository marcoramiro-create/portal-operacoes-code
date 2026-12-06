import { createDecipheriv, createHash } from "node:crypto";
import { Client } from "pg";
import { ENV } from "../server/_core/env";
import { SUMMARY_SCHEMAS, type ProductCode } from "../server/onedriveSummarySchemas";

const GRAPH = "https://graph.microsoft.com/v1.0";
const HOMOLOG_ROOT = "/home/ubuntu/portal-operacoes-homolog";
const SERVICE_USER_ID = process.env.ONEDRIVE_SERVICE_USER_ID ?? "";
const TABLES = Object.entries(SUMMARY_SCHEMAS)
  .filter(([, schema]) => schema.folder && schema.fileName && schema.columns.length > 0)
  .map(([table, schema]) => ({ table: table as ProductCode, schema }));

type DriveItem = {
  id: string;
  name: string;
  size?: number;
  lastModifiedDateTime?: string;
  file?: unknown;
  folder?: unknown;
};

function fail(message: string): never {
  console.error(`VALIDACAO_REDUZIDAS_ERRO ${message}`);
  process.exit(1);
}

if (process.cwd() !== HOMOLOG_ROOT) fail(`execute dentro de ${HOMOLOG_ROOT}`);
if (!/^[0-9a-f-]{36}$/i.test(SERVICE_USER_ID)) fail("ONEDRIVE_SERVICE_USER_ID ausente ou inválido");
if (!ENV.onedriveTokenKey) fail("ONEDRIVE_TOKEN_KEY ausente");

const client = new Client({
  connectionString: process.env.PORTAL_DATABASE_URL ?? process.env.SUPABASE_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

function decrypt(value: string): string {
  const [iv, tag, encrypted] = value.split(".");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    createHash("sha256").update(ENV.onedriveTokenKey).digest(),
    Buffer.from(iv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

async function accessToken(): Promise<string> {
  const result = await client.query<{ access_token_enc: string; expires_at: Date }>(
    "select access_token_enc, expires_at from public.portal_onedrive_connections where user_id=$1",
    [SERVICE_USER_ID],
  );
  const row = result.rows[0];
  if (!row) fail("não há conexão OneDrive para o usuário de serviço");
  if (new Date(row.expires_at).getTime() <= Date.now() + 60_000) {
    fail("token do usuário de serviço expirado; nenhuma renovação foi feita pelo modo read-only");
  }
  return decrypt(row.access_token_enc);
}

async function listChildren(token: string, parentId: string | null): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let next: string | null = parentId
    ? `${GRAPH}/me/drive/items/${encodeURIComponent(parentId)}/children?$select=id,name,size,lastModifiedDateTime,file,folder&$top=200`
    : `${GRAPH}/me/drive/root/children?$select=id,name,size,lastModifiedDateTime,file,folder&$top=200`;
  while (next) {
    const response = await fetch(next, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) fail(`falha ao listar OneDrive: HTTP ${response.status}`);
    const data = await response.json() as { value?: DriveItem[]; "@odata.nextLink"?: string };
    items.push(...(data.value ?? []));
    next = typeof data["@odata.nextLink"] === "string" ? data["@odata.nextLink"] : null;
  }
  return items;
}

async function findFolder(token: string, segments: string[]): Promise<DriveItem | null> {
  let current: DriveItem | null = null;
  for (const segment of segments) {
    const children = await listChildren(token, current?.id ?? null);
    const next = children.find(item => Boolean(item.folder) && item.name === segment);
    if (!next) return null;
    current = next;
  }
  return current;
}

async function findCadastros(token: string): Promise<DriveItem> {
  for (const path of [
    ["Documents", "Documentos", "Portal de Operações", "Cadastros"],
    ["Documentos", "Portal de Operações", "Cadastros"],
    ["Cadastros"],
  ]) {
    const folder = await findFolder(token, path);
    if (folder) return folder;
  }
  fail("pasta Cadastros não encontrada");
}

async function findReducedFile(token: string, folder: DriveItem, folderPath: string, fileName: string): Promise<DriveItem | null> {
  const reduced = (await listChildren(token, folder.id)).find(item => item.folder && item.name === folderPath.split("/").at(-1));
  if (!reduced) return null;
  const file = (await listChildren(token, reduced.id)).find(item => item.file && item.name === fileName);
  return file ?? null;
}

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
      if (quoted && line[i + 1] === '"') { current += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === ";" && !quoted) { values.push(clean(current)); current = ""; }
    else current += char;
  }
  values.push(clean(current));
  return values;
}

function scientific(value: string): boolean {
  return /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(value.trim());
}

async function validateFile(token: string, fileId: string, required: string[], selected: string[]) {
  const response = await fetch(`${GRAPH}/me/drive/items/${encodeURIComponent(fileId)}/content`, {
    headers: { authorization: `Bearer ${token}` }, redirect: "manual", signal: AbortSignal.timeout(60_000),
  });
  const location = response.headers.get("location");
  const content = location ? await fetch(location, { signal: AbortSignal.timeout(60_000) }) : response;
  if (!content.ok || !content.body) fail("não foi possível abrir uma saída reduzida");

  let carry = "";
  let header: string[] | null = null;
  let rows = 0;
  let invalidWidth = 0;
  let scientificCells = 0;
  let firstInvalid: { row: number; width: number } | null = null;
  let firstScientific: { row: number; value: string } | null = null;
  const process = (raw: string) => {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) return;
    const values = split(line);
    if (!header) { header = values; return; }
    rows += 1;
    if (values.length !== header.length) {
      invalidWidth += 1;
      if (!firstInvalid) firstInvalid = { row: rows, width: values.length };
    }
    for (const value of values) {
      if (scientific(value)) {
        scientificCells += 1;
        if (!firstScientific) firstScientific = { row: rows, value };
      }
    }
  };
  for await (const chunk of content.body as any) {
    carry += Buffer.from(chunk).toString("utf8");
    const lines = carry.split("\n");
    carry = lines.pop() ?? "";
    for (const line of lines) process(line);
  }
  if (carry) process(carry);

  const actual = header ?? [];
  const missingRequired = required.filter(column => !actual.includes(column));
  const missingSelected = selected.filter(column => !actual.includes(column));
  const status = Boolean(header) && missingRequired.length === 0 && missingSelected.length === 0 && invalidWidth === 0 && scientificCells === 0 ? "ok" : "invalid";
  return { status, columns: actual.length, rows, invalidWidth, firstInvalid, scientificCells, firstScientific, missingRequired, missingSelected, unexpectedSelected: actual.filter(column => !selected.includes(column)), header: actual };
}

async function main() {
  const token = await accessToken();
  const cadastros = await findCadastros(token);
  const results: Record<string, unknown> = {};
  for (const { table, schema } of TABLES) {
    const file = await findReducedFile(token, cadastros, schema.folder, schema.fileName);
    if (!file) { results[table] = { status: "reduced_file_not_found", expectedFolder: schema.folder, expectedFile: schema.fileName }; continue; }
    results[table] = { table, file: file.name, size: file.size ?? null, modifiedAt: file.lastModifiedDateTime ?? null, ...(await validateFile(token, file.id, schema.requiredColumns, schema.columns)) };
  }
  await client.end();
  const values = Object.values(results) as Array<{ status?: string }>;
  const invalid = values.filter(value => value.status !== "ok").length;
  console.log(JSON.stringify({ mode: "read-only-reduced-output-validation", generatedAt: new Date().toISOString(), writesPerformed: false, tables: results, summary: { total: values.length, ok: values.length - invalid, invalid } }, null, 2));
  if (invalid > 0) process.exitCode = 2;
}

main().catch(error => { console.error("VALIDACAO_REDUZIDAS_ERRO", error instanceof Error ? error.message : error); process.exit(1); });
