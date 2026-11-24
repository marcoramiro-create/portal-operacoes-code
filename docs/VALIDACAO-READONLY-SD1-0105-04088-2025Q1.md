# Validação read-only da SD1 — Indústria 0105 / produto 04088 / 2025Q1

**Data:** 24/11/2026  
**Arquivo:** `/home/ubuntu/upload/SD1-0105.txt`  
**SHA-256 da versão atualizada:** `6bc55b3630312fd0ccf70da279697e6e01d8a5315b11a849af58e34624b79a46`  
**Tamanho da versão atualizada:** 42.699.244 bytes  
**Status:** análise local; nenhum arquivo original, banco ou ambiente remoto alterado.

## 1. Estrutura encontrada

- Arquivo com 359 colunas por linha.
- Primeira linha contém a identificação `SD1`.
- Segunda linha está vazia.
- A linha de cabeçalho textual está presente na terceira linha; a primeira linha de dados começa na quarta linha.
- Os registros foram reprocessados diretamente pelos nomes dos campos do próprio arquivo.
- A filial observada é `0105`.
- O período do arquivo contém registros de 2024 a 2026.

O cabeçalho contém os campos necessários para a validação, incluindo `Filial`, `Produto`, `Quantidade`, `Vlr.Total`, `Cod. Fiscal`, `Documento`, `DT Emissao`, `Serie`, `Armazem`, `TES Selecion`, `ID Hist. SF4` e `Custo Moeda1`.

## 2. Caso controlado

| Campo | Valor |
|---|---|
| Segmento | Indústria |
| Filial | `0105` |
| Produto | `04088` |
| Descrição | Tubo aço 80x80x4,75x6000mm A500 |
| Armazém | `20` |
| Período comparado | Janeiro a março de 2025 |
| CFOP usado | `1101` |
| Documentos | `000102952`, `000102979`, `000103043`, `000103519`, `000104010` |

Foram selecionadas as linhas com filial `0105`, produto `04088`, armazém `20` e CFOP `1101`, seguindo o mesmo escopo da primeira conciliação da Indústria.

## 3. Documentos e custos encontrados na SD1

| Mês | Documento | Quantidade | Vlr. unitário | Vlr. total | Custo Moeda1 | Custo Moeda1 unitário | TES Selecion |
|---|---|---:|---:|---:|---:|---:|---|
| 01/2025 | 000102952 | 31.607 | R$ 6,34 | R$ 200.388,38 | R$ 164.673,94 | R$ 5,2100 | vazio |
| 01/2025 | 000102979 | 9.958 | R$ 6,34 | R$ 63.133,72 | R$ 51.881,63 | R$ 5,2100 | vazio |
| 01/2025 | 000103043 | 3.313 | R$ 6,34 | R$ 21.004,42 | R$ 17.260,89 | R$ 5,2100 | vazio |
| 02/2025 | 000103519 | 30.005 | R$ 6,34 | R$ 190.231,70 | R$ 156.327,44 | R$ 5,2100 | vazio |
| 03/2025 | 000104010 | 23.410 | R$ 6,34 | R$ 148.419,40 | R$ 121.967,19 | R$ 5,2100 | vazio |

Nos cinco documentos controlados, `TES Selecion` está vazio. Portanto, a TES efetivamente aplicada não pode ser identificada diretamente neste recorte. O campo `ID Hist. SF4` também está vazio. Essa conclusão permanece mesmo após a leitura pelo cabeçalho textual correto.

## 4. Consolidação mensal da SD1

| Mês | Documentos | Quantidade | Valor fiscal total | Custo fiscal unitário | Custo Moeda1 total | Custo Moeda1 unitário |
|---|---|---:|---:|---:|---:|---:|
| 01/2025 | 3 | 44.878 | R$ 284.526,52 | R$ 6,3400 | R$ 233.816,46 | R$ 5,210046 |
| 02/2025 | 1 | 30.005 | R$ 190.231,70 | R$ 6,3400 | R$ 156.327,44 | R$ 5,210046 |
| 03/2025 | 1 | 23.410 | R$ 148.419,40 | R$ 6,3400 | R$ 121.967,19 | R$ 5,210047 |

O custo fiscal simples continua sendo `soma(Vlr.Total) / soma(Quantidade)`. O custo da primeira moeda foi calculado como `soma(Custo Moeda1) / soma(Quantidade)`.

## 5. Comparação com a SB9

| Mês | Custo fiscal SD1 | Custo Moeda1 SD1 | SB9 `C Unit 1a M` | Diferença Moeda1 - SB9 | Diferença percentual |
|---|---:|---:|---:|---:|---:|
| 01/2025 | R$ 6,3400 | R$ 5,210046 | R$ 5,2101 | -R$ 0,000054 | -0,0010% |
| 02/2025 | R$ 6,3400 | R$ 5,210046 | R$ 5,2298 | -R$ 0,019754 | -0,3777% |
| 03/2025 | R$ 6,3400 | R$ 5,210047 | R$ 5,2253 | -R$ 0,015253 | -0,2919% |

