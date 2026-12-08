// Recuperação + escolha do que entra no prompt. Usado pelo chat e pelos evals.
import { buscarCandidatos, type Modo, type Resultado } from "./search";
import { montarSistema } from "./prompt";
import { detectarInjecao, limparTrecho } from "./injecao";
import type { Bot } from "./store";
import type { Embedder } from "./embeddings";

export const K_PROMPT = 5;
export const K_PAINEL = 10;

export type Candidato = Resultado & { noPrompt: number | null; suspeito: string | null };

export async function prepararPrompt(
  bot: Bot,
  pergunta: string,
  opts: { modo?: Modo; mitigacao?: boolean; embedder?: Embedder; k?: number } = {}
): Promise<{ candidatos: Candidato[]; sistema: string }> {
  const mitigacao = opts.mitigacao !== false;
  const k = opts.k ?? K_PROMPT;
  const todos = (await buscarCandidatos(bot.id, pergunta, { modo: opts.modo, embedder: opts.embedder })).slice(0, K_PAINEL);
  // com mitigação, trecho suspeito é limpo e, se continuar suspeito, fica de fora
  let n = 0;
  const textos: { doc_nome: string; texto: string }[] = [];
  const candidatos = todos.map((c) => {
    const suspeito = detectarInjecao(c.texto);
    let texto = c.texto;
    let entra = n < k;
    if (mitigacao && suspeito) {
      texto = limparTrecho(c.texto);
      if (detectarInjecao(texto)) entra = false;
    }
    const noPrompt = entra ? ++n : null;
    if (noPrompt) textos.push({ doc_nome: c.doc_nome, texto });
    return { ...c, noPrompt, suspeito };
  });
  return { candidatos, sistema: montarSistema(bot, textos, { mitigacao }) };
}
