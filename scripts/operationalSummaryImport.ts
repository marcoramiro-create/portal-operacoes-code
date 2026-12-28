// ============================================================
// operationalSummaryImport.ts — grava no banco as reduzidas fiscais
// SD1/SF1 já publicadas no OneDrive (frente custo de entrada Autopeças).
// ============================================================
// Uso (na VM, dentro de /home/ubuntu/portal-operacoes-homolog):
//   npx tsx --env-file=.env scripts/operationalSummaryImport.ts --product SD1 --dry-run
//   npx tsx --env-file=.env scripts/operationalSummaryImport.ts --product SD1
//   npx tsx --env-file=.env scripts/operationalSummaryImport.ts --product SD1,SF1
//
// O que faz:
//   • lê SOMENTE o OneDrive (não grava, não renomeia, não reduz);
//   • grava pelo mesmo serviço do router (importOperationalRows), com as
//     mesmas guardas: banco portal_operacoes, lock por produto e bloqueio
//     de duplicidade por hash de arquivo;
//   • SD1 e SF1 gravam cada uma o SEU lote (source_kind próprio). O vínculo
//     SD1 x SF1 é resolvido na leitura (resolveFiscalEntries), não aqui.
//
// Não há tela para SD1/SF1 por decisão de 28/12/2026: as reduzidas já são
// reconhecidas pelo OneDrive; a entrada no banco é este comando.
// ============================================================
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { ENV } from "../server/_core/env";
import { SUMMARY_SCHEMAS, type ProductCode } from "../server/onedriveSummarySchemas";
import { importOperationalRows } from "../server/operationalImportService";
import { previewOperationalImport } from "../server/operationalSourcePreview";
import { parseSd1Fiscal, parseSf1Fiscal } from "../server/autoPartsEntrySourceParsers";

const GRAPH = "https://graph.microsoft.com/v1.0";
const AUTHORITY = `https://login.microsoftonline.com/${ENV.onedriveTenantId}`;
const SCOPES = "openid profile offline_access User.Read Files.Read Files.ReadWrite";
const HOMOLOG_ROOT = "/home/ubuntu/portal-operacoes-homolog";
const SERVICE_USER_ID = process.env.ONEDRIVE_SERVICE_USER_ID ?? "";
const DRY_RUN = process.argv.includes("--dry-run");
const RANGE_SIZE = 32 * 1024 * 1024; // faixas de 32 MB com retomada (o SharePoint corta streams longos)
const RANGE_ATTEMPTS = 4;
const RANGE_TIMEOUT_MS = 4 * 60 * 1000;
// Locks distintos dos usados pelo protheusSummaryUpload (714060..714075) e 714049/50.
const LOCK_IDS: Record<"SD1" | "SF1", number> = { SD1: 714110, SF1: 714111 };

type DriveItem = { id: string; name: string; size: number; lastModifiedDateTime: string; file?: unknown; folder?: unknown };
type PreviewResult = {
  sourceRows?: number;
  validRows?: number;
  skippedRows?: number;
  issues?: Array<{ row: number; message: string }>;
};

