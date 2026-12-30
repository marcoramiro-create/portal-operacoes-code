// ============================================================
// cfopCategory.ts — Categoria de negócio do CFOP de ENTRADA.
//
// REGRA DE NEGÓCIO (Marco, 30/12/2026):
//   "os dados não podem ser desprezados. As compras serão tratadas por um
//    indicador e as transferências por outro. Importação, se houver, tem
//    que entrar nas compras."
//
// Portanto: NENHUM CFOP é descartado. Cada linha da SD1 vira um fato mensal
// com a sua categoria ao lado, e a LEITURA filtra por categoria.
//
// A tabela abaixo foi gerada a partir do TÍTULO OFICIAL do Anexo II do
// Convênio SINIEF s/nº/1970 (Informe Técnico 2023.002 v2.10, Tabela de CFOP
// publicada em 04/09/2026 pelo Portal da NF-e, conferida em 30/12/2026).
// Não é lista inventada: cada código foi classificado pelo seu título.
//
// CFOP que aparecer na origem e não estiver nesta tabela cai em `OUTRAS`
// — é MANTIDO no read model e reportado em `unknownCfops`, nunca descartado.
// ============================================================

export const CFOP_CATEGORIES = [
  "COMPRA",
  "TRANSFERENCIA",
  "DEVOLUCAO",
  "SIMBOLICO",
  "NAO_MERCADORIA",
  "OUTRAS",
  "SEM_CFOP",
] as const;

export type CfopCategory = (typeof CFOP_CATEGORIES)[number];

/** Categoria que entra em cada indicador. Importação é subcategoria de COMPRA. */
export const PURCHASE_CATEGORIES: readonly CfopCategory[] = ["COMPRA"];
export const TRANSFER_CATEGORIES: readonly CfopCategory[] = ["TRANSFERENCIA"];

/**
 * Categoria por CFOP, na ordem do Anexo II. O comentário ao lado é o título
 * oficial resumido — a razão de cada classificação auditável.
 */
