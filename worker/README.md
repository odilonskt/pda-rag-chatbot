# Seu agente no ar com a Cloudflare

No fim deste passo a passo, você tem um agente de atendimento com um endereço na internet, que abre até no celular.

## O que é cada coisa

- **Deploy:** copiar o seu código para um computador que fica sempre ligado e tem um endereço na internet.
- **Cloudflare:** a empresa que empresta esse computador.
- **Worker:** o seu programa rodando lá. Ele nada mais é do que uma função: recebe um pedido e devolve uma resposta.
- **Workers AI:** os modelos de IA que a Cloudflare oferece. O seu Worker chama um deles, então não precisa da chave da Anthropic.
- **Wrangler:** o programa de terminal que manda o código para a Cloudflare.

```
celular  →  seu Worker (na Cloudflare)  →  modelo (Workers AI)
celular  ←  seu Worker                  ←  modelo
```

## Antes de começar

1. Crie uma conta gratuita em https://dash.cloudflare.com/sign-up. Não escolha plano pago nem cadastre cartão.
2. Confirme o e-mail que a Cloudflare enviar.
3. Confira se o `node -v` mostra 22 ou mais.

## Passo 1: colocar um olá no ar

A partir da pasta `pda-rag-chatbot`:

```bash
git pull
cd worker
npm install
npx wrangler login
```

O navegador abre pedindo autorização. Confira que é a sua conta e aprove. Agora publique:

```bash
npm run deploy
```

Na primeira vez, o terminal pede para você escolher um subdomínio `workers.dev`, que é o seu pedaço de endereço. Evite colocar seu nome completo, porque ele fica público.

![Terminal com o deploy](prints/t1-deploy.gif)

No fim aparece um endereço como `https://meu-agente.SEU-SUBDOMINIO.workers.dev`. Se ele não abrir na hora, espere um minuto.

**Pronto quando:** o endereço abre no seu celular e mostra "Olá! Este código está rodando na Cloudflare."

**Mude uma coisa:** troque a frase em `src/index.js` e rode `npm run deploy` de novo.

## Passo 2: ligar a IA

```bash
npm run passo 2
npm run dev
```

O primeiro comando troca o `src/index.js` pela versão com IA. O segundo roda no seu computador. Abra http://localhost:8787 e pergunte quanto custa o roteador. Pare com Ctrl+C e publique:

```bash
npm run deploy
```

<img src="prints/w2-roteador-recorte.png" width="330" alt="O agente responde o preço"> <img src="prints/w2-geladeira-recorte.png" width="330" alt="O agente diz que não sabe">

Olhe três partes do código:

1. `DOCUMENTO`: o que o agente sabe. No chatbot da aula, é a busca (RAG) que escolhe esse texto. Aqui ele é fixo.
2. `INSTRUCOES`: o prompt.
3. `env.AI.run(...)`: a chamada ao modelo. O `env.AI` existe por causa do bloco `ai` do `wrangler.jsonc`.

**Pronto quando:** pelo celular, o agente responde o preço do roteador e diz que não sabe quando você pergunta de geladeira.

**Mude uma coisa:** troque o `DOCUMENTO` por informações do seu projeto final. Não coloque dado pessoal.

## Passo 3: proteger

No passo 2, qualquer pessoa com o endereço usa o seu agente. Copie o seu `DOCUMENTO` antes de rodar, porque este comando troca o arquivo:

```bash
npm run passo 3
npm run deploy
npx wrangler secret put SENHA
```

Invente uma senha só para isto e digite quando o terminal pedir. Ela fica guardada na Cloudflare, fora do código.

| proteção | pergunta que ela responde | no código |
|---|---|---|
| acesso | quem pode usar? | confere a `SENHA` |
| entrada | o que pode chegar? | pergunta de 1 a 500 letras |
| custo | quanto pode gastar? | `max_completion_tokens` |
| falha | e se o modelo cair? | o `catch` mostra um aviso |
| rastro | como eu descubro o que houve? | `console.log` |

Para ver o rastro ao vivo, rode o comando abaixo e use o agente no celular:

```bash
npx wrangler tail
```

**Pronto quando:** a senha errada é barrada, a certa responde, e as duas tentativas aparecem no terminal.

<img src="prints/w3-senha-errada-recorte.png" width="330" alt="Senha errada"> <img src="prints/w3-senha-certa-recorte.png" width="330" alt="Senha certa">

## Se der errado

| o que aparece | o que fazer |
|---|---|
| pede para confirmar o e-mail | abra o e-mail da Cloudflare, confirme e publique de novo |
| `Failed to start the remote proxy session` | faltou `npx wrangler login` |
| endereço não abre, dá `error code: 1042` ou mostra a versão antiga | espere um minuto e tente de novo |
| `falta criar a SENHA` | rode `npx wrangler secret put SENHA` |
| `npm run dev` sempre recusa a senha | crie um arquivo `.dev.vars` com a linha `SENHA=teste123` e reinicie |
| erro em toda pergunta | veja o motivo com `npx wrangler tail`; pode ser a cota diária, que zera às 21h de Brasília |
| `npm run passo 2` apagou minha edição | ele troca o arquivo; copie antes o que quiser guardar |

A cota gratuita é de 10.000 neurons por dia (a unidade de uso da Cloudflare). No teste da aula, uma pergunta gastou cerca de 2.

## E o chatbot da aula, vai para lá do mesmo jeito?

Ainda não. Ele guarda os vetores num arquivo do seu computador (SQLite), e o Worker não tem disco. Para levar, seria preciso trocar esse banco por um da Cloudflare, como o Vectorize ou o D1.

## Quando terminar

Para tirar o agente do ar:

```bash
npx wrangler delete
```
