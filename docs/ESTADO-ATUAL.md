# Estado atual — Portal de Operações

**Atualizado em:** 28/12/2026 11:31 (horário de Brasília)
**Branch de trabalho:** `chore/sincronizacao-github`
**Objetivo desta etapa:** preparar a sincronização entre GitHub, sandbox, Oracle e computador, sem alterar bancos, OneDrive, Homologação ou Produção.

## Resumo — 28/12/2026

| Frente | Onde estamos | Próxima ação |
|---|---|---|
| Ingestão SD1/SF1 | Código pronto e testado (12 testes). Reduzidas ainda não gravadas no banco | Carregar SD1-resumida.csv e SF1-resumida.csv em Homologação e conferir a prévia |
| Custo de entrada Autopeças | `calculateAutoPartsEntryCost` e parser fiscal prontos; falta gravar os fatos | Definir o read model de fatos de entrada (PLANO-MESTRE §12, item 6) |
| Base mensal da Indústria | Implementação local de 02/11; instalação na VM não confirmada neste chat | Conferir na VM se a base está publicada |
| Documentação | 32 documentos em `docs/`; diário parado em 07/12 | Este bloco + `README.md` + decisão de 28/12 |

## Repositório oficial escolhido

O repositório oficial indicado pelo usuário é:

`https://github.com/marcoramiro-create/portal-operacoes-code`

O repositório `portal-operacoes` não respondeu como um repositório Git acessível na verificação read-only. O repositório `portal-operacoes-code` possui branch `main`, a mesma aplicação `gestao-suprimentos-logistica` e preserva a sequência de correções de custos iniciada no commit `45c2175`. Após o checkpoint desta etapa, a referência publicada passou a apontar para o checkpoint `ca79fe5`, que contém este documento.

O remote `origin` continua sendo um repositório interno do Manus, mas o remote `github` foi adicionado apontando para `portal-operacoes-code`. O GitHub é a fonte compartilhada; `origin` não deve ser usado para sincronizar Oracle, computador, Maestro ou Claude.

## Diagnóstico da divergência

O GitHub não é apenas uma cópia antiga do sandbox. Ele contém correções de custos mais recentes, entre elas:

- correção para não apagar custo válido quando a SB9 apresenta custo zero;
- correção da regra do custo total de Autopeças conforme a regra informada pelo usuário;
- utilitário `custoPorMes.ts` para validação mensal;
- componentes e rotas de diagnóstico/saúde do pipeline;
- scripts de reconstrução da Indústria e dos read models SB9;
- materialização/resumo de fontes do OneDrive.

O sandbox contém, por outro lado, alterações posteriores relacionadas a:

- separação de Homologação e Produção;
- migrações produtivas e read models adicionais;
- fallbacks para estruturas ausentes na Produção;
- correção para não refazer consultas pesadas ao recuperar foco da tela;
- ajustes recentes de autenticação e preparação de deploy.

Os arquivos `server/routers.ts` e `server/costEvolutionAnalise.ts` divergiam antes da integração. A branch `chore/sincronizacao-github` está agora baseada no histórico do GitHub e recebeu apenas dois ajustes mínimos: remoção de um auxiliar OneDrive incompleto que duplicava implementação existente e correção da chamada de redefinição de senha. A branch `main` local continua preservada separadamente para comparação.

## Estado de ambientes

A separação documentada permanece:

- Homologação: `/home/ubuntu/portal-operacoes-homolog`, porta 3000, banco operacional `portal_operacoes`.
- Produção: `/home/ubuntu/portal-operacoes-production`, porta 3001, bancos `portal_operacoes_prod` e `portal_negocio_prod`.
- Os bancos e cargas não serão copiados pelo Git.
- Migrações não fazem parte de um deploy comum; devem ser aplicadas separadamente, com conferência do banco alvo.
- Produção só pode receber tag ou SHA aprovado após Homologação e autorização explícita.

## Regras de sincronização