export const CFOP_CATEGORY_BY_CODE: Readonly<Record<string, CfopCategory>> = {
  // ---- COMPRA ----
  "1101": "COMPRA", // Compra para industrialização ou produção rural.
  "1102": "COMPRA", // Compra para comercialização.
  "1117": "COMPRA", // Compra para comercialização originada de encomenda para recebimento futuro.
  "1121": "COMPRA", // Compra para comercialização, em venda à ordem, já recebida do vendedor remetente.
  "1128": "COMPRA", // Compra para utilização na prestação de serviço sujeita ao ISSQN.
  "1401": "COMPRA", // Compra para industrialização ou produção rural em operação com mercadoria sujeita ao ...
  "1403": "COMPRA", // Compra para comercialização em operação com mercadoria sujeita ao regime de substitui...
  "2101": "COMPRA", // Compra para industrialização ou produção rural.
  "2102": "COMPRA", // Compra para comercialização.
  "2116": "COMPRA", // Compra para industrialização ou produção rural originada de encomenda para recebiment...
  "2121": "COMPRA", // Compra para comercialização, em venda à ordem, já recebida do vendedor remetente.
  "2128": "COMPRA", // Compra para utilização na prestação de serviço sujeita ao ISSQN.
  "2403": "COMPRA", // Compra para comercialização em operação com mercadoria sujeita ao regime de substitui...
  "3101": "COMPRA", // Compra para industrialização ou produção rural.
  "3102": "COMPRA", // Compra para comercialização.

  // ---- TRANSFERENCIA ----
  "1151": "TRANSFERENCIA", // Transferência para industrialização ou produção rural.
  "1152": "TRANSFERENCIA", // Transferência para comercialização.
  "1408": "TRANSFERENCIA", // Transferência para industrialização ou produção rural em operação com mercadoria suje...
  "1409": "TRANSFERENCIA", // Transferência para comercialização em operação com mercadoria sujeita ao regime de su...
  "2152": "TRANSFERENCIA", // Transferência para comercialização.
  "2409": "TRANSFERENCIA", // Transferência para comercialização em operação com mercadoria sujeita ao regime de su...

  // ---- DEVOLUCAO ----
  "1201": "DEVOLUCAO", // Devolução de venda de produção do estabelecimento.
  "1202": "DEVOLUCAO", // Devolução de venda de mercadoria adquirida ou recebida de terceiros, ou qualquer devo...
  "1411": "DEVOLUCAO", // Devolução de venda de mercadoria adquirida ou recebida de terceiros em operação com m...
  "2201": "DEVOLUCAO", // Devolução de venda de produção do estabelecimento.
  "2202": "DEVOLUCAO", // Devolução de venda de mercadoria adquirida ou recebida de terceiros, ou qualquer devo...
  "2411": "DEVOLUCAO", // Devolução de venda de mercadoria adquirida ou recebida de terceiros em operação com m...

  // ---- SIMBOLICO ----
  "1601": "SIMBOLICO", // Recebimento, por transferência, de crédito de ICMS.
  "1602": "SIMBOLICO", // Recebimento, por transferência, de saldo credor de ICMS de outro estabelecimento da m...
  "1605": "SIMBOLICO", // Recebimento, por transferência, de saldo devedor de ICMS de outro estabelecimento da ...

  // ---- NAO_MERCADORIA ----
  "1124": "NAO_MERCADORIA", // Industrialização efetuada por outra empresa.
  "1253": "NAO_MERCADORIA", // Compra de energia elétrica por estabelecimento comercial.
  "1303": "NAO_MERCADORIA", // Aquisição de serviço de comunicação por estabelecimento comercial.
  "1352": "NAO_MERCADORIA", // Aquisição de serviço de transporte por estabelecimento industrial.
  "1353": "NAO_MERCADORIA", // Aquisição de serviço de transporte por estabelecimento comercial.
  "1407": "NAO_MERCADORIA", // Compra de mercadoria para uso ou consumo cuja mercadoria está sujeita ao regime de su...
  "1551": "NAO_MERCADORIA", // Compra de bem para o ativo imobilizado.
  "1554": "NAO_MERCADORIA", // Retorno de bem do ativo imobilizado remetido para uso fora do estabelecimento.
  "1556": "NAO_MERCADORIA", // Compra de material para uso ou consumo.
  "1653": "NAO_MERCADORIA", // Compra de combustíveis ou lubrificantes por consumidor ou usuário final.
  "1901": "NAO_MERCADORIA", // Entrada para industrialização por encomenda.
  "1902": "NAO_MERCADORIA", // Retorno de mercadoria remetida para industrialização por encomenda.
  "1908": "NAO_MERCADORIA", // Entrada de bem por conta de contrato de comodato ou locação.
  "1910": "NAO_MERCADORIA", // Entrada de bonificação, doação ou brinde.
  "1911": "NAO_MERCADORIA", // Entrada de amostra grátis.
  "1912": "NAO_MERCADORIA", // Entrada de mercadoria ou bem recebido para demonstração ou mostruário.
  "1913": "NAO_MERCADORIA", // Retorno de mercadoria ou bem remetido para demonstração, mostruário ou treinamento.
  "1914": "NAO_MERCADORIA", // Retorno de mercadoria ou bem remetido para exposição ou feira.
  "1915": "NAO_MERCADORIA", // Entrada de mercadoria ou bem recebido para conserto ou reparo.
  "1916": "NAO_MERCADORIA", // Retorno de mercadoria ou bem remetido para conserto ou reparo.
  "1917": "NAO_MERCADORIA", // Entrada de mercadoria recebida em consignação mercantil ou industrial.
  "1920": "NAO_MERCADORIA", // Entrada de embalagens, bombonas, vasilhames, sacarias, pallets ou assemelhados.
  "1922": "NAO_MERCADORIA", // Lançamento efetuado a título de simples faturamento decorrente de compra para recebim...
  "1923": "NAO_MERCADORIA", // Entrada de mercadoria recebida do vendedor remetente, em venda à ordem.
  "1932": "NAO_MERCADORIA", // Aquisição de serviço de transporte iniciado em unidade da Federação diversa daquela o...
  "1933": "NAO_MERCADORIA", // Aquisição de serviço sujeito ao ISSQN.
  "2253": "NAO_MERCADORIA", // Compra de energia elétrica por estabelecimento comercial.
  "2303": "NAO_MERCADORIA", // Aquisição de serviço de comunicação por estabelecimento comercial.
  "2352": "NAO_MERCADORIA", // Aquisição de serviço de transporte por estabelecimento industrial.
  "2353": "NAO_MERCADORIA", // Aquisição de serviço de transporte por estabelecimento comercial.
  "2407": "NAO_MERCADORIA", // Compra de mercadoria para uso ou consumo cuja mercadoria está sujeita ao regime de su...
  "2551": "NAO_MERCADORIA", // Compra de bem para o ativo imobilizado.
  "2554": "NAO_MERCADORIA", // Retorno de bem do ativo imobilizado remetido para uso fora do estabelecimento.
  "2556": "NAO_MERCADORIA", // Compra de material para uso ou consumo.
  "2653": "NAO_MERCADORIA", // Compra de combustíveis ou lubrificantes por consumidor ou usuário final.
  "2901": "NAO_MERCADORIA", // Entrada para industrialização por encomenda.
  "2902": "NAO_MERCADORIA", // Retorno de mercadoria remetida para industrialização por encomenda.
  "2908": "NAO_MERCADORIA", // Entrada de bem por conta de contrato de comodato ou locação.
  "2910": "NAO_MERCADORIA", // Entrada de bonificação, doação ou brinde.
  "2911": "NAO_MERCADORIA", // Entrada de amostra grátis.
  "2912": "NAO_MERCADORIA", // Entrada de mercadoria ou bem recebido para demonstração ou mostruário.
  "2913": "NAO_MERCADORIA", // Retorno de mercadoria ou bem remetido para demonstração, mostruário ou treinamento.
  "2915": "NAO_MERCADORIA", // Entrada de mercadoria ou bem recebido para conserto ou reparo.
  "2916": "NAO_MERCADORIA", // Retorno de mercadoria ou bem remetido para conserto ou reparo.
  "2917": "NAO_MERCADORIA", // Entrada de mercadoria recebida em consignação mercantil ou industrial.
  "2920": "NAO_MERCADORIA", // Entrada de embalagens, bombonas, vasilhames, sacarias, pallets ou assemelhados.
  "2922": "NAO_MERCADORIA", // Lançamento efetuado a título de simples faturamento decorrente de compra para recebim...
  "2923": "NAO_MERCADORIA", // Entrada de mercadoria recebida do vendedor remetente, em venda à ordem.
  "2924": "NAO_MERCADORIA", // Entrada para industrialização por conta e ordem do adquirente da mercadoria, quando e...
  "2932": "NAO_MERCADORIA", // Aquisição de serviço de transporte iniciado em unidade da Federação diversa daquela o...
  "2933": "NAO_MERCADORIA", // Aquisição de serviço sujeito ao ISSQN.

  // ---- OUTRAS ----
  "1949": "OUTRAS", // Outra entrada de mercadoria ou prestação de serviço não especificada.
  "2949": "OUTRAS", // Outra entrada de mercadoria ou prestação de serviço não especificada.
  "3949": "OUTRAS", // Outra entrada de mercadoria ou prestação de serviço não especificada.

};

