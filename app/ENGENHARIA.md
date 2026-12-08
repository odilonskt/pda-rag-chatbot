# Revisão de engenharia do app e do proxy

Este documento revisa o código do chatbot RAG (`app/`) e do proxy da turma (`proxy/`) com as lentes clássicas de boas práticas: SOLID, coesão, acoplamento, tratamento de erro, testabilidade, segurança, nomes e duplicação. O objetivo é didático. O código é pequeno de propósito, e várias "violações" são escolhas conscientes para que ele caiba numa aula. Onde isso acontece, o texto explica o motivo.

## Avaliação por princípio SOLID

### S: responsabilidade única

**O que está bom.** Cada arquivo de `src/lib/rag/` cuida de uma etapa do pipeline: `extract.ts` transforma arquivo ou URL em texto, `chunking.ts` corta, `contextual.ts` gera contexto, `embeddings.ts` vira vetor, `bm25.ts` cuida do índice lexical, `search.ts` busca e funde, `prompt.ts` monta o prompt e `pipeline.ts` decide o que entra nele. No proxy, `lib.js` guarda só funções puras (validação, custo, parsing de SSE) e `index.js` faz a orquestração. Essa divisão é o melhor argumento a favor do SRP no repositório: dá para explicar uma etapa sem abrir as outras.

**O que viola.** `store.ts` acumula esquema do banco, CRUD de bots, docs e chunks, e operações de vetor. Para um app deste tamanho isso é aceitável, porque é "tudo que fala com o SQLite". A função `ingerir` (`ingest.ts:30`) mistura orquestração com formatação das mensagens de progresso para a tela. Como a tela mostra exatamente essas etapas, separar só aumentaria o número de arquivos. A rota `api/chat/route.ts` valida entrada, recupera trechos e faz streaming; isso é o papel normal de um handler.

### O: aberto para extensão, fechado para modificação

**O que está bom.** Os provedores de embedding seguem a interface `Embedder` (`embeddings.ts:11`). Adicionar um provedor novo é escrever uma função que devolve um `Embedder` e acrescentar um `case` em `getEmbedder`. O gancho `registrarGanchoApagar` (`store.ts:131`) deixa o BM25 se plugar na exclusão sem que `store.ts` conheça o BM25.

**O que viola.** `provider.ts` usa `switch` em `credencialOk` e `buildModel`, então um provedor novo exige mexer em dois lugares. Um mapa de "fábricas" resolveria, mas o `switch` é mais fácil de ler na aula e o TypeScript avisa se faltar um caso. Ficou como está.

### L: substituição de Liskov

**O que está bom.** Qualquer `Embedder` (mock, Workers AI, Voyage, local) pode substituir outro sem quebrar quem chama, e os testes usam o `mockEmbedder` exatamente assim. O `MockLanguageModel` cumpre o contrato do AI SDK e entra no lugar de um modelo real.

**Ressalva.** A troca é segura no código, mas não nos dados: vetores de provedores diferentes não se comparam. O app trata isso de forma explícita em `travarEmbedder` (`store.ts:138`), que recusa misturar provedores no mesmo bot. É um bom exemplo de que um contrato também tem regras que o tipo não expressa.

### I: segregação de interfaces

**O que está bom.** `Embedder` tem três membros (`id`, `dims`, `embed`) e nada mais. `OpcoesIngestao` e `OpcoesBusca` são objetos de opções pequenos, com tudo opcional. Não há interface "gorda" no projeto.

### D: inversão de dependência

**O que está bom.** `ingerir`, `buscarCandidatos` e `prepararPrompt` recebem `embedder` e `modeloContexto` como opção e só caem no padrão (`getEmbedder()`, `getModelConfig()`) quando nada foi passado. É injeção de dependência sem framework, e é isso que permite testar o pipeline sem rede. `resolveProvider`, `getModelConfig` e `getEmbedder` recebem `env` como parâmetro com `process.env` de padrão, o que também facilita o teste.

**O que viola.** O banco é um singleton de módulo (`store.ts:33`), e as funções de busca chamam `abrirBanco()` direto. Para testes isso funciona porque `RAG_DB=:memory:` e `fecharBanco()` dão um banco limpo por caso. Passar o banco como parâmetro em todo lugar deixaria o código mais "puro" e bem menos legível para a turma.

## Outros critérios

**Coesão e acoplamento.** A dependência entre módulos é em uma direção: rotas dependem de `lib/rag`, que depende de `store`. A exceção é o gancho do BM25, descrito abaixo, que tinha um acoplamento escondido com a ordem de carregamento.

**Tratamento de erro.** `ai-errors.ts` traduz erros do provedor em mensagens úteis para o aluno, e o proxy separa o que o aluno vê (mensagem curta) do que vai para o log (erro completo). Os `catch {}` vazios em `lib.js` são intencionais: uma linha SSE malformada não pode derrubar o stream.

**Testabilidade.** Há testes para chunking, contexto, busca híbrida, injeção, rotas, provedores e o proxy. O desenho com `env` e `embedder` injetáveis é o que torna isso barato.

