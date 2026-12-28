import { createHash } from "node:crypto";
import { parseMaterialEntries, parseNfLegal, parsePurchaseOrders, parseStockEvolution } from "./operationalSourceParsers";
// ADITIVO 10/12/2026: reduzidas fiscais SD1/SF1 (frente custo de entrada Autopeças).
import { parseSd1Fiscal, parseSf1Fiscal } from "./autoPartsEntrySourceParsers";
export type OperationalPreviewKind = "PEDIDO_COMPRA" | "NF_LEGAL" | "NF_NATIVA" | "FECHAMENTO_ESTOQUE" | "ENTRADA_NF" | "SD1" | "SF1";
export type OperationalPreview = { sourceKind: OperationalPreviewKind; fileName: string; fileHash: string; sourceRows: number; validRows: number; skippedRows: number; issues: { row: number; field: string; message: string }[]; sampleRows: unknown[] };
function hash(content: Buffer|string){return createHash("sha256").update(content).digest("hex");}
export function previewOperationalImport(sourceKind:OperationalPreviewKind,fileName:string,content:Buffer|string):OperationalPreview{
  // ATENÇÃO À ORDEM: os dois casos fiscais (SD1/SF1) são resolvidos ANTES do
  // encadeamento ternário que termina em parseStockEvolution. Sem isso, SD1 e SF1
  // cairiam no parser de estoque — que não lança erro, devolveria linhas vazias e
  // a prévia exibiria "0 válidos" sem explicar o motivo.
  let parsed: { sourceRows: number; skippedRows: number; rows: unknown[]; issues: { row: number; field: string; message: string }[] };
  if (sourceKind === "SD1") {
    parsed = parseSd1Fiscal(content);
  } else if (sourceKind === "SF1") {
    parsed = parseSf1Fiscal(content);
  } else {
    parsed =
      sourceKind==="PEDIDO_COMPRA"?parsePurchaseOrders(content.toString()):
      sourceKind==="NF_LEGAL"||sourceKind==="NF_NATIVA"?parseNfLegal(content,sourceKind === "NF_NATIVA" ? "PROTHEUS_NATIVA" : "NF_LEGAL"):
      sourceKind==="ENTRADA_NF"?parseMaterialEntries(content):
      parseStockEvolution(content);
  }
  return {sourceKind,fileName,fileHash:hash(content),sourceRows:parsed.sourceRows,validRows:parsed.rows.length,skippedRows:parsed.skippedRows,issues:parsed.issues.slice(0,200),sampleRows:parsed.rows.slice(0,20)};
}