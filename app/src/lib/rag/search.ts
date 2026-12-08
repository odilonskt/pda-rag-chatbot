// Recuperação. Degrau 1: só vetor (similaridade de cosseno).
import { getEmbedder, type Embedder } from "./embeddings";
import { buscarVetor, obterBot, obterChunks, type ChunkRow } from "./store";

export type Modo = "vetor";

export interface Resultado extends ChunkRow {
  rank: number;
  score: number; // fusão final
  vetor?: { rank: number; score: number };
}

export interface OpcoesBusca {
  k?: number;
  modo?: Modo;
  embedder?: Embedder;
}

export async function buscar(botId: string, consulta: string, opts: OpcoesBusca = {}): Promise<Resultado[]> {
  const k = opts.k ?? 5;
  const emb = opts.embedder ?? getEmbedder();
  const bot = obterBot(botId);
  if (!bot?.embed_id) return [];
  const [v] = await emb.embed([consulta], "consulta");
  const hits = buscarVetor(emb.dims, botId, v, k);
  const chunks = obterChunks(hits.map((h) => h.id));
  return hits
    .filter((h) => chunks.has(h.id))
    .map((h, i) => {
      const score = 1 - h.distancia;
      return { ...chunks.get(h.id)!, rank: i + 1, score, vetor: { rank: i + 1, score } };
    });
}
