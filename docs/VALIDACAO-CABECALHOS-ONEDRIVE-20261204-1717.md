# Validação read-only dos cabeçalhos reais do OneDrive

**Data/hora da coleta:** 04/12/2026 17:17 (Brasília)
**Arquivo de origem:** `pasted_content_2.txt`
**Modo:** leitura; nenhuma tabela foi reduzida ou publicada durante a coleta.

## Resultado geral

Os arquivos originais mais novos foram localizados na pasta `Cadastros`. Todos os cabeçalhos foram encontrados na linha 3. A validação confirmou que os arquivos têm muito mais colunas do que as necessárias para o Portal.

| Tabela | Arquivo | Colunas originais | Resultado |
|---|---|---:|---|
| SB9 | `SB9 - 202612021451.csv` | 35 | schema compatível |
| SC7 | `SC7 - 202612021429.csv` | 224 | schema compatível |
| SD1 | `SD1 - 202612021508.csv` | 222 | havia `Qtd Entregue` ausente; `Custo Moeda1` confirmado |
| SD2 | `SD2 - 202612021535.csv` | 148 | `Vendedor` ausente |
| SF1 | `SF1 - 202612021422.csv` | 224 | schema compatível |
| SF2 | `SF2 - 202612021449.csv` | 163 | `Filial` disponível e incorporada ao schema |
| SA1 | `SA1 - 202612021344.csv` | 154 | `E-Mail` e `Status` ausentes |
| SA2 | `SA2 - 202612021335.csv` | 188 | endereço/município tinham grafia/encoding divergentes |
| SA3 | `SA3 - 202612021333.csv` | 97 | schema compatível |
| SA4 | `SA4 - 202612021334.csv` | 36 | `End. Padrão` tinha encoding divergente |
| SA5 | `SA5 - 202612021506.csv` | 120 | schema compatível |
| SB1 | `SB1 - 202612010850.csv` | 150 | `Comprador` ausente |
| SB5 | `SB5 - 202612021407.csv` | 148 | cinco campos de classificação propostos ausentes |
| SBZ | `SBZ - 202612010857.csv` | 95 | três campos de classificação propostos ausentes |
| SF4 | `SF4 - 202610141550.csv` | 108 | oito campos propostos ausentes |

## Correções locais aplicadas

O schema central foi ajustado para não gerar colunas vazias ou nomes que não existem no arquivo original:

- `SD1`: removido `Qtd Entregue`; incluído `Custo Moeda1`, necessário para a análise do custo de entrada.
- `SD2`: removido `Vendedor`, ausente no cabeçalho real.
- `SF2`: incluído `Filial`, que existe no cabeçalho e é necessária para o cruzamento por filial.
- `SA1`: removidos `E-Mail` e `Status`, ausentes.
- `SA2`: removidos `Endereço` e `Municipio`, pois a exportação usa nomes com divergência de encoding; não foram substituídos por nomes não confirmados.
- `SA4`: removido `End. Padrão`, com divergência de encoding.
- `SB1`: removido `Comprador`, ausente.
- `SB5`: removidos `Família Peça`, `Marca Peca`, `Linha Peça`, `Tipo Insumo` e `Mat Consumo?`, ausentes.
- `SBZ`: removidos `Marca Peça`, `Linha Peça` e `Família Peça`, ausentes.
- `SF4`: removidos `Mov.Fisica`, `Trf Mat`, `Trf.transito`, `Custo Entr?`, `Entr. Futura`, `Bonificação`, `Venda Pres.` e `Componente`, ausentes.
- `SB9`: permanece somente com `C Unit 1a M` entre as colunas de custo.

## Pontos confirmados

1. A SD1 real contém `Custo Moeda1` e também `TES Selecion`, embora o campo TES esteja vazio em alguns registros já auditados.
2. A SD1 real contém `Tipo Entrada` e `Cod. Fiscal`, preservados para a camada TES/CFOP.
3. A SF4 real contém `Cod. do Tipo`, `Tipo do TES`, `Cod. Fiscal` e `CFOP Estend`, suficientes para o cruzamento cadastral da TES.
4. A SD2 real contém `Grupo`, `Cod. Produto`, `Custo`, `Filial` e `Armazem`, mas não contém `Vendedor`.
5. A SF2 real contém `Filial`, além de número, série, data, cliente e valores da nota.
6. A SB1 real contém `Cod Agregado`, `Codigo`, `Descricao`, `Tipo`, `Familia`, `Sub-familia`, custos e situação.
7. A SBZ real contém filial, produto, parâmetros de estoque e custos, mas não possui os campos de classificação de peça usados na seleção anterior.

## Validação local após o ajuste

- Testes focados: 24 aprovados.
- TypeScript: aprovado.
- `git diff --check`: aprovado.
- OneDrive: nenhuma gravação.
- Banco: nenhuma alteração.
- Homologação/Produção: nenhum deploy nesta etapa.

## Próximo passo

Executar localmente o redutor em modo read-only com os schemas corrigidos, comparar contagem e largura das saídas e somente depois preparar o pacote de Homologação. A publicação das versões reduzidas no OneDrive continua bloqueada até essa validação.
