// Proxy da turma: a chave da Anthropic fica aqui (secret), o aluno só tem um token pessoal.
// Mesmo padrão das cinco camadas da semana 13: acesso, entrada, custo, falha, rastro.
import { DurableObject } from "cloudflare:workers";
import {
	sha256,
	extrairToken,
	formatoTokenValido,
	validarMensagens,
	validarEmbed,
	custoTokens,
	criarLeitorUsage,
	hojeUTC,
	normalizarSseOpenAI,
} from "./lib.js";

const MODELO_EMBED = "@cf/baai/bge-m3";
const MODELO_CHAT_GRATIS = "@cf/google/gemma-4-26b-a4b-it";

function log(dados) {
	console.log(JSON.stringify({ quando: new Date().toISOString(), ...dados }));
}

function erro(status, msg, reqId) {
	// formato parecido com o da Anthropic, para o SDK mostrar a mensagem
	return Response.json({ type: "error", error: { type: "proxy_error", message: msg }, reqId }, { status });
}

// Um Durable Object por aluno: contador diário de tokens e rate limit por minuto.
// (KV no plano Free só aceita 1000 escritas/dia: não serve para contador.)
export class Cota extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS uso (dia TEXT PRIMARY KEY, tokens INTEGER NOT NULL DEFAULT 0, reqs INTEGER NOT NULL DEFAULT 0);
			CREATE TABLE IF NOT EXISTS minuto (min INTEGER PRIMARY KEY, n INTEGER NOT NULL)`);
	}
	verificar(tetoDia, rpm) {
		const sql = this.ctx.storage.sql;
		const min = Math.floor(Date.now() / 60000);
		sql.exec("DELETE FROM minuto WHERE min < ?", min - 1);
		const n = sql.exec("SELECT n FROM minuto WHERE min = ?", min).toArray()[0]?.n ?? 0;
		if (n >= rpm) return { ok: false, status: 429, motivo: `limite de ${rpm} requisições por minuto` };
		sql.exec("INSERT INTO minuto(min, n) VALUES(?, 1) ON CONFLICT(min) DO UPDATE SET n = n + 1", min);
		const dia = hojeUTC();
		const usado = sql.exec("SELECT tokens FROM uso WHERE dia = ?", dia).toArray()[0]?.tokens ?? 0;
		if (usado >= tetoDia) return { ok: false, status: 429, motivo: `teto diário de ${tetoDia} tokens atingido (zera 00:00 UTC)`, usado };
		return { ok: true, usado };
	}
	registrar(tokens) {
		const dia = hojeUTC();
		this.ctx.storage.sql.exec(
			"INSERT INTO uso(dia, tokens, reqs) VALUES(?, ?, 1) ON CONFLICT(dia) DO UPDATE SET tokens = tokens + excluded.tokens, reqs = reqs + 1",
			dia,
			tokens,
		);
	}
	resumo() {
		return this.ctx.storage.sql.exec("SELECT dia, tokens, reqs FROM uso WHERE dia = ?", hojeUTC()).toArray()[0] ?? { dia: hojeUTC(), tokens: 0, reqs: 0 };
	}
}

export default {
	async fetch(req, env, ctx) {
		const reqId = crypto.randomUUID().slice(0, 8);
		const url = new URL(req.url);
		const cfg = {
			modelos: (env.MODELOS_PERMITIDOS || "").split(",").map((s) => s.trim()).filter(Boolean),
			tetoReq: Number(env.TETO_TOKENS_REQ || 1024),
			tetoDia: Number(env.TETO_TOKENS_DIA || 200000),
			rpm: Number(env.REQS_POR_MINUTO || 20),
			maxBytes: Number(env.MAX_BYTES || 200000),
		};

		if (req.method === "GET" && url.pathname === "/saude") {
			return Response.json({ ok: true, anthropic: Boolean(env.ANTHROPIC_API_KEY), modelos: cfg.modelos, tetoReq: cfg.tetoReq, tetoDia: cfg.tetoDia });
		}

		// 1. ACESSO: token pessoal; o proxy guarda só o hash (KV), nunca o token.
		const token = extrairToken(req.headers);
		if (!formatoTokenValido(token)) {
			log({ reqId, evento: "nao_autorizado", motivo: "formato" });
			return erro(401, "token ausente ou inválido", reqId);
		}
		const aluno = await env.TOKENS.get(await sha256(token));
		if (!aluno) {
			log({ reqId, evento: "nao_autorizado", motivo: "desconhecido" });
			return erro(401, "token ausente ou inválido", reqId);
		}
		const cota = env.COTA.get(env.COTA.idFromName(aluno));

		if (req.method === "GET" && url.pathname === "/v1/uso") {
			return Response.json({ aluno, ...(await cota.resumo()), tetoDia: cfg.tetoDia });
		}
		if (req.method !== "POST") return erro(405, "use POST", reqId);

		// 2. ENTRADA: tamanho antes de tudo
		const bruto = await req.text();
		if (bruto.length > cfg.maxBytes) {
			log({ reqId, aluno, evento: "entrada_grande", bytes: bruto.length });
			return erro(413, `corpo acima de ${cfg.maxBytes} bytes`, reqId);
		}
		let corpo;
		try {
			corpo = JSON.parse(bruto);
		} catch {
			return erro(400, "corpo precisa ser JSON", reqId);
		}

		// 3. CUSTO: rate limit + teto diário (antes de chamar qualquer modelo)
		const v = await cota.verificar(cfg.tetoDia, cfg.rpm);
		if (!v.ok) {
			log({ reqId, aluno, evento: "cota", motivo: v.motivo });
			return erro(v.status, v.motivo, reqId);
		}

		const inicio = Date.now();
		try {
			if (url.pathname === "/v1/embed") return await embed(corpo, env, cota, { reqId, aluno, inicio });
			if (url.pathname === "/v1/chat/completions") return await chatGratis(corpo, env, cota, cfg, { reqId, aluno, inicio }, ctx);
			if (url.pathname === "/v1/messages") return await anthropic(corpo, env, cota, cfg, { reqId, aluno, inicio }, ctx);
			return erro(404, "rota desconhecida: use /v1/messages, /v1/embed ou /v1/chat/completions", reqId);
		} catch (e) {
			// 4. FALHA controlada: o aluno vê mensagem curta, o log guarda o erro
			log({ reqId, aluno, evento: "falhou", ms: Date.now() - inicio, erro: String(e).slice(0, 300) });
			return erro(503, "proxy indisponível, tente de novo", reqId);
		}
	},
};

async function embed(corpo, env, cota, r) {
	const e = validarEmbed(corpo);
	if (e) return erro(400, e, r.reqId);
	const out = await env.AI.run(MODELO_EMBED, { text: corpo.textos });
	const tokens = Math.ceil(corpo.textos.join(" ").length / 4);
	await cota.registrar(Math.ceil(tokens / 10)); // embedding é ~100x mais barato; pesa pouco na cota
	// 5. RASTRO
	log({ reqId: r.reqId, aluno: r.aluno, evento: "embed_ok", n: corpo.textos.length, ms: Date.now() - r.inicio });
	return Response.json({ modelo: MODELO_EMBED, dimensoes: out.shape?.[1] ?? out.data?.[0]?.length, vetores: out.data });
}

async function chatGratis(corpo, env, cota, cfg, r, ctx) {
	if (!Array.isArray(corpo.messages) || corpo.messages.length === 0) return erro(400, "messages vazio", r.reqId);
	const max = Math.min(Number(corpo.max_tokens || corpo.max_completion_tokens || 512), cfg.tetoReq);
	const out = await env.AI.run(MODELO_CHAT_GRATIS, {
		messages: corpo.messages,
		max_completion_tokens: max,
		chat_template_kwargs: { enable_thinking: false },
		stream: Boolean(corpo.stream),
	});
	if (corpo.stream) {
		// O último evento do Workers AI vem no formato nativo ({"response":"","usage":...}), sem "choices".
		// Clientes OpenAI (como o @ai-sdk/openai-compatible) recusam; normalizamos e aproveitamos o usage real.
		const t = normalizarSseOpenAI((u) => {
			const total = (u.prompt_tokens || 0) + (u.completion_tokens || 0);
			log({ reqId: r.reqId, aluno: r.aluno, evento: "chat_gratis_ok", stream: true, ms: Date.now() - r.inicio, uso: u });
			ctx.waitUntil(cota.registrar(total || max));
		});
		return new Response(out.pipeThrough(t), { headers: { "content-type": "text/event-stream" } });
	}
	const u = out.usage || {};
	await cota.registrar((u.prompt_tokens || 0) + (u.completion_tokens || 0));
	log({ reqId: r.reqId, aluno: r.aluno, evento: "chat_gratis_ok", ms: Date.now() - r.inicio, uso: u });
	return Response.json({ ...out, model: MODELO_CHAT_GRATIS });
}

async function anthropic(corpo, env, cota, cfg, r, ctx) {
	const e = validarMensagens(corpo, cfg);
	if (e) {
		log({ reqId: r.reqId, aluno: r.aluno, evento: "entrada_invalida", motivo: e });
		return erro(400, e, r.reqId);
	}
	if (!env.ANTHROPIC_API_KEY) return erro(503, "proxy ainda sem ANTHROPIC_API_KEY: use AI_PROVIDER=workers-ai ou mock", r.reqId);
	const resp = await fetch("https://api.anthropic.com/v1/messages", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"x-api-key": env.ANTHROPIC_API_KEY,
			"anthropic-version": "2023-06-01",
		},
		body: JSON.stringify(corpo),
	});
	if (!resp.ok) {
		const txt = await resp.text();
		log({ reqId: r.reqId, aluno: r.aluno, evento: "anthropic_erro", status: resp.status, corpo: txt.slice(0, 300) });
		return erro(resp.status === 429 ? 429 : 502, `Anthropic respondeu ${resp.status}`, r.reqId);
	}
	if (corpo.stream) {
		const leitor = criarLeitorUsage();
		const { readable, writable } = new TransformStream({
			transform(chunk, ctrl) {
				leitor.alimentar(chunk);
				ctrl.enqueue(chunk);
			},
			flush() {
				const t = custoTokens(leitor.usage);
				log({ reqId: r.reqId, aluno: r.aluno, evento: "anthropic_ok", stream: true, ms: Date.now() - r.inicio, uso: leitor.usage, custo: t });
				ctx.waitUntil(cota.registrar(t));
			},
		});
		// se o cliente desconectar no meio, o pipe rejeita: registra em vez de virar erro não tratado
		resp.body.pipeTo(writable).catch((e) => log({ reqId: r.reqId, aluno: r.aluno, evento: "stream_interrompido", erro: String(e).slice(0, 200) }));
		return new Response(readable, { headers: { "content-type": "text/event-stream", "x-proxy-req": r.reqId } });
	}
	const json = await resp.json();
	const t = custoTokens(json.usage);
	await cota.registrar(t);
	log({ reqId: r.reqId, aluno: r.aluno, evento: "anthropic_ok", ms: Date.now() - r.inicio, uso: json.usage, custo: t });
	return Response.json(json, { headers: { "x-proxy-req": r.reqId } });
}
