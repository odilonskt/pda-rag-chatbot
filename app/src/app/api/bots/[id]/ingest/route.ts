// Ingestão com progresso: a resposta é NDJSON, um evento por linha,
// para a tela acender cada etapa (extrair -> chunks -> contextualizar -> embedar -> indexar).
import { extrairArquivo, extrairUrl } from "@/lib/rag/extract";
import { ingerir } from "@/lib/rag/ingest";
import { obterBot } from "@/lib/rag/store";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_BYTES = 10 * 1024 * 1024;
const TIPOS = /\.(pdf|md|markdown|txt)$/i;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!obterBot(id)) return Response.json({ erro: "bot não existe" }, { status: 404 });
  const form = await req.formData();
  const arquivo = form.get("arquivo");
  const url = form.get("url");
  const ctx = form.get("contextual");
  const contextual = ctx === null ? undefined : ctx === "1";

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(ctrl) {
      const enviar = (o: object) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try {
        enviar({ etapa: "extrair", status: "rodando" });
        let fonte;
        if (arquivo instanceof File) {
          if (!TIPOS.test(arquivo.name)) throw new Error("aceito: .pdf, .md, .txt");
          if (arquivo.size > MAX_BYTES) throw new Error("arquivo acima de 10 MB");
          fonte = await extrairArquivo(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()));
        } else if (typeof url === "string" && url.trim()) {
          fonte = await extrairUrl(url.trim());
        } else {
          throw new Error("envie um arquivo ou uma URL");
        }
        const r = await ingerir(id, fonte, { onEvento: enviar, contextual });
        enviar({ fim: true, ...r, nome: fonte.nome });
      } catch (e) {
        enviar({ erro: (e as Error).message });
      } finally {
        ctrl.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson" } });
}
