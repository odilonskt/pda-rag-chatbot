// Contextual retrieval (Anthropic, set/2024): antes de embedar, o modelo escreve
// 50-100 tokens situando cada chunk no documento inteiro. O contexto vai junto
// para o vetor E para o BM25.
// Fonte: https://www.anthropic.com/news/contextual-retrieval
//
// Custo: o documento inteiro entra em TODA chamada (uma por chunk). Com prompt
// caching, a 1ª chamada grava o documento no cache e as outras leem a 10% do preço.
import { generateText, type LanguageModel } from "ai";

// Prompt do artigo, mantido em inglês como no original; a última linha pede o idioma do documento.
export function promptChunk(chunk: string) {
  return `Here is the chunk we want to situate within the whole document
<chunk>
${chunk}
</chunk>
Please give a short succinct context to situate this chunk within the overall document for the purposes of improving search retrieval of the chunk. Answer only with the succinct context and nothing else. Write it in the same language as the document.`;
}

export const MAX_DOC_CHARS = 100_000;

export interface UsoContextual {
  chamadas: number;
  entrada: number;
  cacheEscrita: number;
  cacheLeitura: number;
  saida: number;
}

export async function contextualizar(
  documento: string,
  chunks: string[],
  model: LanguageModel,
  opts: { concorrencia?: number; onProgresso?: (feitos: number, uso: UsoContextual) => void } = {}
): Promise<{ contextos: string[]; uso: UsoContextual }> {
  const doc = documento.slice(0, MAX_DOC_CHARS);
  const uso: UsoContextual = { chamadas: 0, entrada: 0, cacheEscrita: 0, cacheLeitura: 0, saida: 0 };
  const contextos: string[] = new Array(chunks.length).fill("");

  const um = async (i: number) => {
    const r = await generateText({
      model,
      maxOutputTokens: 150,
      maxRetries: 4,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `<document>\n${doc}\n</document>`,
              // breakpoint de cache no fim do documento: tudo até aqui é igual em todas as chamadas
              providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
            },
            { type: "text", text: promptChunk(chunks[i]) },
          ],
        },
      ],
    });
    contextos[i] = r.text.trim().replace(/\s+/g, " ").slice(0, 600);
    const u = r.usage;
    uso.chamadas++;
    uso.entrada += u.inputTokenDetails?.noCacheTokens ?? u.inputTokens ?? 0;
    uso.cacheEscrita += u.inputTokenDetails?.cacheWriteTokens ?? 0;
    uso.cacheLeitura += u.inputTokenDetails?.cacheReadTokens ?? 0;
    uso.saida += u.outputTokens ?? 0;
    opts.onProgresso?.(uso.chamadas, uso);
  };

  if (!chunks.length) return { contextos, uso };
  // a 1ª sozinha (grava o cache); depois em paralelo (leem o cache)
  await um(0);
  const fila = chunks.map((_, i) => i).slice(1);
  const n = opts.concorrencia ?? 4;
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (let i = fila.shift(); i !== undefined; i = fila.shift()) await um(i);
    })
  );
  return { contextos, uso };
}
