// Chunking por parágrafos com sobreposição.
// Regra: junta parágrafos até ~tamanho caracteres; se um parágrafo sozinho
// passa do tamanho, quebra por frases. A sobreposição repete o fim do chunk
// anterior no começo do próximo para não cortar uma ideia ao meio.
// (~4 caracteres por token em português: 500 caracteres ≈ 125 tokens)

export interface Chunk {
  indice: number;
  texto: string;
  inicio: number; // posição aproximada no documento (caracteres)
}

export interface OpcoesChunk {
  tamanho?: number;
  sobreposicao?: number;
}

function quebrarFrases(p: string, tamanho: number): string[] {
  const frases = p.match(/[^.!?\n]+[.!?]*\s*/g) ?? [p];
  const out: string[] = [];
  let atual = "";
  for (const f of frases) {
    if ((atual + f).length > tamanho && atual) {
      out.push(atual.trim());
      atual = "";
    }
    // frase gigante (tabela, código): corta seco
    if (f.length > tamanho) {
      for (let i = 0; i < f.length; i += tamanho) out.push(f.slice(i, i + tamanho).trim());
      continue;
    }
    atual += f;
  }
  if (atual.trim()) out.push(atual.trim());
  return out;
}

export function chunkText(texto: string, opts: OpcoesChunk = {}): Chunk[] {
  const tamanho = opts.tamanho ?? 500;
  const sobreposicao = Math.min(opts.sobreposicao ?? 100, Math.floor(tamanho / 2));
  const limpo = texto.replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!limpo) return [];

  const pedacos = limpo
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => (p.length > tamanho ? quebrarFrases(p, tamanho) : [p]));

  const chunks: Chunk[] = [];
  let atual = "";
  let cursor = 0;
  let inicio = 0;
  const fechar = () => {
    if (!atual.trim()) return;
    chunks.push({ indice: chunks.length, texto: atual.trim(), inicio });
    const cauda = sobreposicao > 0 ? atual.slice(-sobreposicao) : "";
    // começa a cauda numa fronteira de palavra
    const corte = cauda.indexOf(" ");
    atual = corte >= 0 ? cauda.slice(corte + 1) : "";
    inicio = Math.max(0, cursor - atual.length);
  };
  for (const p of pedacos) {
    // título markdown abre chunk novo, sem sobreposição: cada seção fica inteira quando cabe
    if (/^#{1,6}\s/.test(p) && atual.trim()) {
      fechar();
      atual = "";
      inicio = cursor;
    }
    if (atual && (atual + "\n\n" + p).length > tamanho) fechar();
    atual = atual ? atual + "\n\n" + p : p;
    cursor += p.length + 2;
  }
  // último: só fecha se tiver algo além da sobreposição
  if (atual.trim() && (chunks.length === 0 || !chunks[chunks.length - 1].texto.endsWith(atual.trim()))) {
    chunks.push({ indice: chunks.length, texto: atual.trim(), inicio });
  }
  return chunks;
}
