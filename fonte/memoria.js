// Banco de dados de brinquedo, na memória. Serve ao modo de teste da página e aos testes automáticos.
// Tem a mesma "tomada" do banco de verdade (servidor/banco.js): transacao, trava e as operações de tabela.

const novoId = () => (globalThis.crypto?.randomUUID ? crypto.randomUUID() : "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36));
const copia = x => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
const NUMERICO = new Set(["movimentos", "registro", "tentativas"]);
const UNICOS = {produtos: ["sku"], kit_itens: ["kit_id", "componente_id"], anuncios: ["conta_id", "ext_id", "var_id"], pedidos: ["conta_id", "ext_id"]};

export function criarMemoria(dados = null) {
  const b = dados || {seq: 1, tabelas: {ajustes: [{id: 1, reserva_padrao: 0, dias_compra: 30, versao: 1}]}};
  const tab = n => (b.tabelas[n] ||= []);
  const travas = new Map();
  let fila = Promise.resolve();

  const bate = (l, f) => Object.entries(f || {}).every(([k, v]) => {
    if (v && typeof v === "object" && !Array.isArray(v)) return ("antes" in v ? l[k] < v.antes : true) && ("ate" in v ? l[k] != null && l[k] <= v.ate : true) && ("desde" in v ? l[k] >= v.desde : true) && ("menor" in v ? l[k] < v.menor : true);
    return Array.isArray(v) ? v.includes(l[k]) : (l[k] ?? null) === (v ?? null);
  });

  function operacoes(diario) {
    return {
      async lista(n, f, {ordem = null, desc = false, limite = Infinity} = {}) {
        const r = tab(n).filter(l => bate(l, f));
        if (ordem) r.sort((x, y) => (x[ordem] < y[ordem] ? -1 : x[ordem] > y[ordem] ? 1 : 0) * (desc ? -1 : 1));
        return copia(r.slice(0, limite));
      },
      async acha(n, f) { return copia(tab(n).find(l => bate(l, f)) || null); },
      async cria(n, linha) {
        const u = UNICOS[n];
        if (u && tab(n).some(l => u.every(c => l[c] === linha[c]))) throw new Error(`duplicado em ${n}`);
        const l = {...copia(linha)};
        if (n !== "kit_itens" && l.id === undefined) l.id = NUMERICO.has(n) ? b.seq++ : novoId();
        tab(n).push(l); diario.push(() => tab(n).splice(tab(n).indexOf(l), 1));
        return copia(l);
      },
      async altera(n, id, campos) {
        const l = tab(n).find(x => x.id === id);
        if (!l) return null;
        const antes = {...l}; Object.assign(l, copia(campos)); diario.push(() => { for (const k of Object.keys(l)) delete l[k]; Object.assign(l, antes); });
        return copia(l);
      },
      async apaga(n, f) {
        const fica = [], sai = []; for (const l of tab(n)) (bate(l, f) ? sai : fica).push(l);
        if (sai.length) { const velho = b.tabelas[n]; b.tabelas[n] = fica; diario.push(() => { b.tabelas[n] = velho; }); }
        return sai.length;
      },
    };
  }

  return {
    dados: b,
    /** Uma de cada vez. Se der erro no meio, desfaz tudo o que a transação fez. */
    transacao(fn) {
      const vez = fila.then(async () => {
        const diario = [];
        try { const r = await fn(operacoes(diario)); if (diario.length) tab("ajustes")[0].versao++; return r; }
        catch (e) { while (diario.length) diario.pop()(); throw e; }
      });
      fila = vez.catch(() => {});
      return vez;
    },
    trava(chave, fn) {
      const vez = (travas.get(chave) || Promise.resolve()).then(fn);
      travas.set(chave, vez.catch(() => {}));
      return vez;
    },
  };
}
