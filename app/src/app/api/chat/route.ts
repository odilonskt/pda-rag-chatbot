import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, toUIMessageStream, type UIMessage } from "ai";
import { getModelConfig } from "@/lib/provider";
import { friendlyAIError } from "@/lib/ai-errors";
import { obterBot } from "@/lib/rag/store";
import { MODOS, type Modo } from "@/lib/rag/search";
import { prepararPrompt } from "@/lib/rag/pipeline";

export const runtime = "nodejs";
export const maxDuration = 120;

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
  const { candidatos, sistema } = await prepararPrompt(bot, pergunta, { modo, mitigacao });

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
          candidatos,
          recursos: [`${config.provider}/${config.modelId}`],
        },
      });
      const result = streamText({
        model: config.model,
        instructions: sistema,
        messages: await convertToModelMessages(messages.slice(-8)),
        // Modelos Claude 5.x raciocinam antes de responder, e esse raciocínio conta no limite.
        // Com 800 tokens o raciocínio esgotava o limite e a resposta vinha vazia (finishReason "length").
        maxOutputTokens: 200000,
        providerOptions: { anthropic: { effort: "low" } },
        maxRetries: 3,
      });
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false, onError: (e) => friendlyAIError(e, config.provider) }));
    },
    onError: (e) => friendlyAIError(e, config.provider),
  });
  return createUIMessageStreamResponse({ stream });
}
