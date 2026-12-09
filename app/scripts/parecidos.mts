// Mostra o modelo de embedding trabalhando: compara uma pergunta com algumas frases.
// npm run parecidos            (ou: npm run parecidos -- "sua pergunta")
import { getEmbedder } from "../src/lib/rag/embeddings";

const pergunta = process.argv[2] ?? "quero cancelar meu plano";
const frases = [
  "Como faço para encerrar a assinatura?",
  "O boleto vence todo dia 10.",
  "Receita de bolo de cenoura.",
];

const embedder = getEmbedder();
const [vPergunta] = await embedder.embed([pergunta], "consulta");
const vFrases = await embedder.embed(frases, "documento");

// multiplica número por número e soma: quanto maior, mais parecido o sentido
const nota = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let soma = 0;
  for (let i = 0; i < a.length; i++) soma += a[i] * b[i];
  return soma;
};

console.log(`modelo: ${embedder.id}`);
console.log(`"${pergunta}" virou ${vPergunta.length} números: ${Array.from(vPergunta).slice(0, 4).map((n) => n.toFixed(3)).join(", ")}, ...\n`);
frases
  .map((f, i) => ({ f, n: nota(vPergunta, vFrases[i]) }))
  .sort((a, b) => b.n - a.n)
  .forEach(({ f, n }) => console.log(`${n.toFixed(3)}  ${f}`));
