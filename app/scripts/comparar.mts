// Compara vetor x BM25 x híbrido para uma pergunta, direto no terminal.
// npx tsx --env-file=.env.local scripts/comparar.mts <bot> "pergunta"
import { buscarCandidatos, type Modo } from "../src/lib/rag/search";

const [bot, pergunta] = process.argv.slice(2);
if (!bot || !pergunta) {
  console.error('uso: scripts/comparar.mts <bot-id> "pergunta"');
  process.exit(1);
}
const corta = (s: string) => s.replace(/\s+/g, " ").slice(0, 60);
console.log(`\npergunta: ${pergunta}\n`);
for (const modo of ["vetor", "bm25", "hibrido"] as Modo[]) {
  const r = (await buscarCandidatos(bot, pergunta, { modo })).slice(0, 3);
  console.log(`── ${modo.toUpperCase()}`);
  r.forEach((x, i) => console.log(`  ${i + 1}. ${corta(x.texto)}`));
}
