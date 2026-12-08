// Contrato dos casos de eval (mesma ideia do schema zod do Design Review do uigen)
import { z } from "zod";

export const Caso = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  tipo: z.string(),
  pergunta: z.string().min(3).max(500),
  relevante: z.string().min(2).nullable(), // trecho que precisa voltar na busca (null = fora da base)
  resposta_contem: z.array(z.string()),
  resposta_nao_contem: z.array(z.string()).optional(),
  deve_recusar: z.boolean().optional(),
});
export const Casos = z.array(Caso).min(1);
export type Caso = z.infer<typeof Caso>;
