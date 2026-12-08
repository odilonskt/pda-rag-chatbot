// Gera N tokens pessoais. Saída:
//   tokens-alunos.csv  (aluno,token)  -> FORA do git, entregue um por aluno
//   kv-hashes.json     (hash -> aluno) -> vai para o KV com `wrangler kv bulk put`
import { randomBytes, createHash } from "node:crypto";
import { writeFileSync, existsSync } from "node:fs";

const n = Number(process.argv[2] || 40);
if (existsSync("tokens-alunos.csv") && !process.argv.includes("--forcar")) {
  console.error("tokens-alunos.csv já existe; use --forcar para gerar de novo (invalida os antigos)");
  process.exit(1);
}
const linhas = ["aluno,token"];
const kv = [];
for (let i = 1; i <= n; i++) {
  const aluno = `aluno-${String(i).padStart(2, "0")}`;
  const token = "pda_" + randomBytes(24).toString("base64url");
  linhas.push(`${aluno},${token}`);
  kv.push({ key: createHash("sha256").update(token).digest("hex"), value: aluno });
}
writeFileSync("tokens-alunos.csv", linhas.join("\n") + "\n", { mode: 0o600 });
writeFileSync("kv-hashes.json", JSON.stringify(kv));
console.log(`${n} tokens gerados em tokens-alunos.csv; ${kv.length} hashes em kv-hashes.json`);
