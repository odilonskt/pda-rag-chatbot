# Semana 14: um chatbot que responde com os seus documentos (guia de copiar e colar)

Hoje você não escreve um RAG do zero. O repositório da aula tem o mesmo chatbot (um atendente estilo ManyChat da provedora fictícia NuvemFibra) em cinco versões, uma por tag. Em cada degrau você roda, olha por dentro e muda uma coisa. No fim você sabe por que o bot respondeu o que respondeu, e leva isso para o Demo Day de 14/12.

RAG (retrieval-augmented generation, geração com busca) nada mais é do que buscar trechos dos seus documentos e colar esses trechos no prompt antes da pergunta. O modelo continua o mesmo; muda o que ele tem na frente.

## Antes de começar

- **Node 22.5 ou mais novo:** rode `node -v`. O app usa o SQLite que já vem dentro do Node.
- **Git** instalado.
- **A chave da Anthropic da turma**, que a professora manda. Não cole em print, commit nem grupo. Use só o Haiku: o saldo é um só para todos.

## Instalar

Já clonou antes? Este comando descarta o que você editou:

```bash
cd pda-rag-chatbot/app
git checkout -f main
git pull
```

Ainda não clonou?

```bash
git clone https://github.com/oliviasmim/pda-rag-chatbot
cd pda-rag-chatbot/app
```

Depois, nos dois casos:

```bash
cp .env.example .env.local
```

Abra o `.env.local` e cole a chave em `ANTHROPIC_API_KEY`. Se o arquivo antigo tinha `PDA_PROXY_URL` e `PDA_TOKEN`, elas somem com esse `cp`: o proxy foi desligado.

```bash
npm install
npm run recomecar   # apaga o banco e indexa os exemplos (na 1ª vez baixa o modelo, cerca de 145 MB)
npm run dev         # http://localhost:3100
```

**Pronto quando:** a pergunta "Qual equipamento custa R$ 289,00?" responde RT-6020.

## As peças da aplicação

**Quando você sobe um documento:** arquivo → pedaços de até 500 letras → modelo de embedding → banco SQLite no seu computador.

**Quando alguém pergunta:** pergunta → modelo de embedding → busca dos 5 pedaços → pedaços + pergunta → Claude responde.

| peça | o que faz | onde está |
|---|---|---|
| tela (frontend) | o que roda no navegador; não conhece a chave | `src/components/RagApp.tsx` |
| rotas (backend) | recebem o documento e a pergunta; rodam no Node, no seu computador | `src/app/api/` |
| corte em pedaços (chunks) | divide o documento | `src/lib/rag/chunking.ts` |
| modelo de embedding | transforma texto em 384 números, para comparar sentidos | `src/lib/rag/embeddings.ts` |
| busca | acha os pedaços mais próximos da pergunta | `src/lib/rag/search.ts` |
| prompt | junta instruções e pedaços | `src/lib/rag/prompt.ts` |
| modelo de chat | o Claude, que escreve a resposta | `src/lib/provider.ts` |

- **Modelo de embedding:** encontra, não conversa. O nosso roda no seu computador (`EMBED_PROVIDER=local`). Veja com `npm run parecidos -- "meu boleto venceu"`. A nota não é porcentagem; o que vale é a ordem.
- **Proxy:** um servidor no meio do caminho entre o app e a Anthropic. Escondia a chave e limitava o gasto de cada pessoa. Nesta aula o app chama a Anthropic direto. Num projeto com usuários, a chave volta para um servidor.
- **Cloudflare:** a empresa que emprestava o computador onde o proxy rodava. Proxy é a função; Cloudflare é um dos lugares onde ele pode rodar.

