# proxy da turma (Cloudflare Worker)

A chave da Anthropic fica só aqui, como secret. Cada aluno recebe um token `pda_...`; o proxy guarda só o hash SHA-256 (KV).

Rotas (token em `x-api-key` ou `Authorization: Bearer`):

- `POST /v1/messages`: Anthropic Messages API (o `@ai-sdk/anthropic` usa com `baseURL = PDA_PROXY_URL/v1`)
- `POST /v1/embed` `{"textos": [...]}`: Workers AI `@cf/baai/bge-m3`
- `POST /v1/chat/completions`: Workers AI Gemma 4, formato OpenAI (grátis)
- `GET /v1/uso`: quanto você já gastou hoje; `GET /saude`: público

Cinco camadas: acesso (token), entrada (200 KB, modelo na allowlist, `max_tokens` ≤ 1024, sem tools de servidor), custo (60 req/min e 200 mil tokens/dia por aluno, em Durable Object), falha (503 curto, erro no log), rastro (log JSON com `reqId` e `aluno-NN`).

```bash
npm install && npm test
npx wrangler kv namespace create pda-rag-tokens   # cole o id no wrangler.jsonc
npm run tokens -- 40                              # tokens-alunos.csv (fora do git) + kv-hashes.json
npx wrangler kv bulk put kv-hashes.json --binding TOKENS --remote
npx wrangler deploy
npx wrangler secret put ANTHROPIC_API_KEY         # interativo
npx wrangler tail                                 # logs ao vivo
```
