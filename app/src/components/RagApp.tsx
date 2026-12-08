"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { cn } from "@/lib/utils";

type Bot = { id: string; nome: string; instrucoes: string; embed_id: string | null; docs?: number };
type Doc = { id: number; nome: string; tipo: string; chars: number; chunks: number };
type Evento = { etapa?: string; status?: string; detalhe?: string; ms?: number; erro?: string; fim?: boolean; nome?: string };
type Info = { chat: { provider: string; modelId: string; error?: string }; embeddings: string };

export type Candidato = {
  id: number;
  doc_nome: string;
  indice: number;
  texto: string;
  contexto: string | null;
  bm25?: { rank: number; score: number };
  vetor?: { rank: number; score: number };
  fusao: number;
  noPrompt: number | null; // número da fonte [n] no prompt, ou null se ficou de fora
  suspeito?: string | null;
};
export type Debug = { pergunta: string; modo: string; mitigacao: boolean; candidatos: Candidato[]; ms: number; recursos: string[] };

const ETAPAS = ["extrair", "chunks", "contextualizar", "embedar", "indexar"];
const MODOS = [
  { id: "vetor", rotulo: "Vetor" },
  { id: "bm25", rotulo: "BM25" },
  { id: "hibrido", rotulo: "Híbrido" },
];

export default function RagApp() {
  const [bots, setBots] = useState<Bot[]>([]);
  const [botId, setBotId] = useState<string | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const carregarBots = useCallback(async () => {
    const b: Bot[] = await (await fetch("/api/bots")).json();
    setBots(b);
    setBotId((atual) => atual ?? b[0]?.id ?? null);
  }, []);
  useEffect(() => {
    carregarBots();
    fetch("/api/info").then(async (r) => setInfo(await r.json()));
  }, [carregarBots]);

  return (
    <div className="flex h-screen bg-zinc-950 text-zinc-100">
      <aside className="flex w-60 shrink-0 flex-col border-r border-white/10 bg-zinc-900/60">
        <div className="border-b border-white/10 px-4 py-4">
          <div className="text-sm font-semibold tracking-tight">PDA · Bots com RAG</div>
          {info && (
            <div className="mt-2 space-y-1 font-mono text-[10px] text-zinc-400" data-testid="provedores">
              <div className={info.chat.error ? "text-rose-300" : ""}>chat: {info.chat.provider} · {info.chat.modelId}</div>
              <div>embeddings: {info.embeddings}</div>
            </div>
          )}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {bots.map((b) => (
            <button
              key={b.id}
              onClick={() => setBotId(b.id)}
              className={cn(
                "w-full rounded-md px-3 py-2 text-left text-sm",
                b.id === botId ? "bg-emerald-500/15 text-emerald-200" : "text-zinc-300 hover:bg-white/5"
              )}
            >
              <div className="truncate font-medium">{b.nome}</div>
              <div className="text-[11px] text-zinc-500">{b.docs ?? 0} documento(s)</div>
            </button>
          ))}
        </nav>
        <NovoBot
          onCriado={async (b) => {
            await carregarBots();
            setBotId(b.id);
          }}
        />
      </aside>
      {botId ? <Painel key={botId} botId={botId} onMudou={carregarBots} /> : <div className="m-auto text-zinc-500">Crie um bot para começar.</div>}
    </div>
  );
}

function NovoBot({ onCriado }: { onCriado: (b: Bot) => void }) {
  const [nome, setNome] = useState("");
  return (
    <form
      className="space-y-2 border-t border-white/10 p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!nome.trim()) return;
        const r = await fetch("/api/bots", { method: "POST", body: JSON.stringify({ nome, instrucoes: "" }) });
        if (r.ok) {
          setNome("");
          onCriado(await r.json());
        }
      }}
    >
      <input
        value={nome}
        onChange={(e) => setNome(e.target.value)}
        placeholder="Nome do novo bot"
        aria-label="Nome do novo bot"
        className="w-full rounded-md border border-white/10 bg-zinc-950 px-2 py-1.5 text-sm outline-none focus:border-emerald-400/60"
      />
      <button className="w-full rounded-md bg-emerald-500 px-2 py-1.5 text-sm font-medium text-zinc-950 hover:bg-emerald-400">+ Criar bot</button>
    </form>
  );
}