1. GitHub privado será a fonte oficial do código, documentação, testes, scripts e migrações.
2. OneDrive continuará sendo fonte dos arquivos Protheus; seus dados não entram no Git.
3. A Oracle executará releases aprovadas, sem usar o diretório compartilhado antigo.
4. O computador do usuário deverá usar clone do GitHub oficial e `git pull --ff-only` antes de trabalhar.
5. Maestro poderá executar diagnósticos e instalações previamente aprovadas na Oracle.
6. Claude poderá fazer revisão mecânica, testes e documentação, mas não decidir fórmulas, joins, CFOPs ou regras de negócio.
7. Nenhum agente deve editar diretamente a Produção ou o `main` sem branch, revisão e registro.

## Próxima sequência segura

1. Preservar este diagnóstico e os dois ajustes em commit na branch de integração.
2. Manter o remote GitHub separado do remote Manus.
3. Comparar os motores de custo, migrações, read models e scripts da `main` local com o histórico GitHub antes de promover qualquer versão.
4. Executar testes e build local; nesta etapa TypeScript, testes e build passaram.
5. Publicar uma branch/PR no GitHub oficial somente após revisar o diff final.
6. Atualizar o computador e a Oracle a partir do SHA aprovado, nunca por cópia manual de pasta.
7. Somente após validação funcional em Homologação criar uma tag para Produção.

## Validação técnica desta etapa

- `pnpm exec tsc --noEmit`: aprovado após os dois ajustes.
- `pnpm test --run`: aprovado.
- `pnpm run build`: aprovado.
- Publicação automática do checkpoint: falhou no health check porque o ambiente do sandbox não tinha `ONEDRIVE_TOKEN_KEY`. Isso não alterou a Oracle nem os bancos, mas confirma que a publicação automática não deve ser usada como deploy do Portal.

## Pendências de dados ainda existentes

A validação read-only das fontes ainda precisa fechar, quando o OneDrive autenticado estiver disponível:

- cabeçalho/amostra da SX5;
- cabeçalho bruto da carga de Compras;
- amostra SB9 da filial 0105, armazéns 01 e 20, especialmente janeiro de 2025.

Estas pendências não impedem a preparação da sincronização, mas impedem iniciar a materialização definitiva dos fatos mensais de custos.

## Proibições desta etapa

- Não fazer deploy automático a partir do sandbox; o checkpoint pode atualizar a referência GitHub, mas isso não substitui revisão, Homologação ou release.
- Não fazer deploy na Oracle.
- Não executar migração remota.
- Não copiar banco ou dados entre ambientes.
- Não substituir a `main` local pela branch GitHub sem preservar o histórico e os scripts de Produção/read models.


## Documento-mestre de requisitos — 23/11/2026

Foi criado `docs/PLANO-MESTRE-ANALISE-EVOLUTIVA.md`, consolidando os requisitos funcionais e técnicos já definidos para a evolução de custos e consumo de Autopeças e Indústria: fontes, filiais, armazéns, CFOPs, ponderação, períodos, ranking de agregados, pneus, auditoria, inflação/dólar e sequência de validação.

A consolidação é somente documental: não alterou código, banco, OneDrive, Homologação ou Produção. O próximo passo seguro é validação read-only de cabeçalhos/chaves e conciliação de um caso pequeno antes de qualquer novo read model, migração ou integração de tela.


## Primeira conciliação read-only — 23/11/2026

Foi concluída localmente a primeira conciliação controlada em `docs/CONCILIACAO-READONLY-0303-301010414-MGT-2025Q1.md`: Autopeças, filial 0303, agregado `301010414-MGT`, produto focal `100000142456`, armazém 01, janeiro a março de 2025. Foram cruzados SB1, SD1 e SF1; a SB9 foi usada somente para comparação.

