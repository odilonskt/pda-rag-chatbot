import { apagarDoc } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params;
  apagarDoc(id, Number(docId));
  return Response.json({ ok: true });
}
