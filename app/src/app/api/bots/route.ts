import { criarBot, listarBots } from "@/lib/rag/store";

export const runtime = "nodejs";

export async function GET() {
  return Response.json(listarBots());
}

export async function POST(req: Request) {
  const corpo = await req.json().catch(() => ({}));
  const nome = String(corpo.nome ?? "").trim();
  if (!nome || nome.length > 60) return Response.json({ erro: "nome de 1 a 60 caracteres" }, { status: 400 });
  return Response.json(criarBot(nome, String(corpo.instrucoes ?? "").slice(0, 4000)), { status: 201 });
}