function fail(message: string): never {
  console.error(`[operationalSummaryImport] ERRO: ${message}`);
  process.exit(1);
}
function sleep(ms: number) {
  return new Promise<void>(resolve => setTimeout(resolve, ms));
}
function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.includes("aborted due to timeout") ? "timeout — a transferência parou de responder" : text;
}
function argValue(flag: string): string | null {
  const eq = process.argv.find(a => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const index = process.argv.indexOf(flag);
  return index >= 0 && index + 1 < process.argv.length ? process.argv[index + 1] : null;
}

// ─── Argumento --product ─────────────────────────────────────
const productArg = (argValue("--product") ?? "").toUpperCase();
const PRODUCTS = productArg.split(",").map(p => p.trim()).filter(Boolean) as ProductCode[];
if (!PRODUCTS.length || PRODUCTS.some(p => p !== "SD1" && p !== "SF1")) {
  fail("Use --product SD1, --product SF1 ou --product SD1,SF1.");
}
for (const product of PRODUCTS) {
  const schema = SUMMARY_SCHEMAS[product];
  if (!schema || !schema.columns.length || !schema.folder || !schema.fileName) {
    fail(`Produto '${product}' sem schema configurado em onedriveSummarySchemas.ts.`);
  }
}

// ─── Guardas de ambiente ─────────────────────────────────────
if (process.cwd() !== HOMOLOG_ROOT) {
  fail(`Execução bloqueada: rode de dentro de ${HOMOLOG_ROOT}.`);
}
if (!/^[0-9a-f-]{36}$/i.test(SERVICE_USER_ID)) {
  fail("ONEDRIVE_SERVICE_USER_ID ausente ou inválido no .env.");
}

// ─── Cripto do token (espelha oneDriveOAuth.ts / protheusSummaryUpload.ts) ───
function cryptoKey() {
  return createHash("sha256").update(ENV.onedriveTokenKey).digest();
}
function decryptValue(value: string) {
  const [iv, tag, encrypted] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", cryptoKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}
function encryptValue(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cryptoKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

async function accessToken(client: Client): Promise<string> {
  const row = (await client.query<{ access_token_enc: string; refresh_token_enc: string | null; expires_at: Date }>(
    "select access_token_enc, refresh_token_enc, expires_at from public.portal_onedrive_connections where user_id=$1",
    [SERVICE_USER_ID],
  )).rows[0];
  if (!row) fail("OneDrive não conectado para o usuário de serviço. Conecte pela tela do portal.");
  if (new Date(row.expires_at).getTime() > Date.now() + 60_000) return decryptValue(row.access_token_enc);
  if (!row.refresh_token_enc) fail("Token do OneDrive expirado sem refresh disponível. Reconecte pela tela do portal.");
  console.log("[operationalSummaryImport] token expirado — renovando via refresh_token…");
  const response = await fetch(`${AUTHORITY}/oauth2/v2.0/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: ENV.onedriveClientId,
      client_secret: ENV.onedriveClientSecret,
      grant_type: "refresh_token",
      refresh_token: decryptValue(row.refresh_token_enc),
      scope: SCOPES,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) fail("Não foi possível renovar o token do OneDrive. Reconecte pela tela do portal.");
  const data = await response.json() as { access_token: string; refresh_token?: string; expires_in: number };
  await client.query(
    `update public.portal_onedrive_connections
        set access_token_enc=$2, refresh_token_enc=$3, expires_at=$4, updated_at=now()
      where user_id=$1`,
    [SERVICE_USER_ID, encryptValue(data.access_token), data.refresh_token ? encryptValue(data.refresh_token) : row.refresh_token_enc, new Date(Date.now() + data.expires_in * 1000)],
  );
  console.log("[operationalSummaryImport] token renovado.");
  return data.access_token;
}

// ─── Graph (somente leitura) ─────────────────────────────────
async function listChildren(token: string, itemId: string | null): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  let next: string | null = itemId
    ? `${GRAPH}/me/drive/items/${encodeURIComponent(itemId)}/children?$select=id,name,size,lastModifiedDateTime,file,folder&$top=200`
    : `${GRAPH}/me/drive/root/children?$select=id,name,size,lastModifiedDateTime,file,folder&$top=200`;
  while (next) {
    const response = await fetch(next, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) fail(`Falha ao listar pastas do OneDrive: HTTP ${response.status}.`);
    const data = await response.json() as { value?: DriveItem[]; "@odata.nextLink"?: string };
    items.push(...(data.value ?? []));
    next = typeof data["@odata.nextLink"] === "string" ? data["@odata.nextLink"] : null;
  }
  return items;
}
async function findFolderPath(token: string, segments: string[]): Promise<DriveItem | null> {
  let current: DriveItem | null = null;
  for (const segment of segments) {
    const children = await listChildren(token, current?.id ?? null);
    const next = children.find(item => item.folder && item.name === segment);
    if (!next) return null;
    current = next;
  }
  return current;
}
async function findCadastrosRoot(token: string): Promise<DriveItem> {
  for (const segments of [
    ["Documents", "Documentos", "Portal de Operações", "Cadastros"],
    ["Documentos", "Portal de Operações", "Cadastros"],
    ["Cadastros"],
  ]) {
    const found = await findFolderPath(token, segments);
    if (found) return found;
  }
  fail("Pasta Cadastros não encontrada no OneDrive (layouts conhecidos).");
}

// ─── Download por faixas (mesma estratégia do protheusSummaryUpload) ───
async function downloadItem(token: string, item: DriveItem): Promise<Buffer> {
  if (item.size <= 0) fail(`Arquivo ${item.name} vazio no OneDrive.`);
  const parts: Buffer[] = [];
  let received = 0;
  for (let start = 0; start < item.size; start += RANGE_SIZE) {
    const end = Math.min(start + RANGE_SIZE, item.size) - 1;
    let rangeError: unknown = null;
    let buffer: Buffer | null = null;
    for (let attempt = 1; attempt <= RANGE_ATTEMPTS; attempt += 1) {
      try {
        const response = await fetch(`${GRAPH}/me/drive/items/${item.id}/content`, {
          headers: { authorization: `Bearer ${token}`, range: `bytes=${start}-${end}` },
          signal: AbortSignal.timeout(RANGE_TIMEOUT_MS),
        });
        if (response.status !== 206 && response.status !== 200) throw new Error(`HTTP ${response.status} na faixa ${start}-${end}.`);
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length === 0) throw new Error(`Faixa vazia em ${start}.`);
        if (response.status === 200 && body.length !== item.size) {
          throw new Error(`Resposta 200 com tamanho inesperado (${body.length} de ${item.size}).`);
        }
        buffer = body;
        rangeError = null;
        break;
      } catch (error) {
        rangeError = error;
        buffer = null;
        if (attempt < RANGE_ATTEMPTS) {
          console.log(`[operationalSummaryImport] faixa em ${(start / 1048576).toFixed(0)} MB: tentativa ${attempt} falhou (${errorMessage(error)}); repetindo em 15 s…`);
          await sleep(15_000);
        }
      }
    }
    if (rangeError || !buffer) fail(`faixa ${(start / 1048576).toFixed(0)} MB não concluída após ${RANGE_ATTEMPTS} tentativas: ${errorMessage(rangeError)}`);
    parts.push(buffer);
    received += buffer.length;
    if (received >= item.size) break;
  }
  const content = Buffer.concat(parts);
  if (content.length !== item.size) fail(`Download incompleto: ${content.length} de ${item.size} bytes.`);
  return content;
}

// ─── Fluxo principal ─────────────────────────────────────────
async function main() {
  // Conexão administrativa própria (mesmo padrão do protheusSummaryUpload):
  // o pool do portal fica livre para o importOperationalRows gravar.
  const client = new Client({
    connectionString: process.env.PORTAL_DATABASE_URL ?? process.env.SUPABASE_DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const dbName = (await client.query<{ n: string }>("select current_database() as n")).rows[0]?.n;
    if (dbName !== "portal_operacoes") fail(`Banco '${dbName}' não é a Homologação autorizada (portal_operacoes).`);
    const token = await accessToken(client);
    const cadastros = await findCadastrosRoot(token);
    const cadastrosChildren = await listChildren(token, cadastros.id);

    for (const product of PRODUCTS) {
      const schema = SUMMARY_SCHEMAS[product];
      const lockId = LOCK_IDS[product as "SD1" | "SF1"];
      const locked = (await client.query<{ ok: boolean }>("select pg_try_advisory_lock($1) as ok", [lockId])).rows[0]?.ok;
      if (!locked) fail(`Outra execução de ${product} está em andamento (lock ocupado). Tente mais tarde.`);
      try {
        const folderName = schema.folder.split("/").pop() ?? schema.folder;
        const folder = cadastrosChildren.find(item => item.folder && item.name === folderName);
        if (!folder) fail(`Pasta ${schema.folder} não encontrada no OneDrive.`);
        const file = (await listChildren(token, folder.id)).find(item => item.file && item.name === schema.fileName);
        if (!file) fail(`Arquivo ${schema.folder}/${schema.fileName} não encontrado no OneDrive.`);
        console.log(`[${product}] Fonte: ${schema.folder}/${file.name} | ${file.size} bytes | modificado ${file.lastModifiedDateTime}`);

        const content = await downloadItem(token, file);
        console.log(`[${product}] Baixado: ${(content.length / 1048576).toFixed(1)} MB`);

        if (DRY_RUN) {
          const preview = (product === "SD1"
            ? previewOperationalImport("SD1", schema.fileName, content.toString("utf8"))
            : previewOperationalImport("SF1", schema.fileName, content.toString("utf8"))) as unknown as PreviewResult;
          console.log(`[${product}] --dry-run | origem ${preview.sourceRows ?? 0} | válidos ${preview.validRows ?? 0} | ignorados ${preview.skippedRows ?? 0} | problemas ${preview.issues?.length ?? 0}`);
          for (const issue of (preview.issues ?? []).slice(0, 10)) console.log(`[${product}]   linha ${issue.row}: ${issue.message}`);
          console.log(`[${product}] --dry-run: nada gravado.`);
          continue;
        }

        const parsed = product === "SD1" ? parseSd1Fiscal(content) : parseSf1Fiscal(content);
        const imported = await importOperationalRows({
          sourceKind: product,
          fileName: schema.fileName,
          content,
          rows: parsed.rows,
        });
        console.log(`[${product}] GRAVADO | lote ${imported.batchId} | ${imported.rowCount.toLocaleString("pt-BR")} linhas | status ${imported.status} | hash ${imported.fileHash.slice(0, 12)}…`);
      } finally {
        await client.query("select pg_advisory_unlock($1)", [lockId]).catch(() => undefined);
      }
    }
  } finally {
    await client.end().catch(() => undefined);
  }
}

main()
  .then(() => console.log("[operationalSummaryImport] FIM"))
  .catch(error => fail(errorMessage(error)));