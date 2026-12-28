import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { publicProcedure, router } from "./_core/trpc";
import { applicationPermissionsForUser, assertPortalAdministrator, getPortalIdentity, type PortalIdentity } from "./supabasePortal";
import { importCatalogRows, importOperationalRows } from "./operationalImportService";
import { parseSa2, parseSb1, parseSb5, parseSb9, parseSbz } from "./protheusCatalogParsers";
import { parseMaterialEntries, parseStockEvolution } from "./operationalSourceParsers";
// ADITIVO 10/12/2026: reduzidas fiscais SD1/SF1 (frente custo de entrada Autopeças).
import { parseSd1Fiscal, parseSf1Fiscal } from "./autoPartsEntrySourceParsers";
import { previewCatalogImport } from "./operationalCatalogPreview";
import { previewOperationalImport } from "./operationalSourcePreview";
import { previewOperationMap } from "./operationMapPreview";
import { obterCurvaIndustriaAtual, recalcularCurvaIndustria } from "./industryCurveService";
import { listImportHistory } from "./importHistoryService";
function auth(headers: Record<string, string | string[] | undefined>) { const value = headers.authorization; return Array.isArray(value) ? value[0] : value; }
const fileInput = z.object({ fileName: z.string().trim().min(1).max(255), contentBase64: z.string().min(1) });
const catalogKind = z.enum(["SB1", "SBZ", "SB5", "SA2"]);
const previewKind = z.enum(["SB1", "SBZ", "SB5", "SA2", "SB9"]);
function parseCatalog(kind: "SB1" | "SBZ" | "SB5" | "SA2", content: Buffer) {
  if (kind === "SB1") return parseSb1(content);
  if (kind === "SBZ") return parseSbz(content);
  if (kind === "SB5") return parseSb5(content);
  return parseSa2(content);
}
async function admin(ctx: { req: { headers: Record<string, string | string[] | undefined> } }) { const identity = await getPortalIdentity(auth(ctx.req.headers)); assertPortalAdministrator(identity); }
// ----- PERMISSÃO Curva ABC da Indústria (01/10/2026) -----
// Mesmo padrão do Recebimento NF: aceita o nó "curva-abc-industria" OU o PAI
// "suprimentos-estoques" (regra pai-libera-filho também no servidor).
async function curvaIndustriaPermissions(identity: PortalIdentity) {
  const [child, parent] = await Promise.all([
    applicationPermissionsForUser(identity, "curva-abc-industria"),
    applicationPermissionsForUser(identity, "suprimentos-estoques"),
  ]);
  return { view: child.view || parent.view, manage: child.manage || parent.manage, approve: child.approve || parent.approve };
}
async function assertCurvaIndustriaPermission(identity: PortalIdentity, permission: "view" | "manage") {
  if (identity.isDevelopmentAdmin) return;
  const permissions = await curvaIndustriaPermissions(identity);
  if (!permissions[permission]) throw new TRPCError({ code: "FORBIDDEN", message: "Seu usuário não possui o nível de acesso necessário neste módulo." });
}
export const operationalImportRouter = router({
  history: publicProcedure.query(async ({ ctx }) => { await admin(ctx); return listImportHistory(); }),
  previewOperationMap: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationMap(input.fileName, content); }),
  previewPurchaseOrders: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationalImport("PEDIDO_COMPRA", input.fileName, content); }),
  previewNfLegal: publicProcedure.input(fileInput.extend({ sourceKind: z.enum(["NF_LEGAL", "NF_NATIVA"]) })).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationalImport(input.sourceKind, input.fileName, content); }),
  previewStockEvolution: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parserInput = input.fileName.toLowerCase().endsWith(".csv") ? content.toString("utf8") : content; return previewOperationalImport("FECHAMENTO_ESTOQUE", input.fileName, parserInput); }),
  previewMaterialEntries: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationalImport("ENTRADA_NF", input.fileName, content); }),
  // ADITIVO 10/12/2026 — prévia das reduzidas fiscais. Sempre texto: as duas
  // reduzidas são CSV por contrato (onedriveSummaryWriter grava .csv).
  // A prévia NÃO grava nada; apenas valida cabeçalho e devolve contagens.
  previewSd1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationalImport("SD1", input.fileName, content.toString("utf8")); }),
  previewSf1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewOperationalImport("SF1", input.fileName, content.toString("utf8")); }),
  previewSb1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewCatalogImport("SB1", input.fileName, content); }),
  previewSbz: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewCatalogImport("SBZ", input.fileName, content); }),
  previewSb5: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewCatalogImport("SB5", input.fileName, content); }),
  previewSa2: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewCatalogImport("SA2", input.fileName, content); }),
  previewCatalog: publicProcedure.input(fileInput.extend({ sourceKind: previewKind })).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); return previewCatalogImport(input.sourceKind, input.fileName, content); }),
  importSb1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseSb1(content); return importCatalogRows({ sourceKind: "SB1", fileName: input.fileName, content, rows: parsed.rows }); }),
  importSbz: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseSbz(content); return importCatalogRows({ sourceKind: "SBZ", fileName: input.fileName, content, rows: parsed.rows }); }),
  importSb5: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseSb5(content); return importCatalogRows({ sourceKind: "SB5", fileName: input.fileName, content, rows: parsed.rows }); }),
  importSa2: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseSa2(content); return importCatalogRows({ sourceKind: "SA2", fileName: input.fileName, content, rows: parsed.rows }); }),
  importSb9: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseSb9(content); return importOperationalRows({ sourceKind: "SB9", fileName: input.fileName, content, rows: parsed.rows }); }),
  importCatalog: publicProcedure.input(fileInput.extend({ sourceKind: catalogKind })).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseCatalog(input.sourceKind, content); return importCatalogRows({ sourceKind: input.sourceKind, fileName: input.fileName, content, rows: parsed.rows }); }),
  importStockEvolution: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => {
    await admin(ctx);
    const content = Buffer.from(input.contentBase64, "base64");
    const parserInput = input.fileName.toLowerCase().endsWith(".csv") ? content.toString("utf8") : content;
    const parsed = parseStockEvolution(parserInput);
    const imported = await importOperationalRows({ sourceKind: "FECHAMENTO_ESTOQUE", fileName: input.fileName, content, rows: parsed.rows });
    // O recálculo da Curva ABC fica separado para não manter uma operação
    // pesada dentro da mesma requisição de upload/importação.
    return {
      ...imported,
      curva: null,
      curvaErro: "Importação concluída. Recalcule a Curva ABC da Indústria separadamente.",
    };
  }),
  importMaterialEntries: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => { await admin(ctx); const content = Buffer.from(input.contentBase64, "base64"); const parsed = parseMaterialEntries(content); return importOperationalRows({ sourceKind: "ENTRADA_NF", fileName: input.fileName, content, rows: parsed.rows }); }),
  // ADITIVO 10/12/2026 — gravação das reduzidas fiscais.
  // IMPORTANTE: cada uma grava SEU PRÓPRIO lote em operational_import_batches,
  // com source_kind próprio ("SD1" / "SF1"). O vínculo SD1 x SF1 NÃO acontece
  // aqui: é resolvido na leitura (resolveFiscalEntries), não na escrita.
  // Isso mantém a importação independente — subir só a SD1 não exige a SF1.
  importSd1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => {
    await admin(ctx);
    const content = Buffer.from(input.contentBase64, "base64");
    const parsed = parseSd1Fiscal(content);
    return importOperationalRows({ sourceKind: "SD1", fileName: input.fileName, content, rows: parsed.rows });
  }),
  importSf1: publicProcedure.input(fileInput).mutation(async ({ ctx, input }) => {
    await admin(ctx);
    const content = Buffer.from(input.contentBase64, "base64");
    const parsed = parseSf1Fiscal(content);
    return importOperationalRows({ sourceKind: "SF1", fileName: input.fileName, content, rows: parsed.rows });
  }),
  // Botão manual "Recalcular curva" — exige permissão de GERENCIAR no módulo (ou admin)
  recalcularCurvaIndustria: publicProcedure.mutation(async ({ ctx }) => {
    const identity = await getPortalIdentity(auth(ctx.req.headers));
    await assertCurvaIndustriaPermission(identity, "manage");
    return recalcularCurvaIndustria();
  }),
  // Leitura da curva corrente (tela Curva ABC da Indústria) — exige permissão de VISUALIZAR no módulo (ou admin)
  curvaIndustriaAtual: publicProcedure.query(async ({ ctx }) => {
    const identity = await getPortalIdentity(auth(ctx.req.headers));
    await assertCurvaIndustriaPermission(identity, "view");
    return obterCurvaIndustriaAtual();
  }),
});