O produto focal apresentou custo de entrada de R$ 420,35 em janeiro e março. A comparação com a SB9 foi próxima em março (R$ 420,2450) e divergente em janeiro (R$ 383,9860), confirmando que a análise de custo de entrada não deve substituir sua fonte por SB9 automaticamente. Nenhum banco remoto, código funcional, OneDrive, Homologação ou Produção foi alterado.


## Primeira conciliação read-only da Indústria — 23/11/2026

Foi concluída localmente a conciliação de `docs/CONCILIACAO-READONLY-0105-04088-2025Q1.md`: filial 0105, armazém 20, produto/agregado `04088`, janeiro a março de 2025. As entradas SD1/SF1, todas com CFOP 1101, resultaram em custo médio de R$ 6,34. A SB9 do armazém 20 apresentou R$ 5,2101, R$ 5,2298 e R$ 5,2253, diferença consistente de aproximadamente 21%.

A evidência reforça a separação entre custo de entrada e custo mensal da SB9 na Indústria. O armazém 01 apresentou custo zero e não foi usado como base comparável. A regra financeira ainda precisa ser conciliada com RM BIS/planilha antes de qualquer read model definitivo.


## Verificação da hipótese de frete — 23/11/2026

Foi verificado `Vlr. Frete`, `Vlr. Seguro` e `Vlr. Despesa` na SD1 e `Vlr.Frete`, `Vlr.Seguro` e `Vlr.Despesas` na SF1 para os dois casos controlados. Todos estavam zerados. A divergência entre custo de entrada e SB9 não é explicada por frete, seguro ou despesa explicitamente apropriáveis nesses registros. A análise foi registrada em `docs/VERIFICACAO-FRETE-CONCILIACOES-2025Q1.md`.


## Hipóteses após a verificação de frete — 23/11/2026

A análise local adicional verificou composição fiscal e saldo inicial. Na Indústria, as notas do produto 04088 têm IPI de 5% e ICMS informado, mas os percentuais observados não explicam exatamente a diferença da SB9. A SB9 também possui saldo inicial relevante no armazém 20, tornando plausível que `C Unit 1a M` seja custo de abertura/médio contábil, e não preço de entrada do mês. Essa hipótese permanece pendente de confirmação operacional da SB9; nenhuma fórmula foi alterada.


## Tabela para Fiscal/Controladoria — 23/11/2026

Foi criada `docs/TABELA-VALIDACAO-FISCAL-CONTROLADORIA-2025Q1.md`, com resumo comparativo, detalhamento das notas de Autopeças e Indústria, campos SF1, custos de entrada, SB9, saldos iniciais e perguntas objetivas para validação. O documento deixa explícito que valores `Vlr.Mercad`/`Vlr.Bruto` da SF1 são da nota inteira e não devem ser atribuídos ao produto sem rateio aprovado.


## Correção da conciliação de Autopeças — 23/11/2026

Na preparação da tabela para Fiscal/Controladoria, foi identificada e corrigida uma omissão: o produto `100000142456` possui duas entradas em março de 2025, não apenas uma. São 48 unidades a R$ 420,35 e 80 unidades a R$ 507,00, totalizando 128 unidades, R$ 60.736,80 e custo médio ponderado de R$ 474,5063. A comparação correta com a SB9 de R$ 420,2450 resulta em diferença de 12,91% em março. Os relatórios e a tabela foram corrigidos antes da entrega.

## Validação read-only da SF4/TES — 23/11/2026

Foi analisado localmente o anexo `SF4-202610141550.csv` e registrada a conclusão em `docs/VALIDACAO-READONLY-SF4-TES-CASOS-2025Q1.md`. O arquivo possui 1.143 linhas válidas, 342 colunas e usa filiais-base de dois dígitos (`01`, `03`, etc.), enquanto os casos SD1 usam `0105` e `0303`.

O CFOP `2102` do caso Autopeças não existe no cadastro SF4 anexado; portanto não foi possível localizar a TES correspondente. O CFOP `1101` do caso Indústria possui múltiplas TES candidatas (15 na filial-base `01` e 12 na `03`), incluindo regras diferentes para IPI, ICMS, atualização de estoque e custo de entrada. O CFOP, isoladamente, não identifica a TES efetivamente usada.

