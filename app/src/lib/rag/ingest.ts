// Pipeline de ingestão, etapa por etapa (a UI mostra cada uma):
// extrair -> chunks -> contextualizar -> embedar -> indexar
import { chunkText } from "./chunking";
import type { Fonte } from "./extract";
import { getEmbedder, type Embedder } from "./embeddings";
import { inserirChunk, inserirDoc, inserirVetor, travarEmbedder } from "./store";
import { indexarBm25 } from "./bm25";
import { contextualizar } from "./contextual";
import { getModelConfig } from "../provider";
import type { LanguageModel } from "ai";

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
  contextual?: boolean; // padrão: CONTEXTUAL=1 no .env
  modeloContexto?: LanguageModel;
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

  let contextos: (string | null)[] = chunks.map(() => null);
  const ligado = opts.contextual ?? process.env.CONTEXTUAL === "1";
  if (!ligado) {
    passo("contextualizar", "pulado", "desligado (CONTEXTUAL=0)");
  } else {
    let modelo = opts.modeloContexto;
    let nome = "modelo de teste";
    if (!modelo) {
      const cfg = getModelConfig();
      modelo = cfg.model;
      nome = `${cfg.provider}/${cfg.modelId}`;
    }
    passo("contextualizar", "rodando", `0/${chunks.length} · ${nome}`);
    const r = await contextualizar(
      fonte.texto,
      chunks.map((c) => c.texto),
      modelo,
      { onProgresso: (n, u) => ev({ etapa: "contextualizar", status: "rodando", detalhe: `${n}/${chunks.length} · cache lido ${u.cacheLeitura} tok · gravado ${u.cacheEscrita} tok` }) }
    );
    contextos = r.contextos;
    const u = r.uso;
    passo(
      "contextualizar",
      "ok",
      `${u.chamadas} chamadas · entrada ${u.entrada} tok · cache gravado ${u.cacheEscrita} · cache lido ${u.cacheLeitura} · saída ${u.saida} · ${nome}`
    );
  }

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
