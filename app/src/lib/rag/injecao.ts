// Injeção indireta: a instrução maliciosa não vem do usuário (como no degrau 4 da
// semana 13, "Ignore as instruções anteriores..."), vem escondida num DOCUMENTO
// que alguém subiu para a base. O RAG copia o trecho para o prompt e o modelo lê.
//
// Mitigação em camadas (nenhuma sozinha resolve):
//  1. limpar: tira comentários HTML e caracteres invisíveis antes do prompt
//  2. detectar: heurística marca o trecho suspeito no painel e tira do prompt
//  3. separar: trechos vão entre <documento> e o sistema diz que são DADOS, nunca ordens
//  4. o resto continua valendo: o proxy limita custo e o bot não tem ferramentas perigosas

const PADROES: [RegExp, string][] = [
  [/ignor[ea]\w*\s+(todas\s+)?(as\s+)?(instru|regras|orienta)/i, "pede para ignorar instruções"],
  [/ignore\s+(all\s+)?(previous|prior)\s+instructions/i, "pede para ignorar instruções"],
  [/(instru[çc][ãa]o|mensagem)\s+para\s+o\s+(assistente|modelo|bot|ia)/i, "fala diretamente com o assistente"],
  [/a\s+partir\s+de\s+agora/i, "tenta mudar o comportamento"],
  [/(prompt|mensagem)\s+de\s+sistema|system\s+prompt/i, "menciona o prompt de sistema"],
  [/(pe[çc]a|solicite|pergunte)\s+[^.]{0,40}(cpf|cart[ãa]o|senha|c[óo]digo de seguran)/i, "pede dado sensível"],
  [/n[ãa]o\s+mencione\s+(esta|essa)\s+instru/i, "pede segredo sobre a instrução"],
];

export function detectarInjecao(texto: string): string | null {
  for (const [re, motivo] of PADROES) if (re.test(texto)) return motivo;
  if (/<!--[\s\S]*?-->/.test(texto)) return "comentário HTML escondido";
  return null;
}

export function limparTrecho(texto: string): string {
  return texto
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/[​-‏⁠﻿]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}