A conclusão read-only é que a simulação TES não pode ser apresentada como reprodução do Protheus. A camada 1 continua sendo custo fiscal simples SD1/SF1; a camada 2 é apenas hipotética; e a SB9 permanece camada separada de custo médio/contábil registrado. Nenhum código funcional, banco, OneDrive, Homologação ou Produção foi alterado.

## Validação da SD1 reduzida — 23/11/2026

Foi analisado o arquivo local `SD1-0101e0303.txt`, com 123.273 linhas, 359 colunas e filiais `0101` e `0303`; a filial `0105` não está presente. O cabeçalho possui `TES Selecion`, mas o campo está vazio nos documentos controlados da Autopeças. O campo `Custo Moeda1` está preenchido e é candidato a representar funcionalmente o custo da primeira moeda/D1_CUSTO1, sujeito a confirmação do layout Protheus.

Nos documentos do produto focal da Autopeças 0303, o custo médio fiscal bruto foi R$ 420,3500 em janeiro e R$ 474,5063 em março. O custo médio derivado de `Custo Moeda1` foi R$ 368,4264 em janeiro e R$ 405,5945 em março, aproximando-se mais da SB9 (diferenças aproximadas de -4,05% e -3,49%). Essa evidência é material, mas não autoriza ainda a fórmula definitiva. Falta o recorte da filial 0105 e a confirmação formal da correspondência `Custo Moeda1`/`D1_CUSTO1`.

## Validação da SD1 da Indústria — 24/11/2026
Foi analisada a versão atualizada de `/home/ubuntu/upload/SD1-0105.txt`, SHA-256 `6bc55b3630312fd0ccf70da279697e6e01d8a5315b11a849af58e34624b79a46`, com 42.699.244 bytes e 359 colunas. O cabeçalho textual está presente na terceira linha e a conciliação foi refeita diretamente pelos nomes das colunas.

Para filial `0105`, produto `04088`, armazém `20`, CFOP `1101` e 2025Q1, o custo fiscal foi R$ 6,34 por unidade. O `Custo Moeda1` foi aproximadamente R$ 5,2100 por unidade, enquanto a SB9 apresentou R$ 5,2101 em janeiro, R$ 5,2298 em fevereiro e R$ 5,2253 em março. As diferenças entre `Custo Moeda1` e SB9 foram de -0,0010%, -0,3777% e -0,2919%.

Nos cinco documentos controlados, `TES Selecion` e `ID Hist. SF4` permaneceram vazios na exportação reduzida, mas a consulta de documentos confirmou `D1_TES = 265` em todos. A SF4 local da TES 265 indica crédito de ICMS, crédito de IPI e crédito de PIS/COFINS, com PIS de 1,65% e COFINS de 7,60%. A fórmula `(Vlr.Total - Vlr.ICMS) * 0,9075` reproduziu o `Custo Moeda1` dos cinco documentos com diferença máxima de R$ 0,01, evidenciando a regra de composição do custo para este caso. A identidade formal entre o rótulo exportado e o campo físico `D1_CUSTO1` ainda depende do dicionário técnico.


## Auditoria local do redutor SB9 — 02/12/2026

A nova exportação corporativa foi confirmada em `SB9 - 202612021451.csv` (283 MB), junto com SB1, SBZ, SD1, SD2 e SF1 pós-fechamento. Os serviços `sb9-processor` e `sb9-vigia` permanecem pausados na VM.

Foi criado o módulo isolado `scripts/sb9AuditReducer.ts`, que não acessa OneDrive, banco ou VM. Ele remove BOM somente da identificação do arquivo, lê UTF-8, preserva todas as colunas, mantém códigos como texto, processa a última linha, valida largura das linhas e gera SHA-256, contagens e ocorrências de notação científica sem inventar conversões. O teste `server/sb9AuditReducer.test.ts` cobre BOM/UTF-8, zeros e sufixos, notação científica, linhas inválidas e arquivo sem quebra final.

