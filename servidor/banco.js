// Banco de verdade (Postgres do Supabase), com a mesma "tomada" da memória de teste: transacao, trava e operações de tabela.
const COLUNAS = {
  ajustes: "id reserva_padrao dias_compra versao codigo_hash abrir_ate segredo_rotina endereco_tela criado",
  aparelhos: "id nome chave_hash criado visto",
  tentativas: "id origem em",
  produtos: "id sku nome ean tipo custo minimo reserva local fornecedor obs saldo ativo criado atualizado",
  kit_itens: "kit_id componente_id qtd",
  contas: "id canal apelido app_id app_secret pkce loja_id nome_loja access_token refresh_token expira modo multi_deposito pode_escrever estado estado_ate verificador desde lido_ate anuncios_em ocupada_ate freio erro erro_tipo erro_em vence chave_em criado",
  anuncios: "id conta_id ext_id var_id titulo variacao sku_site ean preco foto link status logistica grupo extra produto_id fator ignorar qtd_site qtd_full mexidas acertada qtd_alvo falhas tentar_em conferir_em enviado_em visto erro criado",
  pedidos: "id conta_id ext_id data versao full despachado cancelado itens aplicado em_casa sem_vinculo devolucao criado atualizado",
  movimentos: "id produto_id tipo qtd saldo_depois custo_unit motivo conta_id pedido_id por estorno_de em",
  registro: "id tipo conta_id anuncio_id produto_id de para texto em",
};
for (const k of Object.keys(COLUNAS)) COLUNAS[k] = new Set(COLUNAS[k].split(" "));
const JSONB = new Set(["itens", "aplicado", "extra"]);
const COMPARA = {antes: "<", desde: ">=", ate: "<=", menor: "<"};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Opções da biblioteca `postgres`: datas viram texto ISO e números do banco viram número. */
export const opcoesPostgres = {
  prepare: false, max: 6, idle_timeout: 20, connect_timeout: 10,
  types: {
    data: {to: 1184, from: [1184], serialize: x => (x instanceof Date ? x.toISOString() : x), parse: x => new Date(x).toISOString()},
    decimal: {to: 1700, from: [1700], serialize: String, parse: Number},
    grande: {to: 20, from: [20], serialize: String, parse: Number},
  },
};

export function criarBanco(sql) {
  const nome = (tabela, col) => { if (!COLUNAS[tabela]?.has(col)) throw new Error(`coluna desconhecida: ${tabela}.${col}`); return `"${col}"`; };
  const tab = t => { if (!COLUNAS[t]) throw new Error(`tabela desconhecida: ${t}`); return `estoque."${t}"`; };

  function operacoes(s, marca) {
    const q = (texto, valores) => s.unsafe(texto, valores);
    const valor = (col, v) => (JSONB.has(col) && v !== null && v !== undefined ? s.json(v) : v ?? null);
    function onde(t, f) {
      const partes = [], v = [];
      for (const [c, x] of Object.entries(f || {})) {
        const col = nome(t, c);
        if (x === null || x === undefined) partes.push(`${col} is null`);
        else if (Array.isArray(x)) { v.push(x.map(String)); partes.push(`${col}::text = any($${v.length}::text[])`); }
        else if (typeof x === "object") for (const [op, y] of Object.entries(x)) { if (!COMPARA[op]) throw new Error("comparação desconhecida"); v.push(y); partes.push(`${col} ${COMPARA[op]} $${v.length}`); }
        else { if ((c === "id" || c.endsWith("_id")) && !["loja_id", "ext_id", "var_id", "app_id"].includes(c) && !["movimentos", "registro", "tentativas", "ajustes"].includes(t) && !UUID.test(String(x))) return null; v.push(x); partes.push(`${col} = $${v.length}`); }
      }
      return {texto: partes.length ? " where " + partes.join(" and ") : "", v};
    }
    return {
      async lista(t, f, {ordem = null, desc = false, limite = null} = {}) {
        const w = onde(t, f); if (!w) return [];
        return [...await q(`select * from ${tab(t)}${w.texto}${ordem ? ` order by ${nome(t, ordem)}${desc ? " desc" : ""}` : ""}${limite ? ` limit ${Number(limite)}` : ""}`, w.v)];
      },
      async acha(t, f) { return (await this.lista(t, f, {limite: 1}))[0] || null; },
      async cria(t, linha) {
        const cols = Object.keys(linha).filter(c => linha[c] !== undefined), v = cols.map(c => valor(c, linha[c]));
        marca.escreveu = true;
        return (await q(`insert into ${tab(t)} (${cols.map(c => nome(t, c)).join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, v))[0];
      },
      async altera(t, id, campos) {
        const cols = Object.keys(campos).filter(c => campos[c] !== undefined);
        if (!cols.length) return this.acha(t, {id});
        marca.escreveu = true;
        return (await q(`update ${tab(t)} set ${cols.map((c, i) => `${nome(t, c)} = $${i + 1}`).join(", ")} where id = $${cols.length + 1} returning *`, [...cols.map(c => valor(c, campos[c])), id]))[0] || null;
      },
      async apaga(t, f) { const w = onde(t, f); if (!w || !w.texto) return 0; const r = await q(`delete from ${tab(t)}${w.texto}`, w.v); if (r.count) marca.escreveu = true; return r.count; },
    };
  }

  return {
    /** Uma transação de estoque por vez: duas vendas no mesmo segundo entram em fila, nunca se atropelam. */
    transacao(fn) {
      return sql.begin(async s => {
        await s`select pg_advisory_xact_lock(735201)`;
        const marca = {escreveu: false}, r = await fn(operacoes(s, marca));
        if (marca.escreveu) await s`update estoque.ajustes set versao = versao + 1 where id = 1`;
        return r;
      });
    },
    trava(chave, fn) { return sql.begin(async s => { await s`select pg_advisory_xact_lock(735202, hashtext(${chave}))`; return fn(); }); },
  };
}