**Segurança.** O proxy guarda só o hash do token, valida tamanho antes de fazer parse, aplica rate limit e teto diário antes de chamar o modelo e bloqueia ferramentas de servidor. O app tem proteção contra SSRF em `validarUrl` e uma mitigação de prompt injection em `pipeline.ts` e `prompt.ts`.

**Nomes.** O código mistura português (domínio: `ingerir`, `buscarCandidatos`) com inglês (nomes herdados do AI SDK: `getModelConfig`, `buildModel`). A mistura é consistente o bastante e esses nomes aparecem nos slides, então não foram trocados.

**Duplicação.** Havia três duplicações pequenas, corrigidas abaixo.

## O que foi corrigido

1. **Gancho do BM25 dependia da ordem de uso** (`src/lib/rag/bm25.ts`, `src/app/api/bots/[id]/docs/[docId]/route.ts`). O gancho que apaga linhas do `chunks_fts` só era registrado na primeira busca ou ingestão. Depois de reiniciar o servidor, apagar um documento antes de qualquer busca deixava linhas órfãs no índice BM25, e um chunk novo com o mesmo `rowid` podia falhar ao indexar. Agora o gancho é registrado quando o módulo carrega, e a rota de exclusão importa o módulo.
2. **Rota de exclusão sem validação** (`docs/[docId]/route.ts`). Um `docId` não numérico virava `NaN` e a rota respondia `ok: true` sem apagar nada. Agora responde 400 para `docId` inválido e 404 para bot inexistente.
3. **PATCH do bot aceitava nome vazio** (`src/app/api/bots/[id]/route.ts`). A criação exigia nome de 1 a 60 caracteres, mas a edição aceitava string vazia. Agora as duas regras são iguais.
4. **SSRF incompleto** (`src/lib/rag/extract.ts`). A lista de endereços internos não incluía a faixa privada `172.16.0.0/12` nem endereços IPv6 locais (`fc00::/7`, `fe80::`). Foram adicionados.
5. **Erro do provedor de embedding escondido** (`src/lib/rag/embeddings.ts`). As chamadas faziam `r.json()` antes de olhar o status. Quando o servidor devolvia HTML (por exemplo um 502), o erro que aparecia era de JSON inválido, sem o status real. A nova função `lerJson` preserva o status e um trecho da resposta.
6. **Regra de credencial repetida** (`embeddings.ts`). "Tem proxy" e "tem conta Cloudflare" estavam escritos três vezes. Viraram `temProxy` e `temCloudflare`.
7. **Texto indexado montado duas vezes** (`src/lib/rag/ingest.ts`). O texto "contexto + chunk" era construído para o embedding e de novo para o BM25. Agora é calculado uma vez em `paraIndexar`, o que também deixa explícito que vetor e BM25 indexam o mesmo texto.
8. **Escolha do modelo repetida** (`src/lib/provider.ts`). `getModelConfig` e `getActiveModelInfo` repetiam `AI_MODEL || DEFAULT_MODELS[provider]`. Viraram a função `modeloEscolhido`.
9. **Promise sem tratamento no proxy** (`proxy/src/index.js`). O `pipeTo` do stream da Anthropic não tinha `catch`. Se o cliente desconectasse no meio, a rejeição ficava sem tratamento. Agora ela vai para o log como `stream_interrompido`.

Nenhuma API pública mudou de nome, e nenhum trecho citado nos slides (`fundirRRF` em `search.ts`, `promptChunk` em `contextual.ts`, o bloco de segurança em `prompt.ts`) foi alterado.

## O que ficou de fora e por quê

- **Validação de SSRF por DNS e redirecionamento.** `validarUrl` olha só o hostname digitado. Um domínio que resolve para IP interno, ou um redirect para `localhost`, ainda passa. A correção completa exige resolver DNS e seguir redirects manualmente, o que dobra o tamanho da função. Para um app local de aula o risco é baixo, e vale como exercício: "como você fecharia esse buraco?".
- **Formato de erro inconsistente.** A rota de chat responde `{ error }` e as rotas de bots respondem `{ erro }`. A interface já lê cada uma no formato certo; unificar exigiria mexer no front e nos testes sem ganho para o aluno.
- **`switch` de provedores em `provider.ts`.** Ver a seção do princípio O.
- **Banco como singleton.** Ver a seção do princípio D.
- **`apagarDoc` sem transação.** As exclusões de vetor, BM25 e documento não estão numa transação. Uma falha no meio é improvável num SQLite local, e a transação esconderia o fluxo que a aula quer mostrar.
- **Constantes repetidas** (`k = 5` em `buscar` e `K_PROMPT` em `pipeline.ts`, limites 60 e 4000 nas rotas). São poucos números, próximos de onde são usados; centralizar tudo num arquivo de configuração seria arquitetura demais para o tamanho do projeto.

## Resultado dos testes

Depois das correções, `npx tsc --noEmit` não aponta erros, `npx vitest run` passa 45 de 45 testes em 9 arquivos e `npm test` no proxy passa 8 de 8.