Validação local: 4 testes do redutor passaram e `pnpm exec tsc --noEmit --pretty false` passou. A execução remota ainda não foi feita; falta comparar o relatório com a nova SB9 real e revisar a integração do vigia antes de qualquer instalação ou reativação.

## Novo redutor em lote — 03/12/2026

Foi criado o `scripts/protheusBatchReducer.ts`, redutor local em streaming para `SB1`, `SBZ`, `SB9`, `SF1`, `SD1`, `SD2` e `SF2`. A seleção usa os schemas já registrados em `server/onedriveSummarySchemas.ts`; colunas fora do schema são descartadas somente na saída reduzida e ficam registradas no relatório. Códigos permanecem textuais, linhas com largura inválida são rejeitadas e contabilizadas, e valores recebidos em notação científica são preservados e auditados, sem conversão inventada.

O teste `server/protheusBatchReducer.test.ts` cobre seleção de colunas, BOM, códigos com zeros/sufixos, `E+11` recebido e linha inválida. Os 7 testes focados (novo redutor e auditoria SB9) e o TypeScript passaram. A execução read-only sobre `/home/ubuntu/upload/SB9-resumida.csv` processou 1.556.669 linhas, rejeitou zero, encontrou zero códigos em notação científica e não alterou a origem. A cópia local é de 23/11/2026 e não substitui a exportação corporativa de 02/12.

O redutor ainda não foi instalado na VM, não acessa OneDrive ou banco automaticamente e os serviços remotos continuam pausados.

## Ampliação do schema da SB9 — 03/12/2026

Confirmado que o Portal já possui a operação de redução via `scripts/protheusSummaryUpload.ts`, acionada pela tela de Fontes Protheus e alimentada diretamente pelo OneDrive. A SB9 não precisa ser baixada manualmente para ser reduzida.

O schema compartilhado da SB9 foi ampliado, preservando as colunas já utilizadas e acrescentando os campos confirmados no dicionário e necessários para a reprodução/auditoria do custo: `C Unit 2a M`, `C Unit 3a M`, `C Unit 4a M`, `C Unit 5a M` e `R Unitario`. Esses campos passaram a ser obrigatórios para impedir uma redução silenciosa com leiaute incompleto. A alteração serve tanto ao botão operacional do Portal quanto ao redutor local em streaming, pois ambos consultam `server/onedriveSummarySchemas.ts`.

Foram atualizados os fixtures dos testes do escritor e do redutor. Os testes focados (`onedriveSummaryWriter`, `protheusBatchReducer` e `sb9AuditReducer`) passaram: 24 testes; `pnpm exec tsc --noEmit --pretty false` e `git diff --check` também passaram. Nenhuma redução foi acionada, nenhum arquivo do OneDrive foi substituído e nenhum ambiente remoto foi alterado.

## Revisão da seleção de colunas — 04/12/2026

Foi decidido que a SB9 não deve carregar as colunas `C Unit 2a M`, `C Unit 3a M`, `C Unit 4a M` e `C Unit 5a M`, pois o projeto utilizará somente `C Unit 1a M` como custo mensal da SB9. `R Unitario` foi mantido por enquanto para auditoria e comparação, junto com filial, produto, armazém, data, quantidades, grupo, código do produto e custo standard.

O schema central e os testes foram ajustados localmente. A nova seleção ainda não foi publicada no OneDrive nem levada à Homologação. As demais tabelas continuam com a seleção existente até a revisão funcional das colunas de entradas, saídas, cadastros, TES e cruzamentos.

## Segunda depuração funcional dos redutores — 04/12/2026

