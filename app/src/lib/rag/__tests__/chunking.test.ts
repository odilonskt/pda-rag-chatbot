import { describe, test, expect } from "vitest";
import { chunkText } from "../chunking";

describe("chunkText", () => {
  test("texto vazio não gera chunk", () => {
    expect(chunkText("   \n\n ")).toEqual([]);
  });
  test("texto curto vira um chunk só", () => {
    const c = chunkText("Olá.\n\nTudo bem?");
    expect(c).toHaveLength(1);
    expect(c[0].texto).toContain("Tudo bem?");
  });
  test("respeita o tamanho máximo (com folga da sobreposição)", () => {
    const texto = Array.from({ length: 30 }, (_, i) => `Parágrafo ${i}. ` + "palavra ".repeat(40)).join("\n\n");
    const c = chunkText(texto, { tamanho: 800, sobreposicao: 100 });
    expect(c.length).toBeGreaterThan(5);
    for (const x of c) expect(x.texto.length).toBeLessThanOrEqual(800 + 100 + 2);
  });
  test("sobreposição repete o fim do chunk anterior", () => {
    const texto = Array.from({ length: 6 }, (_, i) => `Bloco ${i} ` + "x ".repeat(150)).join("\n\n");
    const c = chunkText(texto, { tamanho: 400, sobreposicao: 80 });
    expect(c.length).toBeGreaterThan(1);
    expect(c[1].texto.startsWith("x")).toBe(true);
  });
  test("parágrafo gigante é quebrado por frases", () => {
    const frases = Array.from({ length: 40 }, (_, i) => `Frase número ${i} sobre o plano.`).join(" ");
    const c = chunkText(frases, { tamanho: 300, sobreposicao: 0 });
    expect(c.length).toBeGreaterThan(3);
    expect(c.every((x) => x.texto.length <= 300)).toBe(true);
  });
  test("não perde conteúdo: todo parágrafo aparece em algum chunk", () => {
    const ps = Array.from({ length: 12 }, (_, i) => `ITEM-${i} ` + "b".repeat(200) + ".");
    const c = chunkText(ps.join("\n\n"), { tamanho: 500, sobreposicao: 50 });
    for (let i = 0; i < 12; i++) expect(c.some((x) => x.texto.includes(`ITEM-${i} `))).toBe(true);
  });
  test("índices são sequenciais", () => {
    const c = chunkText(Array.from({ length: 10 }, () => "y ".repeat(200)).join("\n\n"), { tamanho: 500 });
    expect(c.map((x) => x.indice)).toEqual(c.map((_, i) => i));
  });
});

describe("chunkText com markdown", () => {
  test("cada título abre um chunk novo", () => {
    const md = "# Guia\n\nIntro.\n\n## Plano A\n\nCusta R$ 10.\n\n## Plano B\n\nCusta R$ 20.";
    const c = chunkText(md, { tamanho: 500 });
    expect(c.map((x) => x.texto.split("\n")[0])).toEqual(["# Guia", "## Plano A", "## Plano B"]);
  });
});