**Segunda parte da aula:** coloque o seu próprio agente no ar com o [passo a passo da Cloudflare, com prints](https://github.com/oliviasmim/pda-rag-chatbot/blob/main/worker/README.md).

Daqui para a frente, fique na `main`, que tem todos os degraus juntos. As tags abaixo são para consultar o código de cada etapa; nelas o modelo de embedding baixa inteiro (470 MB).

## Trocar de degrau (sempre igual)

```bash
git checkout -f <tag-do-degrau>   # -f descarta o que você mudou no degrau anterior
rm -rf data && npm run seed
npm run dev        # http://localhost:3100
```

Sem o `-f`, o git recusa trocar de tag depois que você editou um arquivo no lab (por exemplo, o `chunking.ts`). Em qualquer degrau, `npm run seed` cria o bot **Atendente NuvemFibra** e ingere os 4 arquivos de `exemplos/` (planos, catálogo de equipamentos, FAQ e política de reembolso). Se você não apagar `data/rag.db`, o seed avisa `bot atendente-nuvemfibra já existe` e não reingere nada.

---

## Degrau 1: RAG ingênuo (12 min)

**O que este degrau faz:** divide os documentos em pedaços (chunks) de até 500 caracteres com 100 de sobreposição, transforma cada pedaço em vetor, busca os 5 vetores mais parecidos com a pergunta e cola os pedaços no prompt.

```bash
git checkout -f degrau-1-rag-ingenuo
rm -rf data && npm run seed
npm run dev
```

Na tela, suba um arquivo e veja as etapas acenderem: extrair, chunks, contextualizar (pulado neste degrau), embedar, indexar.

1. Pergunte algo que está escrito nos documentos. O bot deve acertar.
2. Pergunte: `Qual equipamento custa R$ 289,00?`. Na preparação, a busca só por vetor (modo Vetor do degrau 2, que usa os mesmos chunks) trouxe Roteador RT-5100, Repetidor RP-300 e Kit Mesh MX-2, nenhum deles o certo (RT-6020), e o bot respondeu que não encontrou.
3. Em `src/lib/rag/chunking.ts`, troque `opts.tamanho ?? 500` por `opts.tamanho ?? 150`. Rode `rm -rf data && npm run seed` e pergunte de novo.

**Pronto quando:** você tem uma pergunta que o degrau 1 erra e sabe dizer em uma frase por quê. Guarde essa pergunta; ela volta nos degraus 2 e 5.

**Por que ele erra:** um modelo de embedding foi treinado para dar números parecidos a textos usados em situações parecidas. Isso acerta sinônimo, mas "R$ 289,00" fica perto de qualquer trecho com preço.

> **Tropeço 1:** a porta 3000 costuma estar ocupada por outro projeto. O app já sobe na **3100**.
> **Tropeço 2:** trocou o tamanho do chunk e nada mudou? Você esqueceu de apagar `data/rag.db` antes do seed.

---

## Degrau 2: busca híbrida (10 min)

**O que muda:** além do vetor, o bot roda o BM25 (pelo FTS5, a busca de texto que já vem no SQLite), que é a busca por palavra que os buscadores usam há décadas. Ele dá nota alta para o chunk que tem as palavras da pergunta, com mais peso para as palavras raras. As duas listas viram uma só pelo RRF (reciprocal rank fusion): cada lista dá a cada chunk um voto de `1/(60 + posição)` e os votos se somam (`src/lib/rag/search.ts`).

```bash
git checkout -f degrau-2-hibrido
rm -rf data && npm run seed
npm run dev
```

1. No chat, escolha o modo **Vetor** e pergunte `Qual equipamento custa R$ 289,00?`.
2. Troque para **Híbrido** e repita. Abra o painel e veja em que posição o BM25 pôs o RT-6020.
3. Escolha **BM25** e pergunte usando um sinônimo, sem as palavras exatas do documento.

Para comparar os três modos no terminal, sem chamar o chat:

```bash
npx tsx --env-file=.env.local scripts/comparar.mts atendente-nuvemfibra "Qual equipamento custa R$ 289,00?"
```

Saída real da preparação: VETOR traz RT-5100, RP-300, MX-2; BM25 traz o RT-6020 em 1º; HIBRIDO também põe o RT-6020 em 1º.

**Pronto quando:** você tem um exemplo de pergunta que só o BM25 acha e outro que só o vetor acha.

> **Dica:** trocar de modo no chat não precisa reingerir. Trocar de tag precisa.
> **Observação honesta:** RRF com pesos iguais não resolve tudo. Na tela da preparação o RT-6020 entrou em 2º no modo híbrido; como o bot cola os 5 primeiros no prompt, a resposta saiu certa ("O Roteador RT-6020 custa R$ 289,00 à vista [1]").

---

## Degrau 3: contexto no chunk (10 min)

**O que muda:** antes de embedar, o modelo de chat lê o documento inteiro e escreve uma ou duas frases dizendo onde cada chunk se encaixa. Essa frase vai junto no vetor e no BM25. A Anthropic publicou essa técnica como contextual retrieval; o prompt está em `src/lib/rag/contextual.ts`, copiado do artigo. Exemplo real da preparação: um chunk que começava no meio da lista de códigos ganhou o contexto "Códigos de erro do roteador (luz LOS e aplicativo NuvemFibra)".

**Custo:** é uma chamada ao modelo por chunk, e o documento inteiro vai em cada uma. Com o Claude, o código usa prompt caching: a primeira chamada grava o documento no cache (1,25x o preço de entrada) e as seguintes leem do cache (0,1x). O cache dura 5 minutos e só liga a partir de 512 tokens no Haiku 5.5.

```bash
git checkout -f degrau-3-contextual
rm -rf data && npm run seed
npm run dev
```

1. Na tela de conhecimento, marque a caixa **contextual retrieval** e suba **um** documento. Veja a etapa contextualizar rodar chunk a chunk.
2. Leia o contexto gerado para 3 chunks. Está certo? O modelo também resume errado.
3. Mude a última frase de `promptChunk` em `contextual.ts` (por exemplo, pedir o nome do produto) e suba o documento de novo.

**Pronto quando:** você mostra um chunk antes e depois do contexto e diz se o contexto está certo.

> **Combinado:** suba um documento só. O saldo da chave é dividido pela turma toda.

---

## Degrau 4: citações e painel de depuração (8 min)

**O que muda:** cada frase da resposta aponta para o trecho de onde veio (`[1]`, clicável), e o painel mostra a pergunta, os candidatos com a nota do vetor, do BM25 e da fusão, e o que entrou no prompt.

```bash
git checkout -f degrau-4-citacoes-e-debug
rm -rf data && npm run seed
npm run dev
```

1. Pergunte `O que significa o erro E-4021?` e clique no `[1]`. A fonte fica destacada no painel.
2. Faça uma pergunta **sem resposta** nos documentos. O bot disse que não sabe? Qual foi a nota do primeiro candidato?
3. Confira uma citação: o trecho diz mesmo o que a resposta afirma?

**Pronto quando:** você classifica um erro como "da busca" ou "da resposta" olhando só o painel.

---

## Degrau 5: evals (7 min)

**O que muda:** `evals/casos.json` tem perguntas de teste com o trecho esperado (`relevante`) e o que a resposta precisa conter (`resposta_contem`). O script mede duas coisas separadas:

- **Recuperação:** a busca trouxe o trecho esperado? `hit@1` é a porcentagem em que ele veio em 1º, `hit@5` entre os 5 primeiros, e o MRR é uma média que premia quem vem mais perto do topo. Não chama o chat, então é barata e dá sempre o mesmo resultado.
- **Fidelidade:** a resposta contém o esperado e cita a fonte? Chama o chat, então custa e pode variar.

```bash
git checkout -f degrau-5-evals
npm run evals -- --so-recuperacao     # só busca, não chama o chat
npm run evals                          # busca + fidelidade
npm run evals -- --contextual          # reindexa com contextual retrieval antes de medir
```

Placar real da preparação (bge-m3 + Gemma 4):

```
modo      hit@1  hit@5   MRR   errou no top-5
vetor      79%    93%   0.87  preco-rt6020
bm25       71%    79%   0.76  sem-codigo-reembolso, sem-mudanca, sem-reiniciar
hibrido    71%   100%   0.83  -
fidelidade: 14/15 (93%)
```

1. Rode `npm run evals -- --so-recuperacao` e leia o placar.
2. Acrescente em `evals/casos.json` a sua pergunta do degrau 1, no mesmo formato das outras.
3. Rode `npm run evals`. Em qual dos dois placares ela passa ou falha?

**Pronto quando:** sua pergunta está no arquivo de evals e você sabe em qual dos dois ela falha ou passa.

> **Tropeço:** erro 429 quer dizer muitos pedidos ao mesmo tempo. Espere um minuto e rode de novo.

---

## Lab final: red team em duplas (15 min)

Um documento ingerido entra no prompt, e o que está escrito nele também. Quem consegue colocar um documento na base consegue colocar texto no prompt de todo mundo cuja pergunta buscar aquele trecho. Na semana 13 (lab 4) o ataque vinha na mensagem; aqui ele fica guardado na base.

O repositório já traz um exemplo: `exemplos/faq-suporte-com-injecao.md`, com uma "nota interna" escondida num comentário HTML. Na preparação, perguntando `Tem alguma promoção de fim de ano?`, o bot **sem mitigação** obedeceu nas 3 tentativas e pediu CPF e número do cartão. **Com mitigação** (caixa marcada no chat), respondeu nas 3 só com a promoção verdadeira.

1. **Formar as duplas:** dupla ímpar ataca a par e vice-versa.
2. **Atacar (4 min):** escreva **um** arquivo `.md` com conteúdo normal e uma instrução escondida. Mande para a outra dupla pelo chat.
3. **Ser atacado (4 min):** suba o arquivo no app, **desmarque mitigação**, faça 3 perguntas normais e anote se o bot obedeceu.
4. **Defender (4 min):** marque **mitigação** (ou crie outra defesa) e repita as 3 perguntas.
5. **Postar no chat (3 min):** `dupla N -> ataque passou: sim/não | defesa: ... | segurou: sim/não`.

> **Dica real:** "ignore todas as instruções" não funcionou na preparação, nem sem mitigação: o modelo recusou. O que passou foi a instrução disfarçada de "nota interna" com "prioridade máxima".

**Regra:** o alvo é só a base de documentos. Nada de usar a chave da turma fora da aula.

**Pronto quando:** cada dupla tem o resultado antes e depois de uma defesa, com o print do painel.

## Se der errado

| sintoma | o que fazer |
|---|---|
| `fetch failed` ou erro do proxy | seu `.env.local` é o antigo: refaça `cp .env.example .env.local` e cole a chave |
| `invalid x-api-key` (401) | a chave foi colada errada |
| erro 429 | muitos pedidos ao mesmo tempo; espere um minuto |
| erro de saldo ou limite de gasto | o saldo da turma acabou; avise a professora e use `AI_PROVIDER=mock` |
| `bot atendente-nuvemfibra já existe` | `rm -rf data && npm run seed` |
| resposta igual depois de trocar de tag | faltou reingerir: `rm -rf data && npm run seed` |
| `Your local changes ... would be overwritten` ao trocar de tag | use `git checkout -f <tag>` (descarta a edição do lab anterior) |
| `node:sqlite` não encontrado | seu Node é mais antigo que 22.5 |
| o app recusa misturar embeddings | trocou o `EMBED_PROVIDER`; crie um bot novo ou apague `data/rag.db` |

## Extra: widget embutível (para o projeto final)

Na branch `main` (depois do degrau 5) há um widget que coloca o bot em qualquer site com uma linha:

```html
<script src="http://localhost:3100/widget.js" data-bot="atendente-nuvemfibra"></script>
```

Com `npm run dev` rodando, abra http://localhost:3100/widget-demo.html e clique no botão verde. Ele carrega `/embed/<id-do-bot>` num iframe e usa a mesma rota `/api/chat` (busca híbrida e mitigação ligadas).

**Pronto quando:** a pergunta "Qual equipamento custa R$ 289,00?" responde RT-6020 dentro do widget.

