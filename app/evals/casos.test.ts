import { test, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Casos } from "./schema";

test("evals/casos.json segue o schema e cada trecho esperado existe nos exemplos", () => {
  const casos = Casos.parse(JSON.parse(readFileSync("evals/casos.json", "utf8")));
  const tudo = readdirSync("exemplos").map((f) => readFileSync(`exemplos/${f}`, "utf8")).join("\n");
  for (const c of casos) if (c.relevante) expect(tudo, c.id).toContain(c.relevante);
  expect(new Set(casos.map((c) => c.id)).size).toBe(casos.length);
});
