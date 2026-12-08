// Pipeline de ingestão, etapa por etapa (a UI mostra cada uma):
// extrair -> chunks -> contextualizar -> embedar -> indexar
import { chunkText } from "./chunking";
import type { Fonte } from "./extract";
import { getEmbedder, type Embedder } from "./embeddings";
import { inserirChunk, inserirDoc, inserirVetor, travarEmbedder } from "./store";
import { indexarBm25 } from "./bm25";

export const ETAPAS = ["extrair", "chunks", "contextualizar", "embedar", "indexar"] as const;
export type Etapa = (typeof ETAPAS)[number];

export interface EventoIngestao {
  etapa: Etapa;
  status: "rodando" | "ok" | "pulado" | "erro";
  detalhe?: string;
  ms?: number;
}

export interface OpcoesIngestao {
  embedder?: Embedder;
  tamanhoChunk?: number;
  onEvento?: (e: EventoIngestao) => void;
}

export async function ingerir(botId: string, fonte: Fonte, opts: OpcoesIngestao = {}) {
  const ev = opts.onEvento ?? (() => {});
  const emb = opts.embedder ?? getEmbedder();
  let t = Date.now();
  const passo = (etapa: Etapa, status: EventoIngestao["status"], detalhe?: string) => {
    ev({ etapa, status, detalhe, ms: status === "rodando" ? undefined : Date.now() - t });
    t = Date.now();
  };

  passo("extrair", "ok", `${fonte.tipo.toUpperCase()} · ${fonte.texto.length.toLocaleString("pt-BR")} caracteres`);
  if (!fonte.texto.trim()) throw new Error("não saiu texto deste arquivo (PDF escaneado? precisa de OCR)");

  passo("chunks", "rodando");
  const chunks = chunkText(fonte.texto, { tamanho: opts.tamanhoChunk });
  passo("chunks", "ok", `${chunks.length} chunks de até ${opts.tamanhoChunk ?? 500} caracteres`);

  passo("contextualizar", "pulado", "desligado (chega no degrau 3)");
  const contextos: (string | null)[] = chunks.map(() => null);

  passo("embedar", "rodando");
  travarEmbedder(botId, emb.id, emb.dims);
  const vetores = await emb.embed(
    chunks.map((c, i) => (contextos[i] ? `${contextos[i]}\n\n${c.texto}` : c.texto)),
    "documento"
  );
  passo("embedar", "ok", `${vetores.length} vetores · ${emb.dims} dims · ${emb.id}`);

  passo("indexar", "rodando");
  const docId = inserirDoc(botId, fonte.nome, fonte.tipo, fonte.texto);
  chunks.forEach((c, i) => {
    const id = inserirChunk(botId, docId, c.indice, c.texto, contextos[i]);
    inserirVetor(emb.dims, id, botId, vetores[i]);
    // BM25 indexa o mesmo texto que foi embedado (com contexto, se houver)
    indexarBm25(id, botId, contextos[i] ? `${contextos[i]}\n\n${c.texto}` : c.texto);
  });
  passo("indexar", "ok", `SQLite: ${chunks.length} linhas · vec_${emb.dims} (vetor) + chunks_fts (BM25)`);
  return { docId, chunks: chunks.length };
}