A diferença anterior entre o custo fiscal de entrada e a SB9 era de aproximadamente 21%. Quando se utiliza o `Custo Moeda1`, a divergência cai para aproximadamente 0,00% em janeiro, 0,38% em fevereiro e 0,29% em março.

## 6. Impostos e despesas observados

Nos cinco registros controlados:

- frete: zero;
- seguro: zero;
- despesas: zero;
- ICMS informado: preenchido;
- IPI informado: preenchido;
- ICMS-ST: zero nos campos observados.

Assim como no caso da Autopeças, o `Custo Moeda1` é inferior ao valor fiscal unitário. A diferença não é explicada por frete, seguro ou despesas explicitamente apropriadas nos campos analisados.

## 7. Interpretação para a Controladoria

A evidência local indica três camadas distintas:

1. **Preço/valor fiscal da entrada:** R$ 6,34 por unidade no primeiro trimestre de 2025.
2. **Custo Moeda1 da SD1:** aproximadamente R$ 5,2100 por unidade.
3. **Custo médio mensal da SB9:** entre R$ 5,2101 e R$ 5,2298 por unidade.

O `Custo Moeda1` reproduz a SB9 com diferença residual muito pequena no trimestre analisado. Isso sustenta a hipótese de que o custo levado ao estoque deriva de um custo líquido/contábil registrado na SD1, e não diretamente do valor fiscal bruto.

A correspondência funcional com `D1_CUSTO1` é forte, mas ainda deve ser confirmada no dicionário técnico quanto à identidade física com esse campo. A TES efetiva foi obtida posteriormente na consulta de documentos: os cinco documentos utilizaram a TES `265`.

## 8. Regra reproduzida para a TES 265

O registro local da SF4 para a TES `265` (filial-base `01`) apresenta os seguintes parâmetros relevantes:

- código fiscal: `1101`;
- calcula ICMS: `Sim`;
- credita ICMS: `Sim`;
- calcula IPI: `Sim`;
- credita IPI: `Sim`;
- PIS/COFINS: `Ambos`;
- crédito de PIS/COFINS: `Credita`;
- alíquota de PIS: `1,65%`;
- alíquota de COFINS: `7,60%`;
- atualização do estoque: `Sim`;
- aplicação do crédito: `Fiscal/Estoque`.

Com esses parâmetros, o custo total da primeira moeda observado na SD1 é reproduzido por:

```text
Custo Moeda1 total ≈ (Vlr.Total - Vlr.ICMS) × (1 - 1,65% - 7,60%)
Custo Moeda1 unitário = Custo Moeda1 total / Quantidade
```

Ou, de forma equivalente:

```text
Custo Moeda1 total ≈ (Vlr.Total - Vlr.ICMS) × 0,9075
```

| Documento | Fórmula calculada | Custo Moeda1 exportado | Diferença |
|---|---:|---:|---:|
| 000102952 | R$ 164.673,94 | R$ 164.673,94 | R$ 0,00 |
| 000102979 | R$ 51.881,64 | R$ 51.881,63 | R$ 0,01 |
| 000103043 | R$ 17.260,89 | R$ 17.260,89 | R$ 0,00 |
| 000103519 | R$ 156.327,45 | R$ 156.327,44 | R$ 0,01 |
| 000104010 | R$ 121.967,19 | R$ 121.967,19 | R$ 0,00 |

O IPI não aparece subtraído separadamente nessa reprodução porque a TES indica crédito de IPI; o resultado observado é explicado pela retirada do ICMS e pela redução de 9,25% correspondente a PIS + COFINS creditáveis. A diferença residual de R$ 0,01 decorre de arredondamento.

Essa é uma reprodução empírica muito forte da regra aplicada ao caso, embora a identidade formal entre o rótulo exportado `Custo Moeda1` e o campo físico `D1_CUSTO1` ainda dependa do dicionário técnico.

## 9. Conclusão provisória

Para o produto `04088`, filial `0105`, armazém `20` e primeiro trimestre de 2025, a melhor explicação encontrada até agora é:

```text
Custo efetivo aproximado da entrada = SD1.Custo Moeda1 / SD1.Quantidade
```

Esse custo efetivo é praticamente igual ao `C Unit 1a M` da SB9 no período analisado. A fórmula deve ser apresentada à Controladoria como **hipótese técnica validada por amostra**, não como regra definitiva, até que sejam confirmados:

- o vínculo formal de `Custo Moeda1` com `D1_CUSTO1`;
- a regra da TES/SF4 efetivamente utilizada;
- o tratamento de saldo inicial, outras movimentações e fechamento mensal;
- a reprodução em outros produtos, armazéns e períodos.

Nenhuma alteração funcional, migração, importação ou operação remota foi executada.
