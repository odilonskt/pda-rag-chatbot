// Modelo "fake" (interface LanguageModelV4 do AI SDK) para rodar sem chave.
// Não inventa: devolve o começo do primeiro trecho recuperado, com a citação [1].
// Se o prompt não trouxer nenhum trecho, diz que não encontrou.
import type {
  LanguageModelV4,
  LanguageModelV4CallOptions,
  LanguageModelV4GenerateResult,
  LanguageModelV4Prompt,
  LanguageModelV4StreamPart,
  LanguageModelV4StreamResult,
} from "@ai-sdk/provider";

function textoDo(prompt: LanguageModelV4Prompt): string {
  return prompt
    .map((m) => {
      const c = m.content as unknown;
      if (typeof c === "string") return c;
      if (Array.isArray(c)) return c.map((p: { type: string; text?: string }) => (p.type === "text" ? p.text : "")).join(" ");
      return "";
    })
    .join("\n");
}

export function respostaMock(prompt: LanguageModelV4Prompt): string {
  const tudo = textoDo(prompt);
  // contextualizador (degrau 3): devolve uma frase curta a partir do chunk
  const chunk = tudo.match(/<chunk>\s*([\s\S]*?)\s*<\/chunk>/);
  if (chunk) {
    const doc = tudo.match(/<document[^>]*>\s*([^\n]{0,80})/)?.[1] ?? "documento";
    return `Trecho de "${doc.trim()}" sobre: ${chunk[1].replace(/\s+/g, " ").slice(0, 90)}`;
  }
  const fonte = tudo.match(/<fonte id="(\d+)"[^>]*>\s*([\s\S]*?)\s*<\/fonte>/);
  if (!fonte) return "Não encontrei isso na base de conhecimento deste bot.";
  const trecho = fonte[2].replace(/<\/?documento>/g, "").replace(/\s+/g, " ").slice(0, 220).trim();
  return `(modo mock, sem chave) Segundo a fonte [${fonte[1]}]: "${trecho}…"`;
}

export class MockLanguageModel implements LanguageModelV4 {
  readonly specificationVersion = "v4" as const;
  readonly provider = "mock";
  readonly modelId: string;
  readonly supportedUrls = {};
  tokenDelayMs: number;

  constructor(modelId: string, tokenDelayMs = Number(process.env.MOCK_TOKEN_DELAY_MS ?? 15)) {
    this.modelId = modelId;
    this.tokenDelayMs = tokenDelayMs;
  }

  private uso(texto: string, saida: string) {
    const i = Math.ceil(texto.length / 4);
    const o = Math.ceil(saida.length / 4);
    return {
      inputTokens: { total: i, noCache: i, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: o, text: o, reasoning: 0 },
    };
  }

  async doGenerate(options: LanguageModelV4CallOptions): Promise<LanguageModelV4GenerateResult> {
    const texto = respostaMock(options.prompt);
    return {
      content: [{ type: "text", text: texto }],
      finishReason: { unified: "stop", raw: undefined },
      usage: this.uso(textoDo(options.prompt), texto),
      warnings: [],
    };
  }

  async doStream(options: LanguageModelV4CallOptions): Promise<LanguageModelV4StreamResult> {
    const texto = respostaMock(options.prompt);
    const uso = this.uso(textoDo(options.prompt), texto);
    const delay = this.tokenDelayMs;
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      async start(ctrl) {
        ctrl.enqueue({ type: "stream-start", warnings: [] });
        ctrl.enqueue({ type: "text-start", id: "t1" });
        for (const tok of texto.match(/\S+\s*/g) ?? []) {
          ctrl.enqueue({ type: "text-delta", id: "t1", delta: tok });
          if (delay > 0) await new Promise((r) => setTimeout(r, delay));
        }
        ctrl.enqueue({ type: "text-end", id: "t1" });
        ctrl.enqueue({ type: "finish", finishReason: { unified: "stop", raw: undefined }, usage: uso });
        ctrl.close();
      },
    });
    return { stream };
  }
}