function Painel({ botId, onMudou }: { botId: string; onMudou: () => void }) {
  const [bot, setBot] = useState<(Bot & { docs: Doc[] }) | null>(null);
  const [aba, setAba] = useState<"chat" | "conhecimento">("conhecimento");
  const recarregar = useCallback(async () => {
    const r = await fetch(`/api/bots/${botId}`);
    if (r.ok) setBot(await r.json());
  }, [botId]);
  useEffect(() => {
    recarregar();
  }, [recarregar]);
  if (!bot) return null;
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-center gap-4 border-b border-white/10 px-5 py-3">
        <h1 className="text-lg font-semibold">{bot.nome}</h1>
        <div className="ml-auto flex rounded-lg bg-white/5 p-1 text-sm">
          {(["conhecimento", "chat"] as const).map((a) => (
            <button key={a} onClick={() => setAba(a)} className={cn("rounded-md px-3 py-1 capitalize", aba === a ? "bg-white/10 text-white" : "text-zinc-400")}>
              {a === "chat" ? "Chat" : "Conhecimento"}
            </button>
          ))}
        </div>
      </header>
      {aba === "conhecimento" ? (
        <Conhecimento
          bot={bot}
          onMudou={async () => {
            await recarregar();
            onMudou();
          }}
        />
      ) : (
        <Chat bot={bot} />
      )}
    </main>
  );
}

