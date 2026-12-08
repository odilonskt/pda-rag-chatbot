import { atualizarBot, listarDocs, obterBot } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bot = obterBot(id);
  if (!bot) return Response.json({ erro: "bot não existe" }, { status: 404 });
  return Response.json({ ...bot, docs: listarDocs(id) });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const corpo = await req.json().catch(() => ({}));
  if (!obterBot(id)) return Response.json({ erro: "bot não existe" }, { status: 404 });
  const nome = String(corpo.nome ?? "").trim();
  if (!nome || nome.length > 60) return Response.json({ erro: "nome de 1 a 60 caracteres" }, { status: 400 });
  atualizarBot(id, nome, String(corpo.instrucoes ?? "").slice(0, 4000));
  return Response.json(obterBot(id));
}
