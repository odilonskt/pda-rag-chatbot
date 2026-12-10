// Embeddings: um provedor separado do chat, trocável por EMBED_PROVIDER.
//
//   workers-ai  (padrão)  @cf/baai/bge-m3, 1024 dims. Pelo proxy da turma (PDA_PROXY_URL + PDA_TOKEN)
//                         ou direto na sua conta Cloudflare (CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN)
//   voyage                voyage-4-lite, 1024 dims (VOYAGE_API_KEY; 200M tokens grátis por modelo)
//   local                 transformers.js no seu computador (npm i @huggingface/transformers)
//   mock                  vetor determinístico por hash de trigramas: testes e demo sem chave
//
// Trocar de provedor muda o espaço vetorial: reindexe os documentos.

export interface Embedder {
  id: string; // vai para o banco: não dá para misturar vetores de provedores diferentes
  dims: number;
  embed(textos: string[], tipo: "documento" | "consulta"): Promise<number[][]>;
}

const LOTE = 50;

// 429 (limite por minuto do proxy ou do provedor): espera e tenta de novo, até 3 vezes
async function comRetry<T>(fn: () => Promise<T>, tentativas = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= tentativas || !/ 429/.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
    }
  }
}

async function emLotes(textos: string[], fn: (lote: string[]) => Promise<number[][]>) {
  const out: number[][] = [];
  for (let i = 0; i < textos.length; i += LOTE) out.push(...(await comRetry(() => fn(textos.slice(i, i + LOTE)))));
  return out;
}

export function mockEmbedder(dims = 256): Embedder {
  return {
    id: `mock-${dims}`,
    dims,
    async embed(textos) {
      return textos.map((t) => {
        const v = new Array(dims).fill(0);
        const norm = ` ${t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")} `;
        for (let i = 0; i < norm.length - 2; i++) {
          let h = 2166136261;
          for (let j = i; j < i + 3; j++) h = Math.imul(h ^ norm.charCodeAt(j), 16777619);
          v[Math.abs(h) % dims] += 1;
        }
        const n = Math.hypot(...v) || 1;
        return v.map((x) => x / n);
      });
    },
  };
}

function workersAiEmbedder(env: NodeJS.ProcessEnv): Embedder {
  const modelo = "@cf/baai/bge-m3";
  const proxy = env.PDA_PROXY_URL?.replace(/\/$/, "");
  return {
    id: `workers-ai:${modelo}`,
    dims: 1024,
    async embed(textos) {
      return emLotes(textos, async (lote) => {
        if (temProxy(env)) {
          const r = await fetch(`${proxy}/v1/embed`, {
            method: "POST",
            headers: { authorization: `Bearer ${env.PDA_TOKEN}`, "content-type": "application/json" },
            body: JSON.stringify({ textos: lote }),
          });
          const j = await lerJson(r);
          if (!r.ok) throw new Error(`proxy /v1/embed ${r.status}: ${j?.error?.message ?? ""}`);
          return j.vetores;
        }
        const r = await fetch(
          `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${modelo}`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "content-type": "application/json" },
            body: JSON.stringify({ text: lote }),
          }
        );
        const j = await lerJson(r);
        if (!r.ok || !j.success) throw new Error(`Workers AI ${r.status}: ${JSON.stringify(j.errors ?? j).slice(0, 200)}`);
        return j.result.data;
      });
    },
  };
}

function voyageEmbedder(env: NodeJS.ProcessEnv): Embedder {
  const modelo = env.VOYAGE_MODEL || "voyage-4-lite";
  return {
    id: `voyage:${modelo}`,
    dims: 1024,
    async embed(textos, tipo) {
      return emLotes(textos, async (lote) => {
        const r = await fetch("https://api.voyageai.com/v1/embeddings", {
          method: "POST",
          headers: { authorization: `Bearer ${env.VOYAGE_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ input: lote, model: modelo, input_type: tipo === "consulta" ? "query" : "document" }),
        });
        const j = await lerJson(r);
        if (!r.ok) throw new Error(`Voyage ${r.status}: ${JSON.stringify(j).slice(0, 200)}`);
        return j.data.map((d: { embedding: number[] }) => d.embedding);
      });
    },
  };
}

function localEmbedder(): Embedder {
  // multilingual-e5-small: 384 dims, roda na CPU. Prefixos "query:"/"passage:" são do E5.
  const modelo = "Xenova/multilingual-e5-small";
  let pipe: ((t: string[], o: object) => Promise<{ tolist(): number[][] }>) | null = null;
  return {
    id: `local:${modelo}`,
    dims: 384,
    async embed(textos, tipo) {
      if (!pipe) {
        const nome = "@huggingface/transformers";
        const { pipeline } = await import(/* webpackIgnore: true */ nome);
        pipe = await pipeline("feature-extraction", modelo, { dtype: "q8" });
      }
      const pref = tipo === "consulta" ? "query: " : "passage: ";
      const out = await pipe!(textos.map((t) => pref + t), { pooling: "mean", normalize: true });
      return out.tolist();
    },
  };
}

const temProxy = (env: NodeJS.ProcessEnv) => Boolean(env.PDA_PROXY_URL && env.PDA_TOKEN);
const temCloudflare = (env: NodeJS.ProcessEnv) => Boolean(env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN);

// Resposta de erro nem sempre é JSON (ex.: 502 em HTML): não deixa o JSON.parse esconder o status.
async function lerJson(r: Response) {
  const txt = await r.text();
  try {
    return JSON.parse(txt);
  } catch {
    return { error: { message: txt.slice(0, 200) } };
  }
}

export function resolverEmbedProvider(env: NodeJS.ProcessEnv = process.env): string {
  const pedido = env.EMBED_PROVIDER?.trim().toLowerCase();
  if (pedido) return pedido;
  if (temProxy(env) || temCloudflare(env)) return "workers-ai";
  return "mock";
}

export function getEmbedder(env: NodeJS.ProcessEnv = process.env): Embedder {
  const p = resolverEmbedProvider(env);
  switch (p) {
    case "workers-ai":
      if (!temProxy(env) && !temCloudflare(env)) {
        throw new Error("EMBED_PROVIDER=workers-ai precisa de PDA_PROXY_URL + PDA_TOKEN (ou CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN)");
      }
      return workersAiEmbedder(env);
    case "voyage":
      if (!env.VOYAGE_API_KEY) throw new Error("EMBED_PROVIDER=voyage precisa de VOYAGE_API_KEY");
      return voyageEmbedder(env);
    case "local":
      return localEmbedder();
    case "mock":
      return mockEmbedder();
    default:
      throw new Error(`EMBED_PROVIDER="${p}" desconhecido. Use workers-ai, voyage, local ou mock.`);
  }
}
