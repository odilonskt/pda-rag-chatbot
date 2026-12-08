"use client";
// Chat enxuto para o widget embutível. Usa a mesma rota /api/chat do app (busca híbrida + mitigação ligada).
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useState } from "react";

export function WidgetChat({ botId, nome }: { botId: string; nome: string }) {
  const [input, setInput] = useState("");
  const { messages, sendMessage, status, error } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
  const ocupado = status === "submitted" || status === "streaming";

  function enviar(e: React.FormEvent) {
    e.preventDefault();
    const texto = input.trim();
    if (!texto || ocupado) return;
    sendMessage({ text: texto }, { body: { botId, modo: "hibrido", mitigacao: true } });
    setInput("");
  }

  return (
    <div className="flex h-screen flex-col bg-zinc-950 text-sm text-zinc-100">
      <header className="border-b border-white/10 px-4 py-3 font-medium">{nome}</header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" data-testid="widget-mensagens">
        {messages.length === 0 && <p className="text-zinc-500">Olá! Como posso ajudar?</p>}
        {messages.map((m) => (
          <div key={m.id} className={m.role === "user" ? "ml-8 rounded-lg bg-emerald-600/30 p-2" : "mr-8 rounded-lg bg-white/5 p-2"}>
            {m.parts.map((p, i) => (p.type === "text" ? <span key={i} className="whitespace-pre-wrap">{p.text}</span> : null))}
          </div>
        ))}
        {error && <p className="text-red-400">{error.message}</p>}
      </div>
      <form onSubmit={enviar} className="flex gap-2 border-t border-white/10 p-3">
        <input value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} placeholder="Escreva sua pergunta" aria-label="Pergunta" className="flex-1 rounded-md bg-white/5 px-3 py-2 outline-none" />
        <button type="submit" disabled={ocupado} className="rounded-md bg-emerald-500 px-3 py-2 font-medium text-zinc-950 disabled:opacity-50">Enviar</button>
      </form>
    </div>
  );
}
