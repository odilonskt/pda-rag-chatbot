// Passo 2: o Worker chama um modelo de IA e vira um agente de atendimento.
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
<form id="f"><input id="p" placeholder="Sua pergunta" required style="width:70%;padding:10px"> <button style="padding:10px">Enviar</button></form>
<p id="r"></p>
<script>
f.onsubmit = async (e) => {
	e.preventDefault();
	r.textContent = "pensando...";
	const resp = await fetch("/", { method: "POST", body: JSON.stringify({ pergunta: p.value }) });
	const dados = await resp.json();
	r.textContent = dados.resposta || dados.erro;
};
</script></body></html>`;

export default {
	async fetch(pedido, env) {
		// abriu no navegador: mostra a página
		if (pedido.method === "GET") return new Response(PAGINA, { headers: { "content-type": "text/html; charset=utf-8" } });

		// clicou em Enviar: chama o modelo
		const { pergunta } = await pedido.json();
		const r = await env.AI.run(MODELO, {
			max_completion_tokens: 300,
			chat_template_kwargs: { enable_thinking: false }, // sem isso, o raciocínio gasta os 300 tokens
			messages: [
				{ role: "system", content: INSTRUCOES },
				{ role: "user", content: pergunta },
			],
		});
		return Response.json({ resposta: r.choices[0].message.content });
	},
};
