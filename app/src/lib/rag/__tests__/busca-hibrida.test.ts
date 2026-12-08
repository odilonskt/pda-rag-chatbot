// @vitest-environment node
import { describe, test, expect, beforeEach } from "vitest";
import { abrirBanco, fecharBanco, criarBot, apagarDoc, listarDocs } from "../store";
import { ingerir } from "../ingest";
import { buscar, buscarCandidatos, fundirRRF } from "../search";
import { consultaFts, buscarBm25 } from "../bm25";
import { mockEmbedder } from "../embeddings";

const emb = mockEmbedder();
const DOC = [
  "Plano Turbo 500: 500 Mbps. Custa R$ 99,90 no débito automático.",
  "Plano Ultra 1 Giga: 1000 Mbps. Custa R$ 149,90 no débito automático.",
  "Código E-4012: sinal óptico baixo. Confira o cabo amarelo.",
  "Código E-4021: falha de autenticação PPPoE. Reenvie a configuração.",
  "A supervisora de Mogi das Cruzes é Joana Tavares.",
].join("\n\n");

beforeEach(() => {
  fecharBanco();
  process.env.RAG_DB = ":memory:";
  abrirBanco(":memory:");
});

async function botComDoc() {
  const bot = criarBot("Teste", "");
  await ingerir(bot.id, { tipo: "md", nome: "doc.md", texto: DOC }, { embedder: emb, tamanhoChunk: 80 });
  return bot.id;
}

describe("RRF", () => {
  test("item que aparece nas duas listas ganha", () => {
    const s = fundirRRF([[{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }]]);
    expect([...s.entries()].sort((a, b) => b[1] - a[1])[0][0]).toBe(2);
    expect(s.get(2)).toBeCloseTo(1 / 62 + 1 / 61);
  });
});

describe("consultaFts", () => {
  test("mantém códigos com hífen e tira acentos e palavras vazias", () => {
    expect(consultaFts("Qual é o código E-4012 da promoção?")).toBe('"codigo" OR "e-4012" OR "promocao"');
  });
  test("aspas e operadores do usuário não quebram a consulta", () => {
    expect(() => consultaFts('"; DROP TABLE x; NEAR( OR')).not.toThrow();
    expect(consultaFts("***")).toBe("");
  });
});

describe("busca híbrida", () => {
  test("BM25 acerta o código exato e não o parecido", async () => {
    const id = await botComDoc();
    const r = buscarBm25(id, "o que é o erro E-4021?", 5);
    expect(r.length).toBeGreaterThan(0);
    const top = await buscar(id, "o que é o erro E-4021?", { modo: "bm25", embedder: emb, k: 1 });
    expect(top[0].texto).toContain("E-4021");
  });
  test("híbrido traz scores das duas buscas e respeita k", async () => {
    const id = await botComDoc();
    const c = await buscarCandidatos(id, "quem é Joana Tavares", { embedder: emb });
    expect(c[0].texto).toContain("Joana Tavares");
    expect(c[0].bm25?.rank).toBe(1);
    expect(c[0].vetor).toBeDefined();
    expect((await buscar(id, "plano", { embedder: emb, k: 2 })).length).toBe(2);
  });
  test("busca é isolada por bot", async () => {
    const id = await botComDoc();
    const outro = criarBot("Outro", "");
    await ingerir(outro.id, { tipo: "txt", nome: "x.txt", texto: "Assunto totalmente diferente: receitas de bolo." }, { embedder: emb });
    const r = await buscarCandidatos(outro.id, "Joana Tavares E-4012", { embedder: emb });
    expect(r.every((x) => x.doc_nome === "x.txt")).toBe(true);
    expect((await buscarCandidatos(id, "bolo", { embedder: emb })).every((x) => x.doc_nome === "doc.md")).toBe(true);
  });
  test("apagar documento tira do vetor e do BM25", async () => {
    const id = await botComDoc();
    apagarDoc(id, listarDocs(id)[0].id);
    expect(buscarBm25(id, "Joana", 5)).toEqual([]);
    expect(await buscarCandidatos(id, "Joana", { embedder: emb })).toEqual([]);
  });
  test("não mistura provedores de embedding no mesmo bot", async () => {
    const id = await botComDoc();
    await expect(ingerir(id, { tipo: "txt", nome: "y", texto: "oi" }, { embedder: mockEmbedder(128) })).rejects.toThrow(/Vetores de modelos diferentes/);
  });
});
