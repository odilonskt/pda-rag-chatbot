// @vitest-environment node
// Caminho feliz e validação das rotas, com modelo e embeddings mock (sem chave).
import { describe, test, expect, beforeAll } from "vitest";

beforeAll(() => {
  process.env.RAG_DB = ":memory:";
  process.env.AI_PROVIDER = "mock";
  process.env.EMBED_PROVIDER = "mock";
  process.env.CONTEXTUAL = "0";
  process.env.MOCK_TOKEN_DELAY_MS = "0";
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const msg = (texto: string) => [{ id: "u1", role: "user", parts: [{ type: "text", text: texto }] }];

describe("rotas", () => {
  test("cria bot, valida nome", async () => {
    const { POST } = await import("../bots/route");
    expect((await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ nome: "" }) }))).status).toBe(400);
    const r = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ nome: "Loja Teste", instrucoes: "oi" }) }));
    expect(r.status).toBe(201);
    expect((await r.json()).id).toBe("loja-teste");
  });

  test("ingestão recusa extensão errada e indexa markdown", async () => {
    const { POST } = await import("../bots/[id]/ingest/route");
    const ruim = new FormData();
    ruim.set("arquivo", new File(["x"], "virus.exe"));
    const t1 = await (await POST(new Request("http://x", { method: "POST", body: ruim }), ctx("loja-teste"))).text();
    expect(t1).toContain("aceito: .pdf, .md, .txt");

    const fd = new FormData();
    fd.set("arquivo", new File(["# Loja\n\nO produto XPTO-9 custa R$ 42,00."], "loja.md"));
    const linhas = (await (await POST(new Request("http://x", { method: "POST", body: fd }), ctx("loja-teste"))).text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(linhas.filter((l) => l.status === "ok").map((l) => l.etapa)).toEqual(["extrair", "chunks", "embedar", "indexar"]);
    expect(linhas.at(-1).fim).toBe(true);
  });

  test("URL interna é bloqueada (SSRF)", async () => {
    const { POST } = await import("../bots/[id]/ingest/route");
    const fd = new FormData();
    fd.set("url", "http://169.254.169.254/latest/meta-data");
    expect(await (await POST(new Request("http://x", { method: "POST", body: fd }), ctx("loja-teste"))).text()).toContain("bloqueado");
  });

  test("chat valida entrada", async () => {
    const { POST } = await import("../chat/route");
    const post = (b: object) => POST(new Request("http://x", { method: "POST", body: JSON.stringify(b) }));
    expect((await post({ botId: "nao-existe", messages: msg("oi") })).status).toBe(404);
    expect((await post({ botId: "loja-teste", messages: msg("") })).status).toBe(400);
    expect((await post({ botId: "loja-teste", messages: msg("x".repeat(3000)) })).status).toBe(400);
  });

  test("chat responde em stream com painel de depuração e citação", async () => {
    const { POST } = await import("../chat/route");
    const r = await POST(new Request("http://x", { method: "POST", body: JSON.stringify({ botId: "loja-teste", messages: msg("Quanto custa o XPTO-9?") }) }));
    const corpo = await r.text();
    expect(corpo).toContain('"type":"data-debug"');
    expect(corpo).toContain('"noPrompt":1');
    expect(corpo).toContain("[1]");
    expect(corpo).toContain("42,00");
  });
});
