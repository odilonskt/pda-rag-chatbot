import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, toUIMessageStream, type UIMessage } from "ai";
import { getModelConfig } from "@/lib/provider";
import { friendlyAIError } from "@/lib/ai-errors";
import { obterBot } from "@/lib/rag/store";
import { buscarCandidatos, MODOS, type Modo } from "@/lib/rag/search";
import { montarSistema } from "@/lib/rag/prompt";
import { detectarInjecao, limparTrecho } from "@/lib/rag/injecao";

export const runtime = "nodejs";
export const maxDuration = 120;

const K_PROMPT = 5; // quantos trechos entram no prompt
const K_PAINEL = 10; // quantos candidatos o painel mostra

function ultimaPergunta(messages: UIMessage[]): string {
  const m = [...messages].reverse().find((x) => x.role === "user");
  return m?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() ?? "";
}

export async function POST(req: Request) {
  const corpo = await req.json().catch(() => ({}));
  const { messages, botId } = corpo as { messages: UIMessage[]; botId: string };
  const modo: Modo = MODOS.includes(corpo.modo) ? corpo.modo : "hibrido";
  const mitigacao = corpo.mitigacao !== false;
  const bot = obterBot(botId);
  if (!bot) return Response.json({ error: "bot não existe" }, { status: 404 });
  if (!Array.isArray(messages)) return Response.json({ error: "messages inválido" }, { status: 400 });
  const pergunta = ultimaPergunta(messages);
  if (!pergunta || pergunta.length > 2000) return Response.json({ error: "pergunta de 1 a 2000 caracteres" }, { status: 400 });

  let config;
  try {
    config = getModelConfig();
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }

  const t0 = Date.now();
  const todos = (await buscarCandidatos(botId, pergunta, { modo })).slice(0, K_PAINEL);

  // escolhe quem entra no prompt; com mitigação, trecho suspeito é limpo e, se continuar suspeito, fica de fora
  let n = 0;
  const candidatos = todos.map((c) => {
    const suspeito = detectarInjecao(c.texto);
    let texto = c.texto;
    let entra = n < K_PROMPT;
    if (mitigacao && suspeito) {
      texto = limparTrecho(c.texto);
      if (detectarInjecao(texto)) entra = false;
    }
    const noPrompt = entra ? ++n : null;
    return { ...c, textoPrompt: texto, noPrompt, suspeito };
  });
  const noPrompt = candidatos.filter((c) => c.noPrompt).map((c) => ({ doc_nome: c.doc_nome, texto: c.textoPrompt }));
  const sistema = montarSistema(bot, noPrompt, { mitigacao });

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      writer.write({
        type: "data-debug",
        data: {
          pergunta,
          modo,
          mitigacao,
          ms: Date.now() - t0,
          candidatos: candidatos.map(({ textoPrompt: _t, ...c }) => c),
          recursos: [`${config.provider}/${config.modelId}`],
        },
      });
      const result = streamText({
        model: config.model,
        instructions: sistema,
        messages: await convertToModelMessages(messages.slice(-8)),
        maxOutputTokens: 800,
        maxRetries: 3,
      });
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false, onError: (e) => friendlyAIError(e, config.provider) }));
    },
    onError: (e) => friendlyAIError(e, config.provider),
  });
  return createUIMessageStreamResponse({ stream });
}
