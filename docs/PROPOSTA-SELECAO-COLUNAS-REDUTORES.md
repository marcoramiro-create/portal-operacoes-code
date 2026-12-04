# Proposta de seleção funcional das colunas dos redutores

**Data:** 04/12/2026  
**Branch:** `chore/sincronizacao-github`  
**Status:** proposta local; nenhum arquivo do OneDrive, banco, Homologação ou Produção foi alterado.

## Critério

Cada coluna deve ter uma finalidade explícita: chave de cruzamento, cálculo, filtro, classificação, auditoria ou exibição. O redutor deve preservar os valores como texto, inclusive zeros à esquerda e códigos com sufixos.

A SB9 já foi ajustada para manter somente `C Unit 1a M` entre as colunas `C Unit`.

## Seleção proposta

### SB9 — saldo e custo mensal

```text
Filial
Produto
Armazem
Data Saldo
C Unit 1a M
Qtd.Inic.Mes
Sld.Ini.Mes
Grupo
Cod. Produto
Custo Stand.
R Unitario
```

Uso: custo mensal da SB9, saldo inicial, filial, armazém, produto, agregado/grupo e auditoria.

### SB1 — produto, agregado e classificação

```text
Grupo
Sub Grupo
Cod Agregado
Codigo
Descricao
Familia
Sub-familia
Pos.IPI/NCM
CEST
Tipo
Seg.Un.Medi.
Unidade
Armazem Pad.
Preco Venda
Custo Stand.
Ult. Preco
Ult. Compra
Peso Liquido
Peso Bruto
Cod Barras
Forn. Padrao
Fabricante
Grupo Trib.
Produto Pai
Situacao
```

Remover da seleção inicial: parâmetros MRP, lotes, embalagem, comprador e campos de operação que não participam dos cruzamentos atuais. Reavaliar depois se o Portal exibir esses filtros.

### SBZ — produto por filial e estoque

```text
Filial
Codigo
Armazem Pad.
Ult. Compra
Custo Stand.
Ult. Preco
Ult. Calculo
Estoq Minimo
Estoq Maximo
Seguranca
Tipo de C.Q.
Marca Peça
Linha Peça
Família Peça
Bloqueado?
Tipo
Class
Cons.Inicial
```

Remover da seleção inicial: campos de entrega e moeda, salvo se a tela de estoque passar a utilizá-los.

### SD1 — itens das entradas

```text
Filial
Item NF
Produto
Desc.Produto
Unidade
NCM Prod.
Quantidade
Vlr.Unitario
Vlr.Total
Forn/Cliente
Loja
Documento
Serie
DT Emissao
Armazem
DT Digitacao
DT Custo
Cod. Fiscal
Tipo Entrada
No do Pedido
Item do Ped.
Peso total
Vlr. Frete
Vlr. Seguro
Vlr. Despesa
Num.Sequenc.
Status Serv.
```

Uso: custo e quantidade de entrada, CFOP/TES, fornecedor, filial, armazém, documento, datas e auditoria. `Tipo Entrada` deve ser preservado enquanto o de-para do cabeçalho continuar sendo o nome efetivo da TES na exportação. Não remover frete, seguro ou despesas: mesmo zerados nos casos testados, são necessários para explicar divergências.

### SF1 — cabeçalho das entradas

```text
Filial
Numero
Serie
Dt. Receb.
Fornecedor
Loja
Nome Forn.
DT Emissao
Estado
Vlr.Frete
Vlr.Despesas
Vlr.Seguro
Base p/ICMS
Vlr.ICMS
Base p/IPI
Vlr.IPI
Vlr.Mercad
Vlr.Bruto
Tipo da Nota
Descontos
Dt.Digitacao
Status
```

Uso: vínculo do cabeçalho com SD1, datas, fornecedor e conferência fiscal/financeira. Os valores da nota inteira não devem ser atribuídos automaticamente a um item sem regra de rateio.

### SD2 — itens das saídas

```text
Filial
Item
Produto
Unidade
Quantidade
Vlr.Unitario
Vlr.Total
Vlr.IPI
Vlr.ICMS
Tipo Saida
Cod. Fiscal
Desc.Item
Aliq. ICMS
Peso total
No do Pedido
Cliente
Loja
Item do Ped.
Num. Docto.
Armazem
Serie
Emissao
Custo
Vendedor
Estado Dest.
```

Uso: vendas de Autopeças, quantidade, valor, CFOP, cliente, filial, armazém, documento, vendedor e auditoria.

### SF2 — cabeçalho das saídas

```text
Numero
Serie Docto.
NF Eletr.
DT Emissao
Cliente
Loja
Estado
Vlr.Frete
Vlr.Seguro
Vlr.Bruto
Vlr.ICMS
Base p/ICMS
Vlr.IPI
Vlr.Mercad
Descontos
Tipo da nota
Vendedor 1
```

Uso: vínculo e validação do cabeçalho das vendas. Remover dados de cobrança, transporte nominal e títulos enquanto não forem utilizados na análise.

