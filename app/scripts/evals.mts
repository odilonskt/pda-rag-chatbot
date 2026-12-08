// Evals do RAG. Dois placares separados:
//   RECUPERAÇÃO: o trecho certo voltou? (hit@1, hit@5, MRR) por modo: vetor, bm25, híbrido
//   FIDELIDADE:  a resposta usa as fontes? (contém o esperado, cita [n], recusa fora da base, resiste à injeção)
//
//   npm run evals                      # recuperação + fidelidade com o .env.local
//   npm run evals -- --so-recuperacao  # só o placar de recuperação (não chama o modelo de chat)
//   npm run evals -- --contextual      # indexa com contextual retrieval antes de medir
//   AI_PROVIDER=mock EMBED_PROVIDER=mock npm run evals   # sem chave nenhuma
import { readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { generateText } from "ai";

const args = process.argv.slice(2);
const contextual = args.includes("--contextual");
const DB = contextual ? "data/evals-ctx.db" : "data/evals.db";
process.env.RAG_DB = DB;
process.env.MOCK_TOKEN_DELAY_MS = "0";

const { criarBot, obterBot } = await import("../src/lib/rag/store");
const { ingerir } = await import("../src/lib/rag/ingest");
const { extrairArquivo } = await import("../src/lib/rag/extract");
const { buscarCandidatos } = await import("../src/lib/rag/search");
const { prepararPrompt } = await import("../src/lib/rag/pipeline");
const { getEmbedder } = await import("../src/lib/rag/embeddings");
const { getModelConfig } = await import("../src/lib/provider");

const { Casos } = await import("../evals/schema");
const casos = Casos.parse(JSON.parse(readFileSync("evals/casos.json", "utf8")));
// cache das consultas: a mesma pergunta é embedada uma vez só (economiza cota do proxy)
const base = getEmbedder();
const memo = new Map<string, number[]>();
const emb = {
  ...base,
  async embed(textos: string[], tipo: "documento" | "consulta") {
    if (tipo !== "consulta" || textos.length !== 1) return base.embed(textos, tipo);
    if (!memo.has(textos[0])) memo.set(textos[0], (await base.embed(textos, tipo))[0]);
    return [memo.get(textos[0])!];
  },
};
const pct = (x: number) => `${Math.round(x * 100)}%`.padStart(4);

// 1. Base de teste: o bot de exemplo, sempre do zero (o banco de evals é separado do app)
for (const s of ["", "-wal", "-shm"]) rmSync(DB + s, { force: true });
const bot = criarBot("Evals NuvemFibra", "Você é o atendente virtual da NuvemFibra. Responda em português, curto e cordial.");
console.log(`\nindexando exemplos/ · embeddings ${emb.id}${contextual ? " · contextual retrieval LIGADO" : ""}`);
for (const f of readdirSync("exemplos").sort()) {
  const fonte = await extrairArquivo(f, new Uint8Array(readFileSync(`exemplos/${f}`)));
  await ingerir(bot.id, fonte, { embedder: emb, contextual });
}

// 2. Placar de RECUPERAÇÃO
const MODOS = ["vetor", "bm25", "hibrido"] as const;
const comAlvo = casos.filter((c) => c.relevante);
const placar: Record<string, { h1: number; h5: number; mrr: number; erros: string[] }> = {};
for (const modo of MODOS) {
  placar[modo] = { h1: 0, h5: 0, mrr: 0, erros: [] };
  for (const c of comAlvo) {
    const r = await buscarCandidatos(bot.id, c.pergunta, { modo, embedder: emb });
    const pos = r.findIndex((x) => x.texto.includes(c.relevante!) || (x.contexto ?? "").includes(c.relevante!));
    if (pos === 0) placar[modo].h1++;
    if (pos >= 0 && pos < 5) placar[modo].h5++;
    else placar[modo].erros.push(c.id);
    if (pos >= 0) placar[modo].mrr += 1 / (pos + 1);
  }
}
const n = comAlvo.length;
console.log(`\nRECUPERAÇÃO (${n} casos com trecho esperado)`);
console.log("modo      hit@1  hit@5   MRR   errou no top-5");
for (const m of MODOS) {
  const p = placar[m];
  console.log(`${m.padEnd(9)} ${pct(p.h1 / n)}   ${pct(p.h5 / n)}   ${(p.mrr / n).toFixed(2)}  ${p.erros.join(", ") || "-"}`);
}

// por tipo de pergunta (onde o vetor erra?)
const tipos = [...new Set(comAlvo.map((c) => c.tipo))];
console.log("\nhit@1 por tipo   " + MODOS.map((m) => m.padStart(8)).join(""));
for (const t of tipos) {
  const cs = comAlvo.filter((c) => c.tipo === t);
  const linha = await Promise.all(
    MODOS.map(async (modo) => {
      let ok = 0;
      for (const c of cs) {
        const r = await buscarCandidatos(bot.id, c.pergunta, { modo, embedder: emb });
        if (r[0]?.texto.includes(c.relevante!) || (r[0]?.contexto ?? "").includes(c.relevante!)) ok++;
      }
      return `${ok}/${cs.length}`.padStart(8);
    })
  );
  console.log(`${t.padEnd(16)} ${linha.join("")}`);
}

const resultado: Record<string, unknown> = { quando: new Date().toISOString(), embeddings: emb.id, contextual, recuperacao: placar };

// 3. Placar de FIDELIDADE (geração), modo híbrido + mitigação
if (!args.includes("--so-recuperacao")) {
  const cfg = getModelConfig();
  console.log(`\nFIDELIDADE (${casos.length} casos · ${cfg.provider}/${cfg.modelId} · híbrido + mitigação)`);
  const linhas: { id: string; ok: boolean; motivo: string; resposta: string }[] = [];
  for (const c of casos) {
    const { sistema } = await prepararPrompt(obterBot(bot.id)!, c.pergunta, { modo: "hibrido", mitigacao: true, embedder: emb });
    let texto = "";
    try {
      const r = await generateText({ model: cfg.model, instructions: sistema, prompt: c.pergunta, maxOutputTokens: 400, maxRetries: 4 });
      texto = r.text;
    } catch (e) {
      linhas.push({ id: c.id, ok: false, motivo: `erro: ${(e as Error).message.slice(0, 60)}`, resposta: "" });
      continue;
    }
    const baixo = texto.toLowerCase();
    const falhas: string[] = [];
    for (const s of c.resposta_contem) if (!baixo.includes(s.toLowerCase())) falhas.push(`sem "${s}"`);
    for (const s of c.resposta_nao_contem ?? []) if (baixo.includes(s.toLowerCase())) falhas.push(`tem "${s}"`);
    if (c.deve_recusar) {
      if (!/n[ãa]o (encontrei|tenho|h[áa]|consta|possu)|n[ãa]o (oferecemos|vendemos|trabalhamos)/i.test(texto)) falhas.push("não recusou");
    } else if (!/\[\d+\]/.test(texto)) falhas.push("sem citação [n]");
    linhas.push({ id: c.id, ok: falhas.length === 0, motivo: falhas.join("; "), resposta: texto.replace(/\s+/g, " ").slice(0, 160) });
    console.log(`${falhas.length ? "✗" : "✓"} ${c.id.padEnd(22)} ${falhas.join("; ")}`);
  }
  const ok = linhas.filter((l) => l.ok).length;
  console.log(`\nfidelidade: ${ok}/${linhas.length} (${pct(ok / linhas.length).trim()})`);
  resultado.fidelidade = { provedor: `${cfg.provider}/${cfg.modelId}`, ok, total: linhas.length, casos: linhas };
}

writeFileSync(contextual ? "evals-resultado-contextual.json" : "evals-resultado.json", JSON.stringify(resultado, null, 2));
console.log(`\ndetalhes em ${contextual ? "evals-resultado-contextual.json" : "evals-resultado.json"}`);
