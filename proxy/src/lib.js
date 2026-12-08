// Funções puras do proxy: testáveis no Node sem Cloudflare.

export async function sha256(texto) {
	const bytes = new TextEncoder().encode(texto);
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// O SDK da Anthropic manda a chave em x-api-key; curl e fetch costumam usar Bearer.
export function extrairToken(headers) {
	const x = headers.get("x-api-key");
	if (x) return x.trim();
	const auth = headers.get("authorization") || "";
	const m = auth.match(/^Bearer\s+(\S+)$/i);
	return m ? m[1] : "";
}

export function formatoTokenValido(token) {
	return /^pda_[A-Za-z0-9_-]{20,64}$/.test(token);
}

// Valida o corpo de /v1/messages ANTES de gastar com o modelo.
export function validarMensagens(corpo, cfg) {
	if (!corpo || typeof corpo !== "object") return "corpo precisa ser JSON";
	if (!cfg.modelos.includes(corpo.model)) return `modelo não permitido; use: ${cfg.modelos.join(", ")}`;
	if (!Array.isArray(corpo.messages) || corpo.messages.length === 0) return "messages vazio";
	if (corpo.messages.length > 100) return "conversa longa demais (máx. 100 mensagens)";
	if (typeof corpo.max_tokens !== "number" || corpo.max_tokens < 1) return "max_tokens obrigatório";
	if (corpo.max_tokens > cfg.tetoReq) return `max_tokens acima do teto (${cfg.tetoReq})`;
	if (corpo.tools?.some?.((t) => t?.type && t.type !== "custom" && !t.input_schema)) {
		return "ferramentas de servidor (web search, code execution) estão bloqueadas no proxy";
	}
	return null;
}

export function validarEmbed(corpo) {
	if (!corpo || !Array.isArray(corpo.textos)) return 'envie {"textos": ["..."]}';
	if (corpo.textos.length === 0 || corpo.textos.length > 100) return "envie de 1 a 100 textos";
	if (corpo.textos.some((t) => typeof t !== "string" || !t.trim() || t.length > 8000)) {
		return "cada texto precisa ter de 1 a 8000 caracteres";
	}
	return null;
}

// Tokens "ponderados": leitura de cache custa 10% do input, então conta 1/10.
export function custoTokens(usage = {}) {
	return (
		(usage.input_tokens || 0) +
		(usage.cache_creation_input_tokens || 0) +
		Math.ceil((usage.cache_read_input_tokens || 0) / 10) +
		(usage.output_tokens || 0)
	);
}

// Lê eventos SSE da Anthropic e soma o usage (message_start + message_delta).
export function criarLeitorUsage() {
	const usage = {};
	let resto = "";
	const dec = new TextDecoder();
	return {
		usage,
		alimentar(chunk) {
			resto += dec.decode(chunk, { stream: true });
			const linhas = resto.split("\n");
			resto = linhas.pop();
			for (const l of linhas) {
				if (!l.startsWith("data:")) continue;
				try {
					const ev = JSON.parse(l.slice(5));
					const u = ev.type === "message_start" ? ev.message?.usage : ev.type === "message_delta" ? ev.usage : null;
					if (u) for (const [k, v] of Object.entries(u)) if (typeof v === "number") usage[k] = v;
				} catch {}
			}
		},
	};
}

export function hojeUTC(agora = new Date()) {
	return agora.toISOString().slice(0, 10);
}

// Reescreve o SSE do Workers AI para o formato OpenAI: todo "data:" precisa ter "choices".
export function normalizarSseOpenAI(aoTerminar) {
	const enc = new TextEncoder();
	const dec = new TextDecoder();
	let resto = "";
	let usage = {};
	const linha = (l) => {
		if (!l.startsWith("data:")) return l;
		const dado = l.slice(5).trim();
		if (dado === "[DONE]") return l;
		try {
			const ev = JSON.parse(dado);
			if (ev.usage) usage = ev.usage;
			if (Array.isArray(ev.choices)) return l;
			return `data: ${JSON.stringify({ object: "chat.completion.chunk", choices: [], usage: ev.usage })}`;
		} catch {
			return l;
		}
	};
	return new TransformStream({
		transform(chunk, ctrl) {
			resto += dec.decode(chunk, { stream: true });
			const linhas = resto.split("\n");
			resto = linhas.pop();
			if (linhas.length) ctrl.enqueue(enc.encode(linhas.map(linha).join("\n") + "\n"));
		},
		flush(ctrl) {
			if (resto) ctrl.enqueue(enc.encode(linha(resto)));
			aoTerminar?.(usage);
		},
	});
}