Foi criada a proposta `docs/PROPOSTA-SELECAO-COLUNAS-REDUTORES.md`, separando as colunas por chave, cálculo, filtro, classificação e auditoria. A proposta preserva campos de TES/CFOP, custo de entrada, quantidade, fornecedor, cliente, filial, armazém e documentos, mas remove campos cadastrais e operacionais sem uso atual.

Nesta etapa a proposta é documental e read-only. Nenhuma tabela adicional foi reduzida e nenhuma fonte original do OneDrive foi alterada. Antes de aplicar a seleção às demais tabelas, devem ser conferidos os cabeçalhos reais pós-fechamento e as chaves SF1–SD1/SF2–SD2.

Foi preparado o utilitário read-only `scripts/validar-cabecalhos-onedrive-20261204-1658.ts`. Ele localiza o arquivo original mais novo de cada tabela configurada, lê somente a faixa inicial por streaming, identifica a linha de cabeçalho e informa colunas ausentes. Não grava no OneDrive, não reduz arquivos e não altera banco.

## Validação dos cabeçalhos reais — 04/12/2026 17:17

O resultado da execução foi registrado em `docs/VALIDACAO-CABECALHOS-ONEDRIVE-20261204-1717.md`. Os arquivos originais foram encontrados na pasta `Cadastros`, com cabeçalho na linha 3. A SD1 confirmou `Custo Moeda1`; `Qtd Entregue` não existe. A SD2 não possui `Vendedor`; a SF2 possui `Filial`; e vários campos propostos de SA1, SA2, SA4, SB1, SB5, SBZ e SF4 não existem no leiaute real.

Os schemas foram ajustados localmente para remover campos ausentes e incluir `Custo Moeda1` na SD1 e `Filial` na SF2. Testes focados, TypeScript e `git diff --check` passaram. Nenhuma nova redução, publicação no OneDrive, migração, alteração de banco ou deploy remoto foi executado.

## Validação read-only das saídas reduzidas — 06/12/2026 16:41

Foi preparado `scripts/validar-reduzidas-onedrive-20261206-1641.ts`. O utilitário localiza os arquivos `*-resumida.csv` nas pastas configuradas, lê os conteúdos por streaming e informa cabeçalho, contagem de registros, largura inválida, células em notação científica, colunas obrigatórias ausentes e colunas inesperadas. Ele não faz upload, exclusão, substituição, migração ou gravação de dados.

A execução precisa ocorrer na VM de Homologação, onde estão a conexão autenticada do OneDrive e o ambiente efetivo do Portal. O script foi preparado localmente para ser levado por branch/pacote e executado como diagnóstico read-only.


## Primeira camada funcional de custo de entrada de Autopeças — 06/12/2026 17:09 (horário de Brasília)

Foi criado o módulo puro `server/autoPartsEntryCost.ts`, sem acesso a banco, OneDrive ou ambientes remotos. Ele formaliza a primeira regra funcional para a filial 0303: aceita somente os CFOPs de entrada aprovados (`1101`, `1102`, `1117`, `1401`, `1403`, `1922`, `2102`, `2403`), usa a data efetiva de entrada já resolvida pelo cruzamento SD1/SF1, preserva códigos como texto e calcula `valor válido das entradas / quantidade válida das entradas` por mês, filial, armazém, agregado e produto.

A camada também registra CFOPs encontrados, linhas rejeitadas, duplicidades documentais e motivos de auditoria. A deduplicação usa filial, documento, série, produto, item e fornecedor; a SB9 não participa do cálculo. O contrato foi desenhado para receber a amarração do agregado proveniente da SB1 e a disponibilidade por filial proveniente da SBZ, sem criar cadastros paralelos.

Foram adicionados quatro testes em `server/autoPartsEntryCost.test.ts`, cobrindo média ponderada, CFOP fora do escopo, preservação textual/deduplicação e filtros de filial/agregado. Resultado local: 4 testes aprovados, `pnpm exec tsc --noEmit` aprovado e `git diff --check` aprovado.