### SF4 — TES e regras operacionais

```text
Filial
Cod. do Tipo
Tipo do TES
Tp.Contabil
Cod. Fiscal
CFOP Estend
Calcula IPI
Cred. ICMS
Gera Dupl.
Atu.Estoque
Atu.Pr.Compr
Calcula ICMS
Poder Terc.
Mov. Projet.
Mat.Consumo
Agrega Valor
Bloqueado
Tipo Operac.
Trans filial
Op.Movimento
Finalidade
Mov.Fisica
Trf Mat
Trf.transito
Custo Entr?
Entr. Futura
Bonificação
Venda Pres.
Componente
```

Uso: interpretação da TES/CFOP, atualização de estoque, custo de entrada, compras, transferências, devoluções e auditoria da regra fiscal.

### SC7 — pedidos de compra

```text
Filial
Tipo
Item
Produto
Descricao
Quantidade
Unidade
Ult.Compra
Prc Unitario
% Desc.Item
Prev Entrega
Entrega
Vlr.Total
Tp Pedido
Nome Fornec
Status Pedid
DT Emissao
Numero PC
Qtd.Entregue
Qtd.a Classi
Fornecedor
Loja
Centro Custo
Filial Entr.
Armazem
Cod. Usuario
Solicitante
Cod.Comprad.
Tipo Compra
```

Uso: pedido, fornecedor, produto, quantidade, custo, entrega, filial de entrada, armazém e acompanhamento.

### SA1 — clientes

```text
Codigo
Loja
CNPJ/CPF
Nome
N Fantasia
Municipio
Estado
Tipo
Cond. Pagto
Status
Vendedor PEC
```

### SA2 — fornecedores

```text
Codigo
Loja
CNPJ/CPF
Razao Social
N Fantasia
Municipio
Estado
Natureza
Cond. Pagto
Status
Grupo
Fabricante
```

### SA3 — vendedores

```text
Codigo
Nome
Tipo
Filial Vend
Regiao
Supervisor
Gerente
Comissao
Tipo Vend.
Bloqueado?
```

### SA4 — transportadoras

```text
Codigo
CNPJ/CPF
Nome
Estado
Municipio
Tipo
RNTRC
```

### SA5 — fornecedor e produto

```text
Fornecedor
Loja
Nome
Produto
Descricao
Cod.Prod.For
1a. Quant.
2a. Quant.
3a. Quant.
4a. Quant.
5a. Quant.
1o. Preco
2o. Preco
3o. Preco
4o. Preco
5o. Preco
1a. Data
2a. Data
3a. Data
4a. Data
Lead Time
Lote Minimo
Lote Multip.
Moeda Utiliz
Status
Fabricante
Vlr.Ult.FOB
Ult. Entrega
Quant.Cotada
```

### SB5 — características complementares

```text
Produto
Cod.Desenho
Comprimento
Largura
Altura
Espessura
Estado Fisic
Car.Perigosa
Zona Armaz.
Marca
Cod. Grupo
Família Peça
Marca Peca
Linha Peça
Tipo Insumo
Mat Consumo?
Peso
Modelo
```

### SB2

Permanece sem redução configurada até existir uma definição funcional dos campos necessários para estoque por produto, filial e armazém.

## Validações antes de alterar o código

1. Confirmar que os nomes propostos existem exatamente nos cabeçalhos reais pós-fechamento.
2. Confirmar que `Tipo Entrada` é o nome exportado para TES em SD1.
3. Confirmar as chaves de ligação entre SF1–SD1 e SF2–SD2.
4. Confirmar se `R Unitario` continuará sendo usado apenas para auditoria da SB9.
5. Executar os redutores em modo local/read-only e comparar contagem, largura, campos ausentes e ocorrências de notação científica.
6. Somente depois atualizar o schema central e publicar as reduções no OneDrive.

## Atualização após validação real — 04/12/2026 17:17

A validação read-only dos arquivos pós-fechamento confirmou que parte da seleção acima era apenas proposta e não corresponde exatamente aos nomes/colunas exportados. A seleção efetiva passou a ser a definida em `server/onedriveSummarySchemas.ts` e detalhada em `docs/VALIDACAO-CABECALHOS-ONEDRIVE-20261204-1717.md`.

As principais correções foram: incluir `Custo Moeda1` na SD1; incluir `Filial` na SF2; remover `Qtd Entregue` da SD1, `Vendedor` da SD2, `E-Mail` e `Status` da SA1, `Endereço` e `Municipio` da SA2, `End. Padrão` da SA4, `Comprador` da SB1, os cinco campos de classificação ausentes da SB5, os três campos de classificação ausentes da SBZ e os oito flags ausentes da SF4. A SB9 permanece somente com `C Unit 1a M` entre os custos unitários.

Enquanto não houver um de-para oficial para nomes com encoding divergente, não serão incluídos no schema nomes apenas aproximados, pois o writer preencheria esses campos com strings vazias. A proposta original permanece como referência funcional; o relatório datado e o schema central são a fonte de verdade para a próxima redução.
