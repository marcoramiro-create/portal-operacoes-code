# Validação read-only da SD1 reduzida — Autopeças 0303 / 2025Q1

**Data:** 23/11/2026
**Arquivo:** `/home/ubuntu/upload/SD1-0101e0303.txt`
**SHA-256:** `9f54412c90f147d9d50b113a0d0338322cc5b70b0e4dc40119391fe3a74437c1`
**Tamanho:** 117.706.277 bytes
**Status:** análise local; nenhum arquivo original, banco ou ambiente remoto alterado.

## 1. Estrutura encontrada

- Duas linhas iniciais de identificação/metadados.
- Cabeçalho efetivo na terceira linha.
- Separador `;`.
- 359 colunas.
- 123.273 linhas de dados.
- Filiais presentes: `0101` e `0303`.
- Período observado: `01/01/2024` a `31/12/2025`.
- A filial `0105` não está presente neste arquivo.

O campo literal `D1_TES` não aparece no cabeçalho. Existe o campo `TES Selecion`, mas ele está vazio nos registros controlados de Autopeças. Também existe `ID Hist. SF4`, igualmente vazio nesses registros.

O campo `Custo Moeda1` está presente e preenchido nos registros controlados. Ele é um candidato forte a ser a representação exportada do custo da primeira moeda, potencialmente relacionado ao `D1_CUSTO1`, mas essa correspondência de nomenclatura ainda deve ser confirmada no dicionário/exportador Protheus antes de tratá-la como identidade formal.

## 2. Caso Autopeças localizado

Os documentos do produto focal foram localizados pela filial, documento, CFOP e descrição. O código do produto aparece como `1E+11` nas linhas do caso, indicando perda/formatação científica do código numérico na exportação reduzida; a descrição e os documentos permitem separar o item focal da variante.

### Produto focal — Tambor de freio 16,5x8 Outboard

| Documento | Série | Data | Quantidade | Vlr. unitário | Vlr. total | Custo Moeda1 | Custo Moeda1 unitário | CFOP | TES Selecion |
|---|---:|---|---:|---:|---:|---:|---:|---:|---|
| 000007303 | 100 | 29/01/2025 | 64 | R$ 420,35 | R$ 26.902,40 | R$ 23.579,29 | R$ 368,4264 | 2102 | vazio |
| 000007598 | 100 | 24/03/2025 | 48 | R$ 420,35 | R$ 20.176,80 | R$ 17.684,46 | R$ 368,4263 | 2102 | vazio |
| 000072236 | 2 | 13/03/2025 | 80 | R$ 507,00 | R$ 40.560,00 | R$ 34.231,63 | R$ 427,8954 | 2102 | vazio |

### Consolidação do produto focal

| Mês | Quantidade | Valor fiscal simples | Custo fiscal simples | Custo Moeda1 | Custo Moeda1 médio |
|---|---:|---:|---:|---:|---:|
| 01/2025 | 64 | R$ 26.902,40 | R$ 420,3500 | R$ 23.579,29 | R$ 368,4264 |
| 03/2025 | 128 | R$ 60.736,80 | R$ 474,5063 | R$ 51.916,09 | R$ 405,5945 |

O valor fiscal simples continua sendo calculado por `Vlr.Total / Quantidade`. A nova coluna permite observar uma camada de custo líquido/contábil do item, distinta do preço fiscal bruto.

## 3. Impostos e despesas observados

Nos três registros do produto focal:

- frete: zero;
- seguro: zero;
- despesa: zero;
- ICMS informado: R$ 1.883,16, R$ 1.412,38 e R$ 2.839,20;
- IPI informado: R$ 874,33, R$ 655,75 e R$ 0,00;
- ICMS-ST: zero nos campos observados.

A existência de ICMS e IPI e a presença de `Custo Moeda1` inferior ao valor unitário fiscal são compatíveis com a hipótese de que o custo levado ao estoque não seja simplesmente o preço bruto da entrada. Isso ainda não prova a regra exata da TES.

## 4. Comparação com SB9 já obtida

Usando os valores SB9 da conciliação anterior:

| Mês | Custo Moeda1 médio | SB9 `C Unit 1a M` | Diferença Custo Moeda1 vs. SB9 |
|---|---:|---:|---:|
| 01/2025 | R$ 368,4264 | R$ 383,9860 | -4,05% |
| 03/2025 | R$ 405,5945 | R$ 420,2450 | -3,49% |

