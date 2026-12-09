// Passo 1: um Worker é uma função que recebe um pedido e devolve uma resposta.
export default {
	async fetch(pedido, env) {
		return new Response("Olá! Este código está rodando na Cloudflare.");
	},
};