function Conhecimento({ bot, onMudou }: { bot: Bot & { docs: Doc[] }; onMudou: () => void }) {
  const [instr, setInstr] = useState(bot.instrucoes);
  const [eventos, setEventos] = useState<Record<string, Evento>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [rodando, setRodando] = useState(false);
  const [url, setUrl] = useState("");
  const [contextual, setContextual] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function enviar(form: FormData) {
    setRodando(true);
    setEventos({});
    setMsg(null);
    form.set("contextual", contextual ? "1" : "0");
    const r = await fetch(`/api/bots/${bot.id}/ingest`, { method: "POST", body: form });
    const leitor = r.body!.getReader();
    const dec = new TextDecoder();
    let resto = "";
    for (;;) {
      const { done, value } = await leitor.read();
      if (done) break;
      resto += dec.decode(value, { stream: true });
      const linhas = resto.split("\n");
      resto = linhas.pop()!;
      for (const l of linhas) {
        if (!l.trim()) continue;
        const ev: Evento = JSON.parse(l);
        if (ev.erro) setMsg(`Erro: ${ev.erro}`);
        else if (ev.fim) setMsg(`"${ev.nome}" indexado.`);
        else if (ev.etapa) setEventos((s) => ({ ...s, [ev.etapa!]: ev }));
      }
    }
    setRodando(false);
    onMudou();
  }

  return (
    <div className="grid flex-1 grid-cols-2 gap-6 overflow-y-auto p-6">
      <section className="space-y-4">
        <div>
          <label className="text-xs uppercase tracking-wider text-zinc-500" htmlFor="instr">Instruções do bot</label>
          <textarea
            id="instr"
            value={instr}
            onChange={(e) => setInstr(e.target.value)}
            rows={5}
            placeholder="Ex.: Você é o atendente da Loja X. Responda curto e cordial."
            className="mt-1 w-full rounded-md border border-white/10 bg-zinc-900 p-3 text-sm outline-none focus:border-emerald-400/60"
          />
          <button
            onClick={async () => {
              await fetch(`/api/bots/${bot.id}`, { method: "PATCH", body: JSON.stringify({ nome: bot.nome, instrucoes: instr }) });
              onMudou();
            }}
            className="mt-1 rounded-md bg-white/10 px-3 py-1 text-sm hover:bg-white/15"
          >
            Salvar instruções
          </button>
        </div>
        <div className="rounded-lg border border-dashed border-white/15 p-4">
          <div className="flex items-center text-xs uppercase tracking-wider text-zinc-500">
            Adicionar à base de conhecimento
            <label className="ml-auto flex items-center gap-1.5 normal-case tracking-normal text-zinc-300">
              <input type="checkbox" checked={contextual} onChange={(e) => setContextual(e.target.checked)} aria-label="Contextual retrieval" />
              contextual retrieval
            </label>
          </div>
          <div className="mt-3 flex gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.md,.markdown,.txt"
              aria-label="Arquivo"
              disabled={rodando}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const fd = new FormData();
                fd.set("arquivo", f);
                enviar(fd);
                e.target.value = "";
              }}
              className="text-sm file:mr-3 file:rounded-md file:border-0 file:bg-emerald-500 file:px-3 file:py-1.5 file:text-zinc-950"
            />
          </div>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!url.trim()) return;
              const fd = new FormData();
              fd.set("url", url);
              enviar(fd);
            }}
          >
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… (página pública)" aria-label="URL" className="flex-1 rounded-md border border-white/10 bg-zinc-900 px-2 py-1.5 text-sm" />
            <button disabled={rodando} className="rounded-md bg-white/10 px-3 text-sm hover:bg-white/15">Ler URL</button>
          </form>
          <ol className="mt-4 space-y-2" data-testid="etapas">
            {ETAPAS.map((e, i) => {
              const ev = eventos[e];
              const st = ev?.status;
              return (
                <li key={e} className="flex items-start gap-3 text-sm">
                  <span
                    className={cn(
                      "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold",
                      st === "ok" && "bg-emerald-500 text-zinc-950",
                      st === "rodando" && "animate-pulse bg-amber-400 text-zinc-950",
                      st === "pulado" && "bg-zinc-700 text-zinc-300",
                      !st && "bg-white/5 text-zinc-500"
                    )}
                  >
                    {st === "ok" ? "✓" : i + 1}
                  </span>
                  <div>
                    <div className={cn("font-medium", !st && "text-zinc-500")}>{e}</div>
                    {ev?.detalhe && (
                      <div className="font-mono text-[11px] text-zinc-400">
                        {ev.detalhe}
                        {ev.ms != null && st !== "pulado" ? ` · ${ev.ms} ms` : ""}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {msg && <div className={cn("mt-3 text-sm", msg.startsWith("Erro") ? "text-rose-300" : "text-emerald-300")}>{msg}</div>}
        </div>
      </section>
      <section>
        <div className="text-xs uppercase tracking-wider text-zinc-500">Documentos ({bot.docs.length})</div>
        <ul className="mt-2 divide-y divide-white/5 rounded-lg border border-white/10" data-testid="docs">
          {bot.docs.length === 0 && <li className="p-4 text-sm text-zinc-500">Nenhum documento ainda.</li>}
          {bot.docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 p-3 text-sm">
              <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase">{d.tipo}</span>
              <span className="flex-1 truncate">{d.nome}</span>
              <span className="font-mono text-[11px] text-zinc-500">{d.chunks} chunks</span>
              <button
                onClick={async () => {
                  await fetch(`/api/bots/${bot.id}/docs/${d.id}`, { method: "DELETE" });
                  onMudou();
                }}
                className="text-zinc-500 hover:text-rose-300"
                aria-label={`Remover ${d.nome}`}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
        {bot.embed_id && <div className="mt-2 font-mono text-[11px] text-zinc-500">vetores: {bot.embed_id}</div>}
      </section>
    </div>
  );
}

function textoDe(m: UIMessage) {
  return m.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}
function debugDe(m: UIMessage): Debug | null {
  const p = m.parts.find((x) => x.type === "data-debug") as { data: Debug } | undefined;
  return p?.data ?? null;
}

// Troca [1], [2] por botões que destacam a fonte no painel
function comCitacoes(texto: string) {
  return texto.replace(/\[(\d{1,2})\]/g, (_, n) => `[\\[${n}\\]](#fonte-${n})`);
}

function Chat({ bot }: { bot: Bot & { docs: Doc[] } }) {
  const [input, setInput] = useState("");
  const [modo, setModo] = useState("hibrido");
  const [mitigacao, setMitigacao] = useState(true);
  const [destaque, setDestaque] = useState<number | null>(null);
  const [selecionada, setSelecionada] = useState<string | null>(null);
  const { messages, sendMessage, status, error } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
  const fim = useRef<HTMLDivElement>(null);
  useEffect(() => {
    fim.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const ultimaAssistente = [...messages].reverse().find((m) => m.role === "assistant");
  const msgDebug = messages.find((m) => m.id === selecionada) ?? ultimaAssistente;
  const debug = msgDebug ? debugDe(msgDebug) : null;

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col border-r border-white/10">
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-2 text-xs">
          <span className="text-zinc-500">Busca:</span>
          {MODOS.map((m) => (
            <button key={m.id} onClick={() => setModo(m.id)} className={cn("rounded-full px-2.5 py-0.5", modo === m.id ? "bg-emerald-500 text-zinc-950" : "bg-white/5 text-zinc-300")}>
              {m.rotulo}
            </button>
          ))}
          <label className="ml-auto flex items-center gap-1.5 text-zinc-400">
            <input type="checkbox" checked={mitigacao} onChange={(e) => setMitigacao(e.target.checked)} aria-label="Mitigação de injeção" />
            mitigação de injeção
          </label>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-5" data-testid="mensagens">
          {messages.length === 0 && (
            <div className="mt-10 text-center text-sm text-zinc-500">
              Pergunte algo sobre os {bot.docs.length} documento(s) de <b>{bot.nome}</b>.
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
              <div
                onClick={() => m.role === "assistant" && setSelecionada(m.id)}
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm",
                  m.role === "user" ? "bg-emerald-500 text-zinc-950" : "cursor-pointer bg-zinc-800 text-zinc-100",
                  m.id === msgDebug?.id && m.role === "assistant" && "ring-1 ring-emerald-400/40"
                )}
              >
                {m.role === "user" ? (
                  textoDe(m)
                ) : (
                  <div className="prose prose-invert prose-sm max-w-none" data-testid="resposta">
                    <ReactMarkdown
                      components={{
                        a: ({ href, children }) => {
                          const n = href?.match(/^#fonte-(\d+)$/)?.[1];
                          if (!n) return <a href={href}>{children}</a>;
                          return (
                            <button
                              data-testid="citacao"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelecionada(m.id);
                                setDestaque(Number(n));
                                document.getElementById(`fonte-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                              }}
                              className="mx-0.5 rounded bg-emerald-400/20 px-1 font-mono text-[11px] text-emerald-200 no-underline hover:bg-emerald-400/40"
                            >
                              {n}
                            </button>
                          );
                        },
                      }}
                    >
                      {comCitacoes(textoDe(m))}
                    </ReactMarkdown>
                  </div>
                )}
              </div>
            </div>
          ))}
          {status === "submitted" && <div className="text-xs text-zinc-500">buscando trechos…</div>}
          {error && <div className="text-sm text-rose-300">{error.message}</div>}
          <div ref={fim} />
        </div>
        <form
          className="flex gap-2 border-t border-white/10 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!input.trim() || status === "streaming" || status === "submitted") return;
            setSelecionada(null);
            setDestaque(null);
            sendMessage({ text: input }, { body: { botId: bot.id, modo, mitigacao } });
            setInput("");
          }}
        >
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Escreva sua pergunta…" aria-label="Pergunta" className="flex-1 rounded-lg border border-white/10 bg-zinc-900 px-3 py-2 text-sm outline-none focus:border-emerald-400/60" />
          <button className="rounded-lg bg-emerald-500 px-4 text-sm font-medium text-zinc-950">Enviar</button>
        </form>
      </div>
      <PainelDebug debug={debug} destaque={destaque} />
    </div>
  );
}

function PainelDebug({ debug, destaque }: { debug: Debug | null; destaque: number | null }) {
  return (
    <aside className="flex w-[46%] min-w-[380px] flex-col bg-zinc-900/40" data-testid="debug">
      <div className="border-b border-white/10 px-4 py-2.5 text-xs uppercase tracking-wider text-zinc-500">
        Depuração da recuperação
        {debug && (
          <span className="ml-2 normal-case tracking-normal text-zinc-400">
            · modo <b className="text-zinc-200">{debug.modo}</b> · {debug.candidatos.length} candidatos · {debug.ms} ms
          </span>
        )}
      </div>
      {!debug ? (
        <div className="p-4 text-sm text-zinc-500">Mande uma pergunta para ver os trechos recuperados, os scores e o que entrou no prompt.</div>
      ) : (
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          {debug.candidatos.map((c) => (
            <div
              key={c.id}
              id={c.noPrompt ? `fonte-${c.noPrompt}` : undefined}
              data-testid="candidato"
              className={cn(
                "rounded-lg border p-3 text-xs transition",
                c.noPrompt ? "border-emerald-400/30 bg-emerald-500/[0.04]" : "border-white/5 opacity-60",
                destaque != null && c.noPrompt === destaque && "border-emerald-300 bg-emerald-400/15 ring-2 ring-emerald-300/60",
                c.suspeito && "border-rose-400/50"
              )}
            >
              <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                {c.noPrompt ? <span className="rounded bg-emerald-500 px-1.5 py-0.5 font-bold text-zinc-950">[{c.noPrompt}] no prompt</span> : <span className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-400">fora do prompt</span>}
                <span className="text-zinc-300">{c.doc_nome} · #{c.indice}</span>
                <span className="ml-auto flex gap-2 text-zinc-400">
                  <Score nome="BM25" s={c.bm25} />
                  <Score nome="vetor" s={c.vetor} />
                  <span className="text-zinc-200">fusão {c.fusao.toFixed(4)}</span>
                </span>
              </div>
              {c.suspeito && <div className="mt-1.5 rounded bg-rose-500/15 px-2 py-1 text-rose-200">⚠ possível injeção: {c.suspeito}</div>}
              {c.contexto && <div className="mt-1.5 border-l-2 border-sky-400/50 pl-2 italic text-sky-200/80">{c.contexto}</div>}
              <div className="mt-1.5 line-clamp-5 whitespace-pre-wrap text-zinc-300">{c.texto}</div>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}

function Score({ nome, s }: { nome: string; s?: { rank: number; score: number } }) {
  if (!s) return <span className="text-zinc-600">{nome} –</span>;
  return (
    <span>
      {nome} #{s.rank} <span className="text-zinc-500">({s.score.toFixed(3)})</span>
    </span>
  );
}