A diferença entre o custo fiscal bruto e a SB9 era de aproximadamente 9,47% em janeiro e 12,91% em março. Com a camada `Custo Moeda1`, a distância cai para aproximadamente 4,05% e 3,49%, respectivamente. Isso é evidência material de que o custo da primeira moeda/contábil pode explicar parte relevante da diferença, embora ainda não reproduza exatamente a SB9.

## 5. Limitações que permanecem

1. `TES Selecion` está vazio nos documentos controlados; não foi possível identificar a TES efetivamente utilizada.
2. `ID Hist. SF4` também está vazio nesses registros.
3. A filial `0105` não está incluída no arquivo; será necessário um recorte separado para a Indústria.
4. O código do produto focal aparece como `1E+11` em algumas linhas, exigindo confirmação da preservação do código original no exportador.
5. `Custo Moeda1` deve ser confirmado como equivalente funcional de `D1_CUSTO1` antes de ser usado como regra definitiva.
6. A diferença restante para a SB9 pode envolver saldo anterior, outras movimentações, ordem de processamento ou regras de fechamento do custo médio.

## 6. Conclusão provisória

A SD1 reduzida trouxe uma evidência nova e relevante: o campo `Custo Moeda1` está preenchido e, nos casos controlados, aproxima-se muito mais da SB9 do que o valor fiscal bruto de `Vlr.Total / Quantidade`.

A análise deve prosseguir em duas frentes: confirmar a correspondência `Custo Moeda1` ↔ `D1_CUSTO1` no layout Protheus e obter o recorte da filial `0105` com os documentos da Indústria. A fórmula definitiva ainda não deve ser aprovada sem validação de Fiscal/Controladoria.


## Cálculo detalhado — documento 000007303, item 0002

Para o item focal `TAMBOR DE FREIO 16,5X8 OUTBOARD`, foram utilizados os seguintes dados da SD1:

| Campo | Valor |
|---|---:|
| Filial | `0303` |
| Documento | `000007303` |
| Item | `0002` |
| Produto exportado | `1E+11` |
| Quantidade | 64 |
| Vlr. unitário | R$ 420,35 |
| Vlr. total | R$ 26.902,40 |
| TES (`Tipo Entrada`, primeira ocorrência do cabeçalho) | `101` |
| Vlr. ICMS | R$ 1.883,16 |
| Vlr. IPI | R$ 874,33 |
| Base Imp. 5 / Base Imp. 6 | R$ 25.019,23 |
| Custo Moeda1 | R$ 23.579,29 |

A SF4 local da TES `101`, filial-base `03`, indica crédito de ICMS e crédito de PIS/COFINS, com PIS de `1,65%` e COFINS de `7,60%`. Para este registro, a base efetivamente usada pela composição é a `Base Imp. 5`/`Base Imp. 6`, que coincide, com arredondamento de centavos, com `Vlr.Total - Vlr.ICMS`.

```text
Base de custo = R$ 25.019,23

PIS = R$ 25.019,23 × 1,65% = R$ 412,817295
COFINS = R$ 25.019,23 × 7,60% = R$ 1.901,461480

Custo Moeda1 calculado
= Base de custo - PIS - COFINS + IPI
= 25.019,23 - 412,817295 - 1.901,461480 + 874,33
= R$ 23.579,281225
≈ R$ 23.579,29
```

O valor exportado foi `R$ 23.579,29`, diferença inferior a `R$ 0,01` causada pelo arredondamento intermediário. O custo unitário é:

```text
R$ 23.579,29 / 64 = R$ 368,4264 por unidade
```

A fórmula reproduzida para este documento é, portanto:

```text
Custo Moeda1 = Base Imp. 5 - PIS - COFINS + IPI
```

ou, usando os campos aproximados da SD1:

```text
Custo Moeda1 ≈ (Vlr.Total - Vlr.ICMS) × 0,9075 + Vlr.IPI
```

A fórmula deve ser aplicada por TES e por item. Não se deve usar apenas o CFOP, pois o documento `000072236`, por exemplo, utiliza TES `120`, enquanto os itens analisados dos documentos `000007303` e `000007598` utilizam TES `101`.
