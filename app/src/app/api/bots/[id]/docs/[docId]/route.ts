import { apagarDoc, obterBot } from "@/lib/rag/store";
import "@/lib/rag/bm25"; // registra o gancho que limpa o índice BM25 junto

export const runtime = "nodejs";

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  const n = Number(docId);
  if (!Number.isInteger(n) || n < 1) return Response.json({ erro: "docId inválido" }, { status: 400 });
  if (!obterBot(id)) return Response.json({ erro: "bot não existe" }, { status: 404 });
  apagarDoc(id, n);
  return Response.json({ ok: true });
}
