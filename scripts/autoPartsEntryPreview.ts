// ============================================================
// autoPartsEntryPreview.ts — PRÉVIA read-only do custo de entrada
// de Autopeças (fase 1: SD1 x SF1 x SB1, CFOPs aprovados).
//
// Uso (na VM, dentro de /home/ubuntu/portal-operacoes-homolog):
//   npx tsx --env-file=.env scripts/autoPartsEntryPreview.ts
//   npx tsx --env-file=.env scripts/autoPartsEntryPreview.ts --branch 0303 --product 100000142456
//
// Não grava nada. Lê os últimos lotes SD1/SF1 processados em
// operational_source_rows e passa pelo calculateAutoPartsEntryCost.
// ============================================================
import { Client } from "pg";
import { calculateAutoPartsEntryCost } from "../server/autoPartsEntryCost";
import { readAutoPartsEntryRows } from "../server/autoPartsEntrySourceReader";
const HOMOLOG_ROOT = "/home/ubuntu/portal-operacoes-homolog";
const arg = (name: string): string | undefined => {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
};
const branchArg = arg("branch");
const productArg = arg("product");
const aggregateArg = arg("aggregate");
function fail(message: string): never {
  console.error(`[autoPartsEntryPreview] ERRO: ${message}`);
  process.exit(1);
}
function fmt(value: number | null | undefined, digits = 2): string {
  return value == null ? "—" : value.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
async function main() {
  if (process.cwd() !== HOMOLOG_ROOT) {
    fail(`Execução bloqueada: rode de dentro de ${HOMOLOG_ROOT}.`);
  }
  const client = new Client({
    connectionString: process.env.PORTAL_DATABASE_URL ?? process.env.SUPABASE_DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const dbName = (await client.query<{ n: string }>("select current_database() as n")).rows[0]?.n;
    if (dbName !== "portal_operacoes") fail(`Banco '${dbName}' não é a Homologação autorizada (portal_operacoes).`);
    const batches = (await client.query<{ source_kind: string; id: string }>(
      `select source_kind, id from public.operational_import_batches
        where source_kind in ('SD1','SF1') and status = 'processed'
        order by imported_at desc`,
    )).rows;
    const sd1Batch = batches.find(row => row.source_kind === "SD1");
    const sf1Batch = batches.find(row => row.source_kind === "SF1");
    if (!sd1Batch || !sf1Batch) fail("Não há lote processado de SD1 e SF1 em operational_import_batches.");
    console.log(`[autoPartsEntryPreview] SD1 lote ${sd1Batch.id} | SF1 lote ${sf1Batch.id}`);
    if (branchArg) console.log(`[autoPartsEntryPreview] filtro de filial: ${branchArg}`);
    const read = await readAutoPartsEntryRows(client, {
      sd1BatchId: sd1Batch.id,
      sf1BatchId: sf1Batch.id,
      branchCode: branchArg,
    });
    console.log(
      `[autoPartsEntryPreview] linhas SD1: ${read.sd1Rows} | com SF1: ${read.sf1Matched} | sem SF1: ${read.sf1Unmatched} | sem agregado (SB1): ${read.withoutAggregate}`,
    );
    // ADITIVO 30/12/2026: contadores do leitor (tipo VN/NU e armazém VN) na saída.
    console.log(
      `[autoPartsEntryPreview] excluidas pelo leitor: tipo VN/NU: ${read.excludedProductType} | armazem VN: ${read.excludedWarehouse}`,
    );
    const analysis = calculateAutoPartsEntryCost({
      rows: read.rows,
      branchCode: branchArg,
      productCode: productArg,
      aggregateCode: aggregateArg,
    });
    console.log(
      `[autoPartsEntryPreview] aceitas: ${analysis.acceptedRows} | rejeitadas: ${analysis.rejectedRows} | duplicadas: ${analysis.duplicateRows}`,
    );
    console.log(`[autoPartsEntryPreview] CFOPs encontrados: ${analysis.cfopsFound.join(", ") || "(nenhum)"}`);
    const issuesByCode = new Map<string, number>();
    for (const issue of analysis.issues) issuesByCode.set(issue.code, (issuesByCode.get(issue.code) ?? 0) + 1);
    if (issuesByCode.size) {
      console.log("[autoPartsEntryPreview] motivos de rejeição:");
      for (const [code, count] of [...issuesByCode].sort((a, b) => b[1] - a[1])) console.log(`  ${code}: ${count}`);
    }
    console.log("[autoPartsEntryPreview] resultado mensal (até 60 linhas):");
    console.log("periodo   | filial | arm | agregado      | produto       | qtd         | valor           | custo medio");
    for (const row of analysis.rows.slice(0, 60)) {
      console.log(
        `${row.period} | ${row.branchCode} | ${row.warehouseCode} | ${row.aggregateCode} | ${row.productCode} | ${fmt(row.quantity, 4)} | ${fmt(row.totalValue)} | ${fmt(row.weightedAverageCost, 4)}`,
      );
    }
    if (analysis.rows.length > 60) console.log(`... (${analysis.rows.length - 60} linhas omitidas)`);
  } finally {
    await client.end().catch(() => undefined);
  }
}
main().catch(error => fail(error instanceof Error ? error.message : String(error)));