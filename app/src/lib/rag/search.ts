// Recuperação: vetor, BM25 ou híbrido (Reciprocal Rank Fusion).
import { getEmbedder, type Embedder } from "./embeddings";
import { buscarVetor, obterBot, obterChunks, type ChunkRow } from "./store";
import { buscarBm25 } from "./bm25";

export type Modo = "vetor" | "bm25" | "hibrido";
export const MODOS: Modo[] = ["vetor", "bm25", "hibrido"];

export interface Resultado extends ChunkRow {
  rank: number;
  fusao: number;
  bm25?: { rank: number; score: number };
  vetor?: { rank: number; score: number };
}

export interface OpcoesBusca {
  k?: number; // quantos entram no prompt
  candidatos?: number; // quantos cada busca traz antes da fusão
  modo?: Modo;
  embedder?: Embedder;
}

// RRF: cada lista vota 1/(60 + posição). Não precisa normalizar scores de escalas diferentes.
export const RRF_K = 60;
export function fundirRRF(listas: { id: number }[][], k = RRF_K): Map<number, number> {
  const s = new Map<number, number>();
  for (const lista of listas) lista.forEach((h, i) => s.set(h.id, (s.get(h.id) ?? 0) + 1 / (k + i + 1)));
  return s;
}

export async function buscarCandidatos(botId: string, consulta: string, opts: OpcoesBusca = {}): Promise<Resultado[]> {
  const modo = opts.modo ?? "hibrido";
  const n = opts.candidatos ?? 20;
  const bot = obterBot(botId);
  if (!bot?.embed_id) return [];

  let vet: { id: number; score: number }[] = [];
  if (modo !== "bm25") {
    const emb = opts.embedder ?? getEmbedder();
    const [v] = await emb.embed([consulta], "consulta");
    vet = buscarVetor(emb.dims, botId, v, n).map((h) => ({ id: h.id, score: 1 - h.distancia }));
  }
  const lex = modo !== "vetor" ? buscarBm25(botId, consulta, n) : [];

  const fusao = fundirRRF([vet, lex].filter((l) => l.length));
  const ordenados = [...fusao.entries()].sort((a, b) => b[1] - a[1]);
  const chunks = obterChunks(ordenados.map(([id]) => id));
  const rVet = new Map(vet.map((h, i) => [h.id, { rank: i + 1, score: h.score }]));
  const rLex = new Map(lex.map((h, i) => [h.id, { rank: i + 1, score: h.score }]));
  return ordenados
    .filter(([id]) => chunks.has(id))
    .map(([id, f], i) => ({ ...chunks.get(id)!, rank: i + 1, fusao: f, vetor: rVet.get(id), bm25: rLex.get(id) }));
}

export async function buscar(botId: string, consulta: string, opts: OpcoesBusca = {}): Promise<Resultado[]> {
  return (await buscarCandidatos(botId, consulta, opts)).slice(0, opts.k ?? 5);
}
