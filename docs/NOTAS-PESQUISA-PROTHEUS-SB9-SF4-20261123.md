# Notas de pesquisa — Protheus, SB9, custo médio e SF4

**Data:** 23/11/2026
**Escopo:** pesquisa externa usada apenas para orientar a validação local read-only. Nenhuma alteração remota foi feita.

## Fontes consultadas

- TOTVS, formação do CMV/custo médio: https://centraldeatendimento.totvs.com/hc/pt-br/articles/29586504205591-Cross-Segmento-Backoffice-Linha-Protheus-SIGAEST-Como-%C3%A9-formado-o-CMV-custo-medio-da-mercadoria-vendida-no-Protheus
- TOTVS, importância da SB9: https://centraldeatendimento.totvs.com/hc/pt-br/articles/360016346632-Cross-Segmento-Backoffice-Linha-Protheus-SIGAEST-Import%C3%A2ncia-da-Tabela-SB9-Saldos-Iniciais
- TOTVS, custo de entrada e impostos na TES: https://centraldeatendimento.totvs.com/hc/pt-br/articles/19509172274455-Cross-Segmento-Backoffice-Linha-Protheus-SIGAEST-Como-configurar-o-custo-de-entrada-com-impostos-na-TES
- 2F Consultoria, recálculo do custo médio: https://www.2fconsultoria.com.br/2024/05/recalculo-do-custo-medio-no-protheus-erp-totvs/

## Achados relevantes

A TOTVS descreve o custo médio como média ponderada. Para o cenário mensal, a base é formada pelo valor do saldo anterior da SB9 somado às compras, dividido pela quantidade do saldo anterior somada às compras. A SB9 registra saldos físicos e de custo e recebe dados de fechamento/virada de saldos.

A TES pode alterar a composição do custo de entrada conforme cálculo e crédito de ICMS, IPI, ICMS-ST, frete, despesas e outros tributos. Portanto, valor fiscal simples de SD1 não é necessariamente igual ao custo efetivo levado ao estoque.

A fonte independente registra que o Protheus pode processar o custo de forma mensal, diária ou sequencial, e que movimentos internos, saídas e a ordem dos movimentos podem alterar o resultado.

## Validação local iniciada

O arquivo anexado `SF4-202610141550.csv` possui 1.368.396 bytes, BOM UTF-8, duas linhas iniciais de identificação/vazio e cabeçalho na terceira linha. Possui 342 colunas.

Amostras locais SD1 não trazem uma coluna explícita de TES preenchida nos casos selecionados; `Tipo Entrada` está vazio. Os CFOPs encontrados nos casos são `2102` para Autopeças 0303/produto 100000142456 e `1101` para Indústria 0105/produto 04088. O próximo passo é localizar na SF4 os registros por filial e `Cod. Fiscal`, especialmente os campos `Cod. do Tipo`, `Tipo do TES`, `Calcula IPI`, `Cred. ICMS`, `Credita IPI`, `Atu.Estoque`, `Calcula ICMS`, `Agrega Valor`, `Agrega Solid`, `Crd.ICMS ST`, `Qtd.Zerada`, `Custo Entr?` e campos de frete/despesas.
