# pda-rag-chatbot

Chatbots estilo ManyChat com base de conhecimento (RAG). Material da semana 14 da Especialização em IA da PDA.

- `app/` (esta pasta): Next 16 + AI SDK. Vários bots, upload de PDF/MD/TXT/URL, chat com streaming.
- `proxy/`: Cloudflare Worker da turma. Guarda a chave da Anthropic e dá a cada aluno um token pessoal com teto de uso.

O repositório sobe em degraus (tags `degrau-1-...` a `degrau-5-...`). `git checkout degrau-2-hibrido` mostra o código naquele ponto.

## Rodar do zero

```bash
cd app
cp .env.example .env.local      # cole PDA_PROXY_URL e o seu PDA_TOKEN
npm install
npm test                        # roda com mock, sem chave
npm run dev                     # http://localhost:3100
```

Sem token? Deixe `AI_PROVIDER=mock` e `EMBED_PROVIDER=mock`: o caminho feliz roda sem nenhuma chave.
