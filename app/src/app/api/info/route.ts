import { getActiveModelInfo } from "@/lib/provider";
import { resolverEmbedProvider } from "@/lib/rag/embeddings";

export const runtime = "nodejs";

export async function GET() {
  return Response.json({ chat: getActiveModelInfo(), embeddings: resolverEmbedProvider() });
}
