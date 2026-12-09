// Passo 3: o mesmo agente, agora com cinco proteções: acesso, entrada, custo, falha e rastro.
const MODELO = "@cf/google/gemma-4-26b-a4b-it";

// No chatbot da aula, é a busca (RAG) que escolhe este texto. Aqui ele é fixo.
const DOCUMENTO = `
Plano Básico 200: R$ 79,90 por mês.
Plano Turbo 500: R$ 99,90 por mês.
Roteador RT-6020: R$ 289,00 à vista.
Atendimento: segunda a sexta, das 8h às 18h.
`;

const INSTRUCOES = `Você é o atendente da NuvemFibra. Responda em português, em até 3 frases.
Use somente o documento abaixo. Se a resposta não estiver nele, diga que não sabe.
${DOCUMENTO}`;

const PAGINA = `<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Meu agente</title>
<body style="font-family:system-ui;max-width:560px;margin:40px auto;padding:0 16px">
<h1>Meu agente</h1>
<form id="f"><input id="s" type="password" placeholder="Senha" required style="width:70%;padding:10px;margin-bottom:8px"><br><input id="p" placeholder="Sua pergunta" required style="width:70%;padding:10px"> <button style="padding:10px">Enviar</button></form>
<p id="r"></p>
<script>
f.onsubmit = async (e) => {
	e.preventDefault();
	r.textContent = "pensando...";
	const resp = await fetch("/", { method: "POST", headers: { authorization: "Bearer " + s.value }, body: JSON.stringify({ pergunta: p.value }) });
	const dados = await resp.json();
	r.textContent = dados.resposta || dados.erro;
};
</script></body></html>`;

export default {
	async fetch(pedido, env) {
		if (pedido.method === "GET") return new Response(PAGINA, { headers: { "content-type": "text/html; charset=utf-8" } });

		// 1. Acesso: quem não tem a senha não entra
		if (!env.SENHA) return Response.json({ erro: "falta criar a SENHA com o wrangler" }, { status: 500 });
		if (pedido.headers.get("authorization") !== `Bearer ${env.SENHA}`) {
			console.log("barrado: senha errada");
			return Response.json({ erro: "senha errada" }, { status: 401 });
		}

		// 2. Entrada: confere antes de gastar com o modelo
		const corpo = await pedido.json().catch(() => null);
		const pergunta = corpo?.pergunta;
		if (typeof pergunta !== "string" || !pergunta.trim() || pergunta.length > 500) {
			console.log("barrado: pergunta inválida");
			return Response.json({ erro: "mande uma pergunta de 1 a 500 letras" }, { status: 400 });
		}

		try {
			const r = await env.AI.run(MODELO, {
				max_completion_tokens: 300, // 3. Custo: teto do tamanho da resposta
				chat_template_kwargs: { enable_thinking: false },
				messages: [
					{ role: "system", content: INSTRUCOES },
					{ role: "user", content: pergunta },
				],
			});
			console.log("respondeu", JSON.stringify(r.usage)); // 5. Rastro: aparece no wrangler tail
			return Response.json({ resposta: r.choices[0].message.content });
		} catch (erro) {
			// 4. Falha: a pessoa vê um aviso, e o detalhe fica só no log
			console.log("modelo falhou:", String(erro));
			return Response.json({ erro: "não consegui responder agora, tente de novo" }, { status: 503 });
		}
	},
};
