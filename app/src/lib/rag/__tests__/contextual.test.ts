// @vitest-environment node
import { describe, test, expect, beforeEach } from "vitest";
import { abrirBanco, fecharBanco, criarBot, obterChunks } from "../store";
import { ingerir, type EventoIngestao } from "../ingest";
import { contextualizar, promptChunk } from "../contextual";
import { mockEmbedder } from "../embeddings";
import { buscarBm25 } from "../bm25";
import { MockLanguageModel } from "../../mock-model";

beforeEach(() => {
  fecharBanco();
  abrirBanco(":memory:");
});

describe("contextual retrieval", () => {
  test("prompt segue o artigo da Anthropic", () => {
    const p = promptChunk("ABC");
    expect(p).toContain("<chunk>\nABC\n</chunk>");
    expect(p).toContain("Answer only with the succinct context and nothing else.");
  });
  test("gera um contexto por chunk e soma o uso", async () => {
    const r = await contextualizar("Documento X", ["um", "dois", "três"], new MockLanguageModel("m", 0));
    expect(r.contextos).toHaveLength(3);
    expect(r.contextos.every((c) => c.length > 0)).toBe(true);
    expect(r.uso.chamadas).toBe(3);
  });
  test("o contexto é salvo e entra no índice BM25", async () => {
    const bot = criarBot("Ctx", "");
    const eventos: EventoIngestao[] = [];
    await ingerir(
      bot.id,
      { tipo: "md", nome: "manual.md", texto: "# Manual do RT-6200\n\nSegure o botão por 10 segundos." },
      { embedder: mockEmbedder(), contextual: true, modeloContexto: new MockLanguageModel("m", 0), onEvento: (e) => eventos.push(e) }
    );
    expect(eventos.find((e) => e.etapa === "contextualizar" && e.status === "ok")).toBeTruthy();
    const hits = buscarBm25(bot.id, "Trecho", 5); // palavra que só existe no contexto gerado
    expect(hits.length).toBeGreaterThan(0);
    expect(obterChunks(hits.map((h) => h.id)).values().next().value?.contexto).toMatch(/^Trecho de/);
  });
  test("desligado, a etapa aparece como pulada", async () => {
    const bot = criarBot("Sem", "");
    const eventos: EventoIngestao[] = [];
    await ingerir(bot.id, { tipo: "txt", nome: "a", texto: "oi" }, { embedder: mockEmbedder(), contextual: false, onEvento: (e) => eventos.push(e) });
    expect(eventos.find((e) => e.etapa === "contextualizar")?.status).toBe("pulado");
  });
});
