// BM25 com o FTS5 do próprio SQLite. Acha o que o vetor erra:
// nomes próprios, códigos (E-4012 vs E-4021), números e preços.
import type { DatabaseSync } from "node:sqlite";
import { abrirBanco, registrarGanchoApagar } from "./store";

// Registrado ao carregar o módulo (e não na primeira busca): assim apagar um doc logo
// depois de reiniciar o servidor também limpa o índice BM25.
registrarGanchoApagar((ids) => {
  const db = abrirBanco();
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'chunks_fts'").get()) return;
  for (const id of ids) db.prepare("DELETE FROM chunks_fts WHERE rowid = ?").run(id);
});

let prontoEm: DatabaseSync | null = null;
function tabela() {
  const db = abrirBanco();
  if (prontoEm === db) return;
  // remove_diacritics: "promoção" casa com "promocao"; tokenchars "-": E-4012 fica um termo só
  db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
    texto, bot_id UNINDEXED, tokenize = "unicode61 remove_diacritics 2 tokenchars '-'")`);
  prontoEm = db;
}

export function indexarBm25(chunkId: number, botId: string, texto: string) {
  tabela();
  abrirBanco().prepare("INSERT INTO chunks_fts(rowid, texto, bot_id) VALUES(?, ?, ?)").run(chunkId, texto, botId);
}

const PARADAS = new Set(
  "r a o e de da do das dos em no na nos nas um uma para por com sem que qual quais quanto quanta como onde quando é ser se ao aos os as meu minha seu sua isso esse essa este esta tem ter há".split(" ")
);

// Transforma a pergunta numa consulta FTS5 segura: termos entre aspas, unidos por OR.
export function consultaFts(pergunta: string): string {
  const termos = pergunta
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .match(/[a-z0-9]+(?:-[a-z0-9]+)*/g);
  const uteis = [...new Set((termos ?? []).filter((t) => !PARADAS.has(t)))];
  return uteis.map((t) => `"${t}"`).join(" OR ");
}

export function buscarBm25(botId: string, pergunta: string, k: number): { id: number; score: number }[] {
  tabela();
  const q = consultaFts(pergunta);
  if (!q) return [];
  // bm25() do FTS5 devolve valores negativos (menor = melhor); invertemos o sinal
  const rows = abrirBanco()
    .prepare("SELECT rowid AS id, -bm25(chunks_fts) AS score FROM chunks_fts WHERE chunks_fts MATCH ? AND bot_id = ? ORDER BY bm25(chunks_fts) LIMIT ?")
    .all(q, botId, k) as { id: number; score: number }[];
  return rows.map((r) => ({ id: Number(r.id), score: r.score }));
}
