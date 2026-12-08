import { test } from "node:test";
import assert from "node:assert/strict";
import { sha256, extrairToken, formatoTokenValido, validarMensagens, validarEmbed, custoTokens, criarLeitorUsage } from "../src/lib.js";

const cfg = { modelos: ["claude-haiku-5-5"], tetoReq: 1024 };
const ok = { model: "claude-haiku-5-5", max_tokens: 200, messages: [{ role: "user", content: "oi" }] };

test("sha256 é estável e não devolve o token", async () => {
  const h = await sha256("pda_abc");
  assert.equal(h.length, 64);
  assert.equal(h, await sha256("pda_abc"));
  assert.ok(!h.includes("abc"));
});

test("token vem de x-api-key (SDK Anthropic) ou Bearer", () => {
  assert.equal(extrairToken(new Headers({ "x-api-key": "pda_x" })), "pda_x");
  assert.equal(extrairToken(new Headers({ authorization: "Bearer pda_y" })), "pda_y");
  assert.equal(extrairToken(new Headers({})), "");
});

test("formato de token recusa vazio, undefined e chave da Anthropic", () => {
  assert.equal(formatoTokenValido(""), false);
  assert.equal(formatoTokenValido("undefined"), false);
  assert.equal(formatoTokenValido("sk-ant-api03-xxxxxxxxxxxxxxxxxxxxxxxx"), false);
  assert.equal(formatoTokenValido("pda_" + "a".repeat(32)), true);
});

test("validação: modelo fora da lista, teto por requisição, mensagens vazias", () => {
  assert.equal(validarMensagens(ok, cfg), null);
  assert.match(validarMensagens({ ...ok, model: "claude-opus-5-5" }, cfg), /modelo não permitido/);
  assert.match(validarMensagens({ ...ok, max_tokens: 5000 }, cfg), /teto/);
  assert.match(validarMensagens({ ...ok, messages: [] }, cfg), /vazio/);
  assert.match(validarMensagens({ ...ok, tools: [{ type: "web_search_20260209", name: "web_search" }] }, cfg), /bloqueadas/);
});

test("validação de embed", () => {
  assert.equal(validarEmbed({ textos: ["a"] }), null);
  assert.ok(validarEmbed({ textos: [] }));
  assert.ok(validarEmbed({ textos: ["x".repeat(9000)] }));
});

test("custo pondera leitura de cache a 1/10", () => {
  assert.equal(custoTokens({ input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 50 }), 250);
});

test("leitor SSE soma usage do message_start e message_delta", () => {
  const l = criarLeitorUsage();
  const enc = new TextEncoder();
  l.alimentar(enc.encode('event: message_start\ndata: {"type":"message_start","message":{"usage":{"input_tokens":12,"cache_read_input_tokens":900}}}\n\nevent: message_del'));
  l.alimentar(enc.encode('ta\ndata: {"type":"message_delta","usage":{"output_tokens":34}}\n\n'));
  assert.deepEqual(l.usage, { input_tokens: 12, cache_read_input_tokens: 900, output_tokens: 34 });
});

import { normalizarSseOpenAI } from "../src/lib.js";
test("SSE do Workers AI vira formato OpenAI (todo evento com choices)", async () => {
  let uso;
  const entrada = 'data: {"choices":[{"delta":{"content":"oi"}}]}\n\ndata: {"response":"","usage":{"prompt_tokens":5,"completion_tokens":2}}\n\ndata: [DONE]\n\n';
  const out = await new Response(new Response(entrada).body.pipeThrough(normalizarSseOpenAI((u) => (uso = u)))).text();
  for (const l of out.split("\n").filter((l) => l.startsWith("data:") && !l.includes("[DONE]"))) {
    assert.ok(Array.isArray(JSON.parse(l.slice(5)).choices));
  }
  assert.deepEqual(uso, { prompt_tokens: 5, completion_tokens: 2 });
});
