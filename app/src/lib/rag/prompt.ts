// Monta o prompt do bot com os trechos recuperados.
import type { Bot } from "./store";
import type { Resultado } from "./search";

export function montarSistema(bot: Bot, trechos: Resultado[]): string {
  const contexto = trechos.map((t, i) => `<fonte id="${i + 1}" doc="${t.doc_nome}">\n${t.texto}\n</fonte>`).join("\n\n");
  return `${bot.instrucoes || "Você é um assistente prestativo."}

Responda usando o contexto abaixo. Se a resposta não estiver no contexto, diga que não encontrou.

${contexto}`;
}
