import { describe, test, expect } from "vitest";
import { resolveProvider } from "../provider";

describe("resolveProvider", () => {
  test("sem nada configurado, cai no mock", () => {
    expect(resolveProvider({})).toBe("mock");
  });
  test("com o proxy da turma, o padrão é anthropic", () => {
    expect(resolveProvider({ PDA_PROXY_URL: "https://x", PDA_TOKEN: "pda_x" })).toBe("anthropic");
  });
  test("workers-ai exige o proxy", () => {
    expect(() => resolveProvider({ AI_PROVIDER: "workers-ai" })).toThrow(/PDA_PROXY_URL/);
    expect(resolveProvider({ AI_PROVIDER: "workers-ai", PDA_PROXY_URL: "https://x", PDA_TOKEN: "t" })).toBe("workers-ai");
  });
  test("AI_PROVIDER=mock vence chaves", () => {
    expect(resolveProvider({ AI_PROVIDER: "mock", ANTHROPIC_API_KEY: "a" })).toBe("mock");
  });
  test("erro claro quando falta a chave do provedor escolhido", () => {
    expect(() => resolveProvider({ AI_PROVIDER: "google" })).toThrow(/GOOGLE_GENERATIVE_AI_API_KEY/);
    expect(() => resolveProvider({ AI_PROVIDER: "openai" })).toThrow(/não é suportado/);
  });
});