/**
 * Classifica um CFOP de entrada. Nunca lança e nunca descarta: um código
 * desconhecido vira OUTRAS (fica no read model, visível para correção).
 */
export function classifyCfopCategory(cfop: string | null | undefined): CfopCategory {
  const code = String(cfop ?? "").replace(/\D/g, "").padStart(4, "0").slice(-4);
  if (!code || code === "0000") return "SEM_CFOP";
  return CFOP_CATEGORY_BY_CODE[code] ?? "OUTRAS";
}

/** O CFOP é uma compra de mercadoria? (inclui importação) */
export function isPurchaseCfop(cfop: string | null | undefined): boolean {
  return classifyCfopCategory(cfop) === "COMPRA";
}

/** O CFOP é uma transferência entre estabelecimentos? */
export function isTransferCfop(cfop: string | null | undefined): boolean {
  return classifyCfopCategory(cfop) === "TRANSFERENCIA";
}

/** O CFOP é do exterior (importação)? Entra em COMPRA, mas é rastreável. */
export function isImportCfop(cfop: string | null | undefined): boolean {
  const code = String(cfop ?? "").replace(/\D/g, "").padStart(4, "0").slice(-4);
  return code.startsWith("3") && CFOP_CATEGORY_BY_CODE[code] === "COMPRA";
}
