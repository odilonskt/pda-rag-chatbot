# pda-rag-chatbot

Chatbots estilo ManyChat com base de conhecimento (RAG). Material da semana 14 da Especialização em IA da PDA.

- `app/` (esta pasta): Next 16 + AI SDK 7. Vários bots (nome, instruções, base própria), upload de PDF/MD/TXT/URL com a ingestão etapa por etapa, chat com streaming, citações clicáveis e painel de depuração.
- `proxy/`: Cloudflare Worker da turma. Guarda a chave da Anthropic e dá a cada aluno um token pessoal com teto de uso.

## Degraus (tags)

| tag | o que acrescenta |
|---|---|
| `degrau-1-rag-ingenuo` | extrair → chunks → embedar → indexar (SQLite + sqlite-vec), busca só vetorial, chat com streaming, vários bots |
| `degrau-2-hibrido` | BM25 (FTS5 do SQLite) + vetor com fusão RRF; exemplos com preços, códigos e nomes que o vetor erra; `scripts/comparar.mts` |
| `degrau-3-contextual` | contextual retrieval (prompt do artigo da Anthropic) com prompt caching; etapa "contextualizar" visível na ingestão |
| `degrau-4-citacoes-e-debug` | citações [n] clicáveis, painel com score BM25/vetor/fusão e o que entrou no prompt, demo de injeção indireta + mitigação |
| `degrau-5-evals` | `npm run evals`: placar de recuperação (hit@1, hit@5, MRR por modo) separado do placar de fidelidade |

`git checkout degrau-2-hibrido` mostra o código naquele ponto.

## Rodar do zero (aluno)

Precisa de Node 22.5+ (usa o `node:sqlite` nativo).

```bash
git clone <url-do-repo> && cd pda-rag-chatbot/app
cp .env.example .env.local      # cole PDA_PROXY_URL e o seu PDA_TOKEN
npm install
npm test                        # 45 testes, com mock, sem chave
npm run seed                    # cria o bot "Atendente NuvemFibra" com os exemplos/
npm run dev                     # http://localhost:3100
npm run evals                   # placar de recuperação + fidelidade
```

Sem token? Use `AI_PROVIDER=mock` e `EMBED_PROVIDER=mock`: tudo roda sem chave (as respostas do mock só repetem o 1º trecho).

## Provedores (trocáveis no .env)

| | padrão | alternativas |
|---|---|---|
| chat | `anthropic` pelo proxy (`claude-haiku-5-5`) | `workers-ai` (Gemma 4, grátis, pelo mesmo proxy), `google` (AI Studio), `groq`, `mock` |
| embeddings | `workers-ai` `@cf/baai/bge-m3` (1024 dims) pelo proxy | `voyage` (`voyage-4-lite`), `local` (transformers.js, `npm i @huggingface/transformers`), `mock` |

Trocar o provedor de embeddings muda o espaço vetorial: o app recusa misturar e pede um bot novo.

## Segurança

- `.env*`, `*.db`, `tokens-alunos.csv` e `.dev.vars` ficam fora do git.
- `./checar-segredos.sh` roda antes de cada push (chaves, tokens, e-mail, account id).
- `exemplos/faq-suporte-com-injecao.md` tem uma instrução escondida num comentário HTML. Liga com o degrau 4 da semana 13: lá a injeção vinha do usuário; aqui vem de um documento da base.