Esta etapa ainda não liga o módulo ao router/tela, não cria migração, não importa as tabelas reduzidas e não altera Homologação, Produção, OneDrive ou banco. O próximo passo seguro é adaptar um leitor read-only dos lotes operacionais SD1/SF1/SB1/SBZ/SF4 para produzir o contrato acima e conciliar novamente o caso já conhecido da filial 0303 antes de expor a consulta na tela.

## Confirmação das fontes atuais e parser fiscal — 07/12/2026 08:56 (horário de Brasília)

O OneDrive autenticado confirmou as versões reduzidas atuais, todas modificadas em 06/12/2026, sem usar as cópias locais antigas de 23/11: `SD1-resumida.csv` (41,8 MB; 16:29:22), `SF1-resumida.csv` (11,6 MB; 16:32:07), `SB1-resumida.csv` (11,4 MB; 16:24:55), `SBZ-resumida.csv` (29,6 MB; 16:38:04) e `SF4-resumida.csv` (173 KB; 16:38:22). Os arquivos originais do OneDrive não foram alterados e os dados ainda não foram gravados no banco.

Foi criado `server/autoPartsEntrySourceParsers.ts`, parser específico das reduzidas SD1/SF1/SF4. Ele preserva códigos como texto, registra linhas rejeitadas e duplicidades, resolve a data efetiva priorizando `SF1.Dt. Receb.`, cruza TES/CFOP com SF4 e registra explicitamente `SD1_SEM_SF1`, `SD1_SEM_TES`, `SD1_SEM_CFOP` e `TES_SEM_SF4`, sem substituir silenciosamente a fonte fiscal por SB9. Foram adicionados três testes em `server/autoPartsEntrySourceParsers.test.ts` para cabeçalho real, data efetiva e auditoria de correspondências.

Validação local desta etapa: 7 testes focados aprovados (`autoPartsEntryCost` e parser fiscal), `pnpm exec tsc --noEmit --pretty false` aprovado e `git diff --check` aprovado. O parser ainda não foi ligado ao router/tela nem executado em Homologação; a próxima ação controlada é executar a prévia no ambiente de Homologação sobre essas cinco versões, antes de qualquer materialização.

## Ingestão das reduzidas SD1/SF1 — 10/12 a 28/12/2026
**Objetivo:** permitir que as reduzidas fiscais SD1/SF1 entrem no banco como lote operacional.
**Fonte de referência:** SD1-resumida.csv e SF1-resumida.csv no OneDrive (06/12/2026, 16:29 e 16:32).

- 10/12 — `server/operationalImportRouter.ts` recebeu `previewSd1`, `previewSf1`, `importSd1`, `importSf1`.
  Cada reduzida grava seu próprio lote com `source_kind` próprio ("SD1"/"SF1"); o vínculo SD1×SF1 é
  resolvido na leitura (`resolveFiscalEntries`), não na escrita.
- 14/12 — Migration do CHECK de `source_kind` aplicada em Homologação. SD1/SF1 incluídas em
  `OPERATIONAL_SOURCE_KINDS`. `requiredColumns` da SD1 passou a exigir `Cod. Fiscal` e `Tipo Entrada`.
- 16/12 — Teste de agrupamento por item (`autoPartsEntryCost.grouping.test.ts`, 4 casos):
  mesmo produto, dois itens na mesma nota → agrupar e somar; `itemNumber` igual → DUPLICIDADE.
- 28/12 — Teste do reader atualizado (compara com `OPERATIONAL_SOURCE_KINDS`, 2 casos).
  Commits `d65aa73` e `1fe7220` na `main`, aplicados na VM por fast-forward.
  Tentativa de criar dois itens de menu para SD1/SF1 foi revertida: as reduzidas já são reconhecidas
  pelo OneDrive e não devem ter tela própria; a via de entrada futura é a ingestão automática.

**Situação em 28/12/2026:** o caminho de ingestão está pronto e testado; as reduzidas SD1/SF1
ainda NÃO foram gravadas no banco.