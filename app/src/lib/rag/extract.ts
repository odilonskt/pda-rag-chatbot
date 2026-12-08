// Etapa "extrair": PDF, markdown, texto ou URL viram texto puro.
import { extractText, getDocumentProxy } from "unpdf";

export type Fonte = { tipo: "pdf" | "md" | "txt" | "url"; nome: string; texto: string };

export async function extrairArquivo(nome: string, bytes: Uint8Array): Promise<Fonte> {
  const lower = nome.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: false });
    const paginas = Array.isArray(text) ? text : [text];
    return { tipo: "pdf", nome, texto: paginas.map((t) => t.trim()).join("\n\n") };
  }
  const texto = new TextDecoder().decode(bytes);
  return { tipo: lower.endsWith(".md") || lower.endsWith(".markdown") ? "md" : "txt", nome, texto };
}

export function htmlParaTexto(html: string): string {
  return html
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article|br)>/gi, "\n\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*(\n\s*)+/g, "\n\n")
    .trim();
}

// Só http(s) e nada de rede interna: a URL vem do usuário (SSRF).
export function validarUrl(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "URL inválida";
  }
  if (!/^https?:$/.test(u.protocol)) return "só http(s)";
  if (/^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[(::1|f[cd]|fe80))/.test(u.hostname)) return "endereço interno bloqueado";
  return null;
}

export async function extrairUrl(url: string): Promise<Fonte> {
  const erro = validarUrl(url);
  if (erro) throw new Error(erro);
  const r = await fetch(url, { headers: { "user-agent": "pda-rag-chatbot/1.0" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`a URL respondeu ${r.status}`);
  const html = (await r.text()).slice(0, 2_000_000);
  const titulo = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim();
  return { tipo: "url", nome: titulo || url, texto: htmlParaTexto(html) };
}
