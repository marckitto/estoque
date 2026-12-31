// O que as ligações com os sites têm em comum: erros com nome próprio e chamadas que sabem esperar.

/**
 * tipo: "reconectar"  a autorização caiu, só a pessoa resolve
 *       "chave"       a chave do aplicativo venceu ou está errada
 *       "ip"          o site só aceita endereço de internet cadastrado
 *       "limite"      chamadas demais, tentar mais tarde
 *       "temporario"  site fora do ar ou sem resposta
 *       "recusado"    o site entendeu e disse não
 */
export class ErroCanal extends Error {
  constructor(tipo, mensagem, extra = {}) { super(mensagem); this.name = "ErroCanal"; this.tipo = tipo; this.publico = true; Object.assign(this, extra); }
}

const ESPERAS = [700, 2000, 5000];

/** Faz a chamada e repete sozinho em queda de rede, 429 e 5xx. Devolve {status, corpo, cabecalhos}. */
export async function chamar({buscar, dormir}, url, opcoes = {}, {site, tentativas = 4, limiteMs = 25_000} = {}) {
  for (let n = 0; ; n++) {
    let r;
    try {
      r = await buscar(url, {...opcoes, signal: AbortSignal.timeout(limiteMs)});
    } catch (e) {
      if (n >= tentativas - 1) throw new ErroCanal("temporario", `${site} não respondeu. O sistema tenta de novo sozinho.`);
      await dormir(ESPERAS[n]); continue;
    }
    if ((r.status === 429 || r.status >= 500) && n < tentativas - 1) {
      const pedido = Number(r.headers.get("retry-after"));
      await r.body?.cancel?.().catch(() => {});
      await dormir(pedido > 0 && pedido <= 20 ? pedido * 1000 : ESPERAS[n] + Math.random() * 400); continue;
    }
    const texto = await r.text();
    let corpo = null; try { corpo = texto ? JSON.parse(texto) : null; } catch { /* resposta que não é JSON fica nula */ }
    if (r.status === 429) throw new ErroCanal("limite", `${site} pediu para ir mais devagar. O sistema continua daqui a pouco.`);
    if (r.status >= 500) throw new ErroCanal("temporario", `${site} está com problema agora (${r.status}). O sistema tenta de novo sozinho.`);
    return {status: r.status, corpo, cabecalhos: r.headers};
  }
}

/** Diz ao site quem está chamando. O acesso vem do banco na hora da chamada; não existe nenhum escrito no código. */
export const identificar = conta => ({Authorization: `Bearer ${conta.access_token}`});

/** Percorre a lista com no máximo `n` chamadas ao mesmo tempo. No primeiro erro, não começa mais nenhuma. */
export async function emParalelo(lista, n, fn) {
  const fila = [...lista.entries()], saida = new Array(lista.length);
  await Promise.all(Array.from({length: Math.min(n, lista.length)}, async () => {
    for (let x; (x = fila.shift());) { try { saida[x[0]] = await fn(x[1], x[0]); } catch (e) { fila.length = 0; throw e; } }
  }));
  return saida;
}

export const partes = (lista, n) => Array.from({length: Math.ceil(lista.length / n)}, (_, i) => lista.slice(i * n, i * n + n));
export const soHttps = u => (/^https?:\/\//.test(String(u || "")) ? String(u).replace(/^http:/, "https:").slice(0, 500) : null);
export const num = v => (Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null);
