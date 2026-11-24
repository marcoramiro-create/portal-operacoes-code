# Validação read-only da SF4/TES — casos controlados 2025Q1

**Data:** 23/11/2026
**Status:** análise local concluída; nenhuma alteração em código funcional, banco, Oracle, Homologação, Produção ou OneDrive.

## 1. Arquivo analisado

- Arquivo: `SF4-202610141550.csv`
- Caminho local: `/home/ubuntu/upload/SF4-202610141550.csv`
- Tamanho: 1.368.396 bytes
- Codificação: UTF-8 com BOM
- Duas linhas iniciais de metadados; cabeçalho efetivo na terceira linha
- Colunas: 342
- Linhas válidas lidas: 1.143

A leitura ignorou as duas primeiras linhas e removeu o BOM do cabeçalho.

## 2. Correspondência de filial

A SF4 não usa a mesma representação de filial dos arquivos SD1/SF1 dos casos. Os casos operacionais usam `0105` e `0303`; a SF4 analisada possui filiais-base de dois dígitos, entre elas `01` e `03`.

Assim, a hipótese de trabalho para seleção de candidatos é:

| Caso operacional | Filial-base encontrada na SF4 | Situação |
|---|---:|---|
| Indústria `0105` | `01` | compatível apenas por prefixo/base; precisa confirmação do layout Protheus |
| Autopeças `0303` | `03` | compatível apenas por prefixo/base; precisa confirmação do layout Protheus |

Isso não prova que todas as filiais `0101`–`0108` ou `0301`–`0307` usam exatamente a mesma TES. Apenas permite localizar candidatos no cadastro fornecido.

## 3. Caso Autopeças — filial 0303, produto 100000142456, CFOP 2102

O SD1 do caso focal possui CFOP `2102`. A busca na SF4 por `Cod. Fiscal = 2102` não encontrou nenhum registro, em nenhuma filial. Também não houve ocorrência de `2102` em qualquer outro campo pesquisado do cadastro, incluindo `CFOP Estend`.

**Conclusão:** não é possível associar o documento focal a uma TES da SF4 por CFOP. Não há base para afirmar qual TES foi usada nem para aplicar sua regra de custo.

A ausência pode decorrer de uma destas situações, que não podem ser distinguidas com os arquivos atuais:

1. o cadastro SF4 anexado não contém a TES histórica usada em 2025;
2. `2102` veio de um campo fiscal de SD1 e a TES cadastrada possui outro código fiscal;
3. a filial-base/filial efetiva tem uma regra não representada no recorte;
4. houve mudança do cadastro de TES após o período dos documentos;
5. o vínculo correto depende de `D1_TES`, ausente ou vazio na SD1 resumida.

Portanto, para Autopeças, a TES não pode ser usada nem mesmo como simulação específica do caso sem obter `D1_TES` ou uma extração histórica da SF4 correspondente à época.

## 4. Caso Indústria — filial 0105, produto 04088, CFOP 1101

A busca por filial-base `01` e `Cod. Fiscal = 1101` encontrou **15 TES candidatas**, não uma TES única:

| TES | Contábil | Texto resumido | IPI calcula | ICMS credita | IPI credita | Estoque | ICMS calcula | Agrega valor | Custo Entr? |
|---:|---|---|---|---|---|---|---|---|---|
| 201 | Compra | Compra para industrialização | Sim | Sim | Sim | Sim | Sim | Sim | vazio |
| 202 | vazio | Compra p/ industrialização | Não | Sim | Não | Sim | Sim | Sim | Não |
| 204 | Compra | Compra para industrialização | Não | Não | Não | Sim | Não | Sim | vazio |
| 211 | Compra | Compra industrialização BR | Sim | Sim | Sim | Sim | Sim | Sim | vazio |
| 212 | Compra | Compra industrialização | Não | Sim | Não | Sim | Sim | Sim | vazio |
| 216 | vazio | Complemento de ICMS | Não | Sim | Não | Sim | Sim | Sim | Não |
| 217 | vazio | Complemento de IPI | Sim | Não | Sim | Sim | Não | Sim | vazio |
| 239 | vazio | Complemento de ICMS | Não | Sim | Não | Sim | Sim | Sim | vazio |
| 264 | Compra | Compra regime especial s/IPI | Não | Sim | Não | Sim | Sim | Sim | vazio |
| 265 | Compra | Compra regime especial c/IPI | Sim | Sim | Sim | Sim | Sim | Sim | vazio |
| 330 | Compra | Compra regime especial c/IPI | Sim | Sim | Sim | Sim | Sim | Sim | vazio |
| 344 | vazio | Compra p/ comercialização diferido s/IPI | Não | Não | Não | Sim | Não | Sim | vazio |
| 345 | vazio | Compra p/ industrial s/ mov. | Não | Sim | Não | Não | Sim | Sim | Não |
| 354 | vazio | Complemento de ICMS BR | Não | Sim | Não | Sim | Sim | Sim | vazio |
| 356 | vazio | Compra p/ comercialização diferido c/IPI | Sim | Não | Sim | Sim | Não | Sim | vazio |

As 15 linhas incluem compras efetivas, complementos e uma TES sem movimentação de estoque. O simples CFOP `1101` não identifica a TES do documento.

Há ainda 12 candidatos para filial-base `03` e CFOP `1101`, reforçando que o cadastro é múltiplo e que o caso `0105` não pode ser resolvido apenas por CFOP.

## 5. Consequência para a simulação

Com os arquivos disponíveis, podem ser mantidas três camadas distintas:

1. **Custo fiscal simples observado:** `soma(SD1.Vlr.Total) / soma(SD1.Quantidade)`.
2. **Custo ajustado por TES:** somente simulação teórica, se forem escolhidas regras de uma TES candidata e estiverem disponíveis os valores de ICMS/IPI/ST/frete/despesas por item.
3. **Custo médio da SB9:** valor efetivamente registrado em `C Unit 1a M`, usado como comparação histórica/contábil.

Não é válido apresentar a camada 2 como reprodução do Protheus, porque:

- Autopeças não possui TES encontrada para CFOP 2102;
- Indústria possui várias TES para CFOP 1101;
- SD1 resumida não fornece `D1_TES` preenchido;
- não há `D1_CUSTO1` nem todos os componentes necessários para reconstituir o custo efetivo por item;
- o custo da SB9 também pode incorporar saldo inicial, movimentos anteriores, saídas e processamento mensal/diário/sequencial.

## 6. Resultado atual para Fiscal/Controladoria

A hipótese de que o custo da SB9 possa divergir do preço unitário fiscal continua sustentada. A SF4 confirma que o mesmo CFOP pode ter tratamentos fiscais e contábeis diferentes, inclusive com inclusão/exclusão de IPI e ICMS e regras distintas de atualização de estoque/custo. Porém, o arquivo fornecido não permite selecionar a TES efetivamente usada nos documentos controlados.

A evidência mais forte para a próxima solicitação de dados é objetiva: obter uma extração de SD1 contendo, para cada item, pelo menos `D1_TES`, `D1_CUSTO1`, `D1_VALICM`, `D1_VALIPI`, `D1_VALSOL`/ICMS-ST, `D1_FRETE`, `D1_DESPESA`, filial, documento, série e data de entrada; ou obter a tabela histórica SF4 vigente na data das notas com a chave usada pelo Protheus.

Até isso ocorrer, a recomendação é não alterar a fórmula financeira e não substituir o custo fiscal por SB9. A apresentação deve rotular explicitamente a camada calculada como “custo fiscal simples de entrada” e a SB9 como “custo médio/contábil registrado no Protheus — comparação”.
