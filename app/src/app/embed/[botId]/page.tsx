// Página que o widget carrega dentro de um <iframe>. Só o chat: sem painel de depuração nem upload.
import { notFound } from "next/navigation";
import { obterBot } from "@/lib/rag/store";
import { WidgetChat } from "@/components/widget/WidgetChat";

export const dynamic = "force-dynamic";

export default async function EmbedPage({ params }: { params: Promise<{ botId: string }> }) {
  const { botId } = await params;
  const bot = obterBot(botId);
  if (!bot) notFound();
  return <WidgetChat botId={bot.id} nome={bot.nome} />;
}
