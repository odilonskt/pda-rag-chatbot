// Ponto único de escolha do modelo de chat (AI SDK). Trocar de provedor = mudar o .env.
//
//   AI_PROVIDER = anthropic | workers-ai | google | groq | mock
//   AI_MODEL    = (opcional) sobrescreve o modelo padrão
//
// anthropic   direto (ANTHROPIC_API_KEY) ou por um proxy (PDA_PROXY_URL + PDA_TOKEN)
// workers-ai  Gemma 4 grátis no Workers AI, pelo mesmo proxy (formato OpenAI)
// google      Google AI Studio (GOOGLE_GENERATIVE_AI_API_KEY, free tier)
// groq        Groq (GROQ_API_KEY, free tier)
// mock        sem chave: responde citando o primeiro trecho recuperado
import type { LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { MockLanguageModel } from "./mock-model";
import { createDebugFetch, isAIDebug } from "./debug-fetch";

export const PROVIDERS = ["anthropic", "workers-ai", "google", "groq"] as const;
export type ProviderId = (typeof PROVIDERS)[number] | "mock";

export const DEFAULT_MODELS: Record<ProviderId, string> = {
  anthropic: "claude-haiku-5-5",
  "workers-ai": "@cf/google/gemma-4-26b-a4b-it",
  google: "gemini-flash-latest",
  groq: "openai/gpt-oss-120b",
  mock: "mock-rag",
};

type Env = Record<string, string | undefined>;
const temProxy = (env: Env) => Boolean(env.PDA_PROXY_URL?.trim() && env.PDA_TOKEN?.trim());

function credencialOk(p: Exclude<ProviderId, "mock">, env: Env): string | null {
  switch (p) {
    case "anthropic":
      return temProxy(env) || env.ANTHROPIC_API_KEY ? null : "anthropic precisa de ANTHROPIC_API_KEY (ou PDA_PROXY_URL + PDA_TOKEN)";
    case "workers-ai":
      return temProxy(env) ? null : "workers-ai precisa de PDA_PROXY_URL + PDA_TOKEN";
    case "google":
      return env.GOOGLE_GENERATIVE_AI_API_KEY ? null : "google precisa de GOOGLE_GENERATIVE_AI_API_KEY";
    case "groq":
      return env.GROQ_API_KEY ? null : "groq precisa de GROQ_API_KEY";
  }
}

export function resolveProvider(env: Env = process.env): ProviderId {
  const pedido = env.AI_PROVIDER?.trim().toLowerCase();
  if (pedido) {
    if (pedido === "mock") return "mock";
    if (!(PROVIDERS as readonly string[]).includes(pedido)) {
      throw new Error(`AI_PROVIDER="${pedido}" não é suportado. Use: ${PROVIDERS.join(", ")} ou mock.`);
    }
    const erro = credencialOk(pedido as Exclude<ProviderId, "mock">, env);
    if (erro) throw new Error(erro);
    return pedido as ProviderId;
  }
  return PROVIDERS.find((p) => !credencialOk(p, env)) ?? "mock";
}

export function buildModel(provider: ProviderId, modelId: string, env: Env = process.env): LanguageModel {
  const fetch = isAIDebug() && provider !== "mock" ? createDebugFetch(provider) : undefined;
  const proxy = env.PDA_PROXY_URL?.replace(/\/$/, "");
  switch (provider) {
    case "anthropic":
      // Chave própria tem prioridade; o proxy só entra quando não há chave.
      return env.ANTHROPIC_API_KEY || !temProxy(env)
        ? createAnthropic({ apiKey: env.ANTHROPIC_API_KEY, fetch })(modelId)
        : createAnthropic({ baseURL: `${proxy}/v1`, apiKey: env.PDA_TOKEN, fetch })(modelId);
    case "workers-ai":
      return createOpenAICompatible({ name: "workers-ai", baseURL: `${proxy}/v1`, apiKey: env.PDA_TOKEN, fetch }).chatModel(modelId);
    case "google":
      return createGoogle({ fetch })(modelId);
    case "groq":
      return createGroq({ fetch })(modelId);
    case "mock":
      return new MockLanguageModel(modelId);
  }
}

export interface ModelConfig {
  provider: ProviderId;
  modelId: string;
  model: LanguageModel;
}

const modeloEscolhido = (provider: ProviderId, env: Env) => env.AI_MODEL?.trim() || DEFAULT_MODELS[provider];

export function getModelConfig(env: Env = process.env): ModelConfig {
  const provider = resolveProvider(env);
  const modelId = modeloEscolhido(provider, env);
  return { provider, modelId, model: buildModel(provider, modelId, env) };
}

export interface ActiveModelInfo {
  provider: ProviderId;
  modelId: string;
  error?: string;
}

export function getActiveModelInfo(env: Env = process.env): ActiveModelInfo {
  try {
    const provider = resolveProvider(env);
    return { provider, modelId: modeloEscolhido(provider, env) };
  } catch (error) {
    return { provider: (env.AI_PROVIDER?.trim().toLowerCase() || "mock") as ProviderId, modelId: "não configurado", error: (error as Error).message };
  }
}
