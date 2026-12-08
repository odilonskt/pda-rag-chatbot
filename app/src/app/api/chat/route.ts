import { convertToModelMessages, createUIMessageStream, createUIMessageStreamResponse, streamText, toUIMessageStream, type UIMessage } from "ai";
import { getModelConfig } from "@/lib/provider";
import { friendlyAIError } from "@/lib/ai-errors";
import { obterBot } from "@/lib/rag/store";
import { buscar, MODOS, type Modo } from "@/lib/rag/search";
import { montarSistema } from "@/lib/rag/prompt";

export const runtime = "nodejs";
export const maxDuration = 120;

function ultimaPergunta(messages: UIMessage[]): string {
  const m = [...messages].reverse().find((x) => x.role === "user");
  return m?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim() ?? "";
}

export async function POST(req: Request) {
  const { messages, botId, modo: modoPedido }: { messages: UIMessage[]; botId: string; modo?: Modo } = await req.json();
  const modo: Modo = MODOS.includes(modoPedido as Modo) ? (modoPedido as Modo) : "hibrido";
  const bot = obterBot(botId);
  if (!bot) return Response.json({ error: "bot não existe" }, { status: 404 });
  const pergunta = ultimaPergunta(messages);
  if (!pergunta || pergunta.length > 2000) return Response.json({ error: "pergunta de 1 a 2000 caracteres" }, { status: 400 });

  let config;
  try {
    config = getModelConfig();
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }

  const trechos = await buscar(botId, pergunta, { k: 5, modo });

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      const result = streamText({
        model: config.model,
        instructions: montarSistema(bot, trechos),
        messages: await convertToModelMessages(messages.slice(-8)),
        maxOutputTokens: 800,
      });
      writer.merge(toUIMessageStream({ stream: result.stream, sendStart: false, onError: (e) => friendlyAIError(e, config.provider) }));
    },
    onError: (e) => friendlyAIError(e, config.provider),
  });
  return createUIMessageStreamResponse({ stream });
}
