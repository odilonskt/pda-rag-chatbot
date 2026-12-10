// npm run passo 2  ->  copia passos/2-....js para src/index.js
import { copyFileSync, readdirSync } from "node:fs";
const n = process.argv[2];
const arquivo = readdirSync("passos").find((f) => f.startsWith(`${n}-`));
if (!arquivo) {
	console.error("Use: npm run passo 1, 2 ou 3");
	process.exit(1);
}
copyFileSync(`passos/${arquivo}`, "src/index.js");
console.log(`src/index.js agora é o passo ${arquivo}. Abra e leia antes de publicar.`);
