// Armazenamento local, sem Docker: um arquivo SQLite (node:sqlite, nativo do Node 22+)
// com a extensão sqlite-vec para os vetores.
import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import * as sqliteVec from "sqlite-vec";

export interface Bot {
  id: string;
  nome: string;
  instrucoes: string;
  embed_id: string | null;
  criado: string;
}
export interface Doc {
  id: number;
  bot_id: string;
  nome: string;
  tipo: string;
  chars: number;
  chunks: number;
  criado: string;
}
export interface ChunkRow {
  id: number;
  doc_id: number;
  doc_nome: string;
  indice: number;
  texto: string;
  contexto: string | null;
}

let db: DatabaseSync | null = null;

export function abrirBanco(caminho = process.env.RAG_DB || "data/rag.db"): DatabaseSync {
  if (db) return db;
  if (caminho !== ":memory:") mkdirSync(dirname(caminho), { recursive: true });
  db = new DatabaseSync(caminho, { allowExtension: true });
  sqliteVec.load(db);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS bots (
      id TEXT PRIMARY KEY, nome TEXT NOT NULL, instrucoes TEXT NOT NULL DEFAULT '',
      embed_id TEXT, criado TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS docs (
      id INTEGER PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      nome TEXT NOT NULL, tipo TEXT NOT NULL, chars INTEGER NOT NULL, texto TEXT NOT NULL,
      criado TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS chunks (
      id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE,
      bot_id TEXT NOT NULL, indice INTEGER NOT NULL, texto TEXT NOT NULL, contexto TEXT);
  `);
  return db;
}

// Fecha e esquece (testes usam um banco :memory: por caso)
export function fecharBanco() {
  db?.close();
  db = null;
}

// Uma tabela vec0 por dimensão; bot_id é "partition key" para filtrar a busca por bot.
export function tabelaVetores(dims: number): string {
  const nome = `vec_${dims}`;
  abrirBanco().exec(
    `CREATE VIRTUAL TABLE IF NOT EXISTS ${nome} USING vec0(bot_id text partition key, embedding float[${dims}] distance_metric=cosine)`
  );
  return nome;
}

const f32 = (v: number[]) => new Float32Array(v);

export function slug(nome: string) {
  return (
    nome
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "bot"
  );
}

export function criarBot(nome: string, instrucoes: string): Bot {
  const d = abrirBanco();
  let id = slug(nome);
  let n = 2;
  while (d.prepare("SELECT 1 FROM bots WHERE id = ?").get(id)) id = `${slug(nome)}-${n++}`;
  d.prepare("INSERT INTO bots(id, nome, instrucoes) VALUES(?, ?, ?)").run(id, nome, instrucoes);
  return obterBot(id)!;
}

export function atualizarBot(id: string, nome: string, instrucoes: string) {
  abrirBanco().prepare("UPDATE bots SET nome = ?, instrucoes = ? WHERE id = ?").run(nome, instrucoes, id);
}

export function listarBots(): (Bot & { docs: number })[] {
  return abrirBanco()
    .prepare("SELECT b.*, (SELECT count(*) FROM docs WHERE bot_id = b.id) AS docs FROM bots b ORDER BY criado")
    .all() as unknown as (Bot & { docs: number })[];
}

export function obterBot(id: string): Bot | undefined {
  return abrirBanco().prepare("SELECT * FROM bots WHERE id = ?").get(id) as unknown as Bot | undefined;
}

export function listarDocs(botId: string): Doc[] {
  return abrirBanco()
    .prepare(
      "SELECT d.id, d.bot_id, d.nome, d.tipo, d.chars, d.criado, (SELECT count(*) FROM chunks c WHERE c.doc_id = d.id) AS chunks FROM docs d WHERE bot_id = ? ORDER BY d.id"
    )
    .all(botId) as unknown as Doc[];
}

export function apagarDoc(botId: string, docId: number) {
  const d = abrirBanco();
  const ids = d.prepare("SELECT id FROM chunks WHERE doc_id = ? AND bot_id = ?").all(docId, botId) as { id: number }[];
  const bot = obterBot(botId);
  if (bot?.embed_id && ids.length) {
    const dims = Number(d.prepare("SELECT dims FROM embed_dims WHERE embed_id = ?").get(bot.embed_id)?.dims ?? 0);
    if (dims) for (const { id } of ids) d.prepare(`DELETE FROM vec_${dims} WHERE rowid = ?`).run(BigInt(id));
  }
  aoApagarChunks(ids.map((x) => x.id));
  d.prepare("DELETE FROM docs WHERE id = ? AND bot_id = ?").run(docId, botId);
}

// gancho para índices extras (FTS) limparem junto
const ganchosApagar: ((ids: number[]) => void)[] = [];
export function registrarGanchoApagar(fn: (ids: number[]) => void) {
  ganchosApagar.push(fn);
}
function aoApagarChunks(ids: number[]) {
  for (const g of ganchosApagar) g(ids);
}

export function travarEmbedder(botId: string, embedId: string, dims: number) {
  const d = abrirBanco();
  d.exec("CREATE TABLE IF NOT EXISTS embed_dims (embed_id TEXT PRIMARY KEY, dims INTEGER NOT NULL)");
  d.prepare("INSERT OR IGNORE INTO embed_dims VALUES(?, ?)").run(embedId, dims);
  const bot = obterBot(botId);
  if (bot?.embed_id && bot.embed_id !== embedId) {
    throw new Error(
      `Este bot foi indexado com ${bot.embed_id} e agora o provedor é ${embedId}. Vetores de modelos diferentes não se comparam: crie outro bot ou volte o EMBED_PROVIDER.`
    );
  }
  if (!bot?.embed_id) d.prepare("UPDATE bots SET embed_id = ? WHERE id = ?").run(embedId, botId);
}

export function inserirDoc(botId: string, nome: string, tipo: string, texto: string): number {
  const r = abrirBanco()
    .prepare("INSERT INTO docs(bot_id, nome, tipo, chars, texto) VALUES(?, ?, ?, ?, ?)")
    .run(botId, nome, tipo, texto.length, texto);
  return Number(r.lastInsertRowid);
}

export function inserirChunk(botId: string, docId: number, indice: number, texto: string, contexto: string | null): number {
  const r = abrirBanco()
    .prepare("INSERT INTO chunks(doc_id, bot_id, indice, texto, contexto) VALUES(?, ?, ?, ?, ?)")
    .run(docId, botId, indice, texto, contexto);
  return Number(r.lastInsertRowid);
}

export function inserirVetor(dims: number, chunkId: number, botId: string, vetor: number[]) {
  const t = tabelaVetores(dims);
  abrirBanco().prepare(`INSERT INTO ${t}(rowid, bot_id, embedding) VALUES(?, ?, ?)`).run(BigInt(chunkId), botId, f32(vetor));
}

export function buscarVetor(dims: number, botId: string, vetor: number[], k: number): { id: number; distancia: number }[] {
  const t = tabelaVetores(dims);
  const rows = abrirBanco()
    .prepare(`SELECT rowid AS id, distance AS distancia FROM ${t} WHERE embedding MATCH ? AND k = ? AND bot_id = ?`)
    .all(f32(vetor), k, botId) as { id: number; distancia: number }[];
  return rows.map((r) => ({ id: Number(r.id), distancia: r.distancia }));
}

export function obterChunks(ids: number[]): Map<number, ChunkRow> {
  const m = new Map<number, ChunkRow>();
  if (!ids.length) return m;
  const rows = abrirBanco()
    .prepare(
      `SELECT c.id, c.doc_id, d.nome AS doc_nome, c.indice, c.texto, c.contexto FROM chunks c JOIN docs d ON d.id = c.doc_id WHERE c.id IN (${ids.map(() => "?").join(",")})`
    )
    .all(...ids) as unknown as ChunkRow[];
  for (const r of rows) m.set(Number(r.id), r);
  return m;
}
