# Decisão — Ingestão das reduzidas SD1/SF1 e protocolo de documentação

**Data:** 28/12/2026
**Escopo:** sessão de trabalho de 10/12 a 28/12/2026
**Status:** código publicado na `main` (commits `d65aa73` e `1fe7220`); dados não gravados ainda

## Decisões

1. **SD1 e SF1 são fontes operacionais próprias.** Cada reduzida grava seu próprio lote em
   `operational_import_batches`, com `source_kind` próprio ("SD1"/"SF1"). O vínculo SD1×SF1 é
   resolvido na leitura (`resolveFiscalEntries`), não na escrita — subir só a SD1 não exige a SF1.
2. **SD1 exige `Cod. Fiscal` e `Tipo Entrada` na redução.** A redução falha alto em vez de gerar
   reduzida com CFOP vazio. O `Custo Moeda1` foi confirmado no cabeçalho real da SD1 (04/12).
3. **Agrupar por item na mesma nota.** Mesmo produto, dois itens na mesma nota e no mesmo mês:
   agrupar e somar; a chave de duplicidade inclui `itemNumber` (teste de 4 casos).
4. **Sem tela nem item de menu para SD1/SF1.** As reduzidas já são reconhecidas pelo OneDrive;
   a entrada futura é a ingestão automática. Dois itens de menu e permissões criados em 28/12
   foram removidos no mesmo dia.
5. **Protocolo de documentação.** Toda interação começa pelo estado (frente, etapa, ponto) e
   termina com `ESTADO-ATUAL.md` atualizado no mesmo commit do código. Decisões entram aqui.

## Pendências abertas

- Reduzidas SD1/SF1 não carregadas no banco (homologação).
- Ingestão automática do OneDrive (reconhecer → reduzir → gravar) não existe para nenhuma fonte.
- Read model de fatos de entrada (custo de entrada) a definir — PLANO-MESTRE §12 item 6.
- Migration do CHECK de `source_kind`: aplicada em homologação; versão em `migrations/` não conferida.