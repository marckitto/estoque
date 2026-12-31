// Motor do estoque: as regras do saldo. Não conhece rede, tela nem banco de dados específico.
// O mesmo arquivo roda no servidor (Supabase) e no modo de teste da página.
//
// Ideia central: existe UM saldo por produto, o que está com você. Toda mudança vira um movimento,
// e o saldo é sempre a soma dos movimentos. Os sites só recebem uma cópia desse número.

export class Erro extends Error {
  constructor(mensagem, extra = {}) { super(mensagem); this.name = "Erro"; this.publico = true; Object.assign(this, extra); }
}

export const TIPOS = {
  inicial: "Saldo inicial", entrada: "Entrada", saida: "Saída", perda: "Perda ou avaria", devolucao: "Devolução",
  contagem: "Contagem", venda: "Venda", cancelamento: "Venda cancelada", estorno: "Movimento desfeito",
};
const MANUAIS = new Set(["entrada", "saida", "perda", "devolucao"]);
const SOMA = new Set(["entrada", "devolucao"]);
const MAX_QTD = 1_000_000;

// ------------------------------------------------------------------ contas simples (também usadas pela tela)

export const normSku = s => String(s ?? "").trim().replace(/\s+/g, " ").toUpperCase();
export const inteiro = v => (typeof v === "number" ? Number.isInteger(v) : /^-?\d+$/.test(String(v ?? "").trim())) ? Number(v) : NaN;

export const reservaDe = (p, aj) => p.reserva ?? aj.reserva_padrao ?? 0;
export const livre = (p, aj) => Math.max(0, p.saldo - reservaDe(p, aj));

/** Do que o produto é feito: ele mesmo ou, se for kit, os componentes. */
export function receita(p, kitItens) {
  if (p.tipo !== "kit") return [{produto_id: p.id, qtd: 1}];
  return kitItens.filter(k => k.kit_id === p.id).map(k => ({produto_id: k.componente_id, qtd: k.qtd}));
}

/** Quantas unidades deste produto dá para vender agora (kit: o componente que acaba primeiro manda). */
export function disponivel(p, porId, kitItens, aj) {
  if (p.tipo !== "kit") return livre(p, aj);
  const partes = receita(p, kitItens);
  if (!partes.length) return 0;
  return Math.min(...partes.map(r => { const c = porId.get(r.produto_id); return c ? Math.floor(livre(c, aj) / r.qtd) : 0; }));
}

/** Quantidade que o anúncio deve mostrar. `fator`: quantas unidades do produto cada venda do anúncio leva. */
export const qtdDoAnuncio = (a, disp) => Math.floor(disp / (a.fator || 1));

/** O site mexeu no anúncio depois do meu último envio, então a quantidade que tenho guardada é só palpite. */
export const incerto = a => (a.mexidas || 0) > (a.acertada || 0);

export const recebeEnvio = a => !!a.produto_id && !a.ignorar && a.logistica !== "full" && a.status !== "fechado" && a.status !== "revisao";

// ------------------------------------------------------------------ motor

export function criarMotor({agora = () => Date.now()} = {}) {
  const iso = (ms = agora()) => new Date(ms).toISOString();

  async function produtoVivo(t, id) {
    const p = id ? await t.acha("produtos", {id}) : null;
    if (!p) throw new Erro("Produto não encontrado.");
    return p;
  }

  /** Grava um movimento e atualiza o saldo. Só funciona em produto simples: kit não tem saldo próprio. */
  async function lancar(t, {produto_id, tipo, qtd, custo_unit = null, motivo = null, conta_id = null, pedido_id = null, por = null, estorno_de = null}) {
    if (!TIPOS[tipo]) throw new Erro("Tipo de movimento desconhecido.");
    if (!Number.isInteger(qtd) || qtd === 0 || Math.abs(qtd) > MAX_QTD) throw new Erro("Quantidade inválida.");
    const p = await produtoVivo(t, produto_id);
    if (p.tipo === "kit") throw new Erro(`"${p.nome}" é um kit: quem tem saldo são os componentes.`);
    const saldo = p.saldo + qtd;
    await t.altera("produtos", p.id, {saldo, atualizado: iso()});
    return t.cria("movimentos", {produto_id: p.id, tipo, qtd, saldo_depois: saldo, custo_unit, motivo, conta_id, pedido_id, por, estorno_de, em: iso()});
  }

  // ---------------- cadastro

  async function salvarProduto(t, d, por) {
    const novo = !d.id;
    const antes = novo ? null : await produtoVivo(t, d.id);
    const nome = String(d.nome ?? antes?.nome ?? "").trim().slice(0, 200);
    if (!nome) throw new Erro("Dê um nome ao produto.", {campo: "nome"});
    const tipo = novo ? (d.tipo === "kit" ? "kit" : "simples") : antes.tipo;
    let sku = normSku(d.sku ?? antes?.sku).slice(0, 60);
    if (!sku) sku = await skuLivre(t, nome);
    const igual = (await t.lista("produtos", {sku})).find(x => x.id !== d.id);
    if (igual) throw new Erro(`O código ${sku} já é do produto "${igual.nome}".`, {campo: "sku"});
    const ean = String(d.ean ?? antes?.ean ?? "").replace(/\D/g, "").slice(0, 14) || null;
    if (ean) {
      const outro = (await t.lista("produtos", {ean})).find(x => x.id !== d.id && x.ativo);
      if (outro) throw new Erro(`Esse código de barras já é do produto "${outro.nome}".`, {campo: "ean"});
    }
    const num = (v, vazio) => v === "" || v === null || v === undefined ? vazio : inteiro(v);
    const minimo = d.minimo === undefined ? antes?.minimo ?? 0 : num(d.minimo, 0);
    const reserva = d.reserva === undefined ? antes?.reserva ?? null : num(d.reserva, null);
    if (!(minimo >= 0)) throw new Erro("O estoque mínimo precisa ser um número inteiro.", {campo: "minimo"});
    if (reserva !== null && !(reserva >= 0)) throw new Erro("A reserva precisa ser um número inteiro.", {campo: "reserva"});
    const custo = d.custo === undefined ? antes?.custo ?? null : dinheiro(d.custo, "custo");
    const texto = (k, n) => (d[k] === undefined ? antes?.[k] ?? null : String(d[k] ?? "").trim().slice(0, n) || null);
    const linha = {sku, nome, ean, tipo, custo: tipo === "kit" ? null : custo, minimo, reserva: tipo === "kit" ? null : reserva,
      local: texto("local", 60), fornecedor: texto("fornecedor", 120), obs: texto("obs", 500), atualizado: iso()};
    const p = novo ? await t.cria("produtos", {...linha, saldo: 0, ativo: true, criado: iso()}) : await t.altera("produtos", d.id, linha);
    if (tipo === "kit" && (novo || d.itens)) await gravarReceita(t, p.id, d.itens || []);
    if (novo && tipo === "simples" && d.saldo_inicial !== undefined && d.saldo_inicial !== "" && d.saldo_inicial !== null) {
      const q = inteiro(d.saldo_inicial);
      if (!(q >= 0) || q > MAX_QTD) throw new Erro("O saldo inicial precisa ser um número inteiro.", {campo: "saldo_inicial"});
      if (q) await lancar(t, {produto_id: p.id, tipo: "inicial", qtd: q, custo_unit: custo, por});
    }
    return t.acha("produtos", {id: p.id});
  }

  async function gravarReceita(t, kitId, itens) {
    const soma = new Map();
    for (const i of itens) {
      const q = inteiro(i.qtd);
      if (!(q > 0) || q > 10_000) throw new Erro("A quantidade de cada item do kit precisa ser 1 ou mais.");
      const c = await produtoVivo(t, i.componente_id);
      if (c.tipo === "kit") throw new Erro(`"${c.nome}" já é um kit. Monte com os produtos avulsos.`);
      soma.set(c.id, (soma.get(c.id) || 0) + q);
    }
    if (!soma.size) throw new Erro("Escolha pelo menos um item para o kit.");
    await t.apaga("kit_itens", {kit_id: kitId});
    for (const [componente_id, qtd] of soma) await t.cria("kit_itens", {kit_id: kitId, componente_id, qtd});
  }

  async function skuLivre(t, nome) {
    const base = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/)
      .filter(w => w.length > 2 || /\d/.test(w)).slice(0, 3).map(w => w.slice(0, 4)).join("-") || "ITEM";
    for (let n = 1; n < 1000; n++) {
      const s = n === 1 ? base : `${base}-${n}`;
      if (!(await t.acha("produtos", {sku: s}))) return s;
    }
    throw new Erro("Não consegui criar um código. Digite um.");
  }

  async function arquivarProduto(t, id, ativo) {
    const p = await produtoVivo(t, id);
    if (!ativo) {
      const kits = await t.lista("kit_itens", {componente_id: id});
      for (const k of kits) { const kit = await t.acha("produtos", {id: k.kit_id}); if (kit?.ativo) throw new Erro(`Este produto faz parte do kit "${kit.nome}". Arquive o kit antes.`); }
      const usado = (await t.lista("anuncios", {produto_id: id})).filter(a => a.status !== "fechado");
      if (usado.length) throw new Erro(`Este produto ainda está ligado a ${usado.length === 1 ? "1 anúncio" : usado.length + " anúncios"}. Solte antes de arquivar.`);
    }
    return t.altera("produtos", p.id, {ativo: !!ativo, atualizado: iso()});
  }

  // ---------------- movimentos feitos por pessoa

  /** Entrada, saída, perda ou devolução, com um ou mais produtos. Kit é aberto nos componentes. */
  async function movimentar(t, {tipo, itens, motivo}, por) {
    if (!MANUAIS.has(tipo)) throw new Erro("Escolha entrada ou saída.");
    if (!Array.isArray(itens) || !itens.length) throw new Erro("Escolha pelo menos um produto.");
    if (itens.length > 300) throw new Erro("São muitos itens de uma vez. Divida em partes de até 300.");
    const feitos = [], sinal = SOMA.has(tipo) ? 1 : -1, texto = String(motivo ?? "").trim().slice(0, 200) || null;
    const kitItens = await t.lista("kit_itens", {});
    for (const i of itens) {
      const q = inteiro(i.qtd);
      if (!(q > 0) || q > MAX_QTD) throw new Erro("Cada quantidade precisa ser 1 ou mais.");
      const p = await produtoVivo(t, i.produto_id);
      const custo = tipo === "entrada" && p.tipo !== "kit" ? dinheiro(i.custo, "custo") : null;
      for (const r of receita(p, kitItens)) {
        if (sinal < 0) {
          const c = await produtoVivo(t, r.produto_id);
          if (c.saldo < q * r.qtd) throw new Erro(`Só há ${c.saldo} de "${c.nome}". Se a prateleira mostra outro número, faça uma contagem.`);
        }
        const nota = p.tipo === "kit" ? [texto, `kit ${p.sku}`].filter(Boolean).join(" · ") : texto;
        feitos.push(await lancar(t, {produto_id: r.produto_id, tipo, qtd: sinal * q * r.qtd, custo_unit: custo, motivo: nota, por}));
      }
      if (custo !== null) await t.altera("produtos", p.id, {custo: await custoMedio(t, p, q, custo)});
    }
    return feitos;
  }

  /** Custo médio ponderado: o que já estava em casa mais o que entrou agora. */
  async function custoMedio(t, antes, qtd, custo) {
    if (antes.custo === null || antes.custo === undefined || antes.saldo <= 0) return custo;
    return Math.round((antes.custo * antes.saldo + custo * qtd) / (antes.saldo + qtd) * 100) / 100;
  }

  /** Unidades já vendidas que ainda não saíram de casa: elas estão na prateleira, mas não estão mais no saldo. */
  async function aguardandoEnvio(t, produtoId) {
    let n = 0;
    for (const p of await t.lista("pedidos", {em_casa: true})) n += p.aplicado?.[produtoId] || 0;
    return n;
  }

  async function contar(t, {produto_id, contado, descontar = true}, por) {
    const p = await produtoVivo(t, produto_id), c = inteiro(contado);
    if (!(c >= 0) || c > MAX_QTD) throw new Erro("Digite quantas unidades você contou.");
    const separadas = descontar ? await aguardandoEnvio(t, p.id) : 0;
    const certo = c - separadas, dif = certo - p.saldo;
    if (!dif) return {igual: true, saldo: p.saldo, separadas};
    const motivo = separadas ? `contou ${c}, menos ${separadas} já ${separadas === 1 ? "vendida" : "vendidas"} e não ${separadas === 1 ? "enviada" : "enviadas"}` : `contou ${c}`;
    await lancar(t, {produto_id: p.id, tipo: "contagem", qtd: dif, motivo, por});
    return {igual: false, saldo: certo, dif, separadas};
  }

  async function estornar(t, movimentoId, por) {
    const m = await t.acha("movimentos", {id: Number(movimentoId)});
    if (!m) throw new Erro("Movimento não encontrado.");
    if (m.pedido_id || !["entrada", "saida", "perda", "devolucao", "contagem", "inicial"].includes(m.tipo)) throw new Erro("Só dá para desfazer o que foi lançado à mão.");
    if (await t.acha("movimentos", {estorno_de: m.id})) throw new Erro("Esse movimento já foi desfeito.");
    if (m.tipo === "entrada" && m.custo_unit !== null && m.custo_unit !== undefined) { // tira do custo médio o que esta entrada tinha posto
      const p = await produtoVivo(t, m.produto_id), resto = p.saldo - m.qtd, c = resto > 0 && p.custo !== null ? (p.custo * p.saldo - m.custo_unit * m.qtd) / resto : 0;
      if (c > 0) await t.altera("produtos", p.id, {custo: Math.round(c * 100) / 100});
    }
    return lancar(t, {produto_id: m.produto_id, tipo: "estorno", qtd: -m.qtd, motivo: `desfaz ${TIPOS[m.tipo].toLowerCase()} de ${m.qtd > 0 ? "+" : ""}${m.qtd}`, por, estorno_de: m.id});
  }

  // ---------------- pedidos dos sites

  /**
   * Leva o estoque ao estado que o pedido pede. Pode ser chamado quantas vezes for, em qualquer ordem:
   * compara o que o pedido deveria ter baixado com o que já baixou e lança só a diferença.
   *
   * ped: {ext_id, data, versao, cancelado, despachado, devolvido, full, itens: [{ext_id, var_id, sku, titulo, qtd}]}
   */
  async function aplicarPedido(t, conta, ped) {
    let atual = await t.acha("pedidos", {conta_id: conta.id, ext_id: ped.ext_id});
    if (!atual && conta.desde && Date.parse(ped.data) < Date.parse(conta.desde)) return {ignorado: true, produtos: []};
    if (atual && ped.versao && atual.versao && ped.versao < atual.versao) return {atrasado: true, produtos: []}; // aviso velho chegou depois do novo
    if (!atual && ped.cancelado) { // nasceu e morreu sem nunca ter baixado nada, mas o site mexeu no anúncio duas vezes
      for (const i of ped.itens) await marcarMexido(t, conta.id, i.ext_id, i.var_id || "", 0);
      return {ignorado: true, produtos: await produtosDos(t, conta.id, ped.itens)};
    }

    const antigos = new Map((atual?.itens || []).map(i => [i.ext_id + "/" + i.var_id, i]));
    const kitItens = await t.lista("kit_itens", {}), itens = [];
    for (const i of ped.itens) {
      const chave = i.ext_id + "/" + (i.var_id || ""), velho = antigos.get(chave);
      const item = {ext_id: i.ext_id, var_id: i.var_id || "", sku: i.sku || velho?.sku || null, titulo: String(i.titulo || velho?.titulo || "").slice(0, 200), qtd: i.qtd,
        produto_id: velho?.produto_id || null, consumo: velho?.consumo || null};
      if (!item.consumo) {
        const a = await t.acha("anuncios", {conta_id: conta.id, ext_id: item.ext_id, var_id: item.var_id});
        const p = a?.produto_id ? await t.acha("produtos", {id: a.produto_id}) : null;
        if (p) { // congela a receita do dia da venda: mudar o kit depois não mexe em venda antiga
          item.produto_id = p.id;
          item.consumo = Object.fromEntries(receita(p, kitItens).map(r => [r.produto_id, r.qtd * (a.fator || 1)]));
          if (!Object.keys(item.consumo).length) item.consumo = null;
        } else if (a?.ignorar) item.ignorado = true;
      }
      itens.push(item);
    }

    const full = ped.full ?? atual?.full ?? false, tocados = [];
    if (!full) for (const i of itens) { // o próprio site baixa quando vende e devolve quando cancela: a quantidade que eu conhecia não vale mais
      const era = !atual || atual.cancelado ? 0 : antigos.get(i.ext_id + "/" + i.var_id)?.qtd || 0, ficou = ped.cancelado ? 0 : i.qtd;
      if (era !== ficou && await marcarMexido(t, conta.id, i.ext_id, i.var_id, era - ficou) && i.produto_id) tocados.push(i.produto_id);
    }
    const despachado = !!(ped.despachado || atual?.despachado);
    const aplicado = {...(atual?.aplicado || {})};
    let quer = {};
    if (!full && !ped.cancelado) for (const i of itens) for (const [id, q] of Object.entries(i.consumo || {})) if (i.qtd) quer[id] = (quer[id] || 0) + q * i.qtd;

    // Cancelado depois de sair de casa: a mercadoria está com o correio ou com o comprador. Só volta quando alguém conferir.
    const aConferir = (ped.cancelado || ped.devolvido) && despachado && !full && Object.values(aplicado).some(Boolean) && atual?.devolucao !== "resolvida";
    if (ped.cancelado && despachado) quer = aplicado;

    const base = {conta_id: conta.id, ext_id: ped.ext_id, data: ped.data, versao: ped.versao || atual?.versao || null, full, despachado, cancelado: !!ped.cancelado,
      itens, sem_vinculo: !ped.cancelado && !full && itens.some(i => !i.consumo && !i.ignorado && i.qtd > 0), devolucao: aConferir ? "conferir" : atual?.devolucao || null, atualizado: iso()};
    if (!atual) atual = await t.cria("pedidos", {...base, aplicado: {}, em_casa: false, criado: iso()});

    const mexeu = [];
    for (const id of new Set([...Object.keys(quer), ...Object.keys(aplicado)])) {
      const dif = (quer[id] || 0) - (aplicado[id] || 0);
      if (!dif) continue;
      await lancar(t, {produto_id: id, tipo: dif > 0 ? "venda" : "cancelamento", qtd: -dif, conta_id: conta.id, pedido_id: atual.id, motivo: ped.ext_id});
      if (quer[id]) aplicado[id] = quer[id]; else delete aplicado[id];
      mexeu.push(id);
    }
    await t.altera("pedidos", atual.id, {...base, aplicado, em_casa: !base.cancelado && !despachado && !full && Object.keys(aplicado).length > 0});
    return {produtos: [...new Set([...mexeu, ...tocados])], semVinculo: base.sem_vinculo, pedido_id: atual.id};
  }

  /** `dif`: quanto o site deve ter somado sozinho (negativo quando vendeu). É só um palpite para a tela; o envio e a releitura acertam. */
  async function marcarMexido(t, contaId, extId, varId, dif) {
    const a = await t.acha("anuncios", {conta_id: contaId, ext_id: extId, var_id: varId});
    if (!a || a.logistica === "full") return false;
    await t.altera("anuncios", a.id, {mexidas: (a.mexidas || 0) + 1, conferir_em: iso(agora() + 3 * 60_000), qtd_site: a.qtd_site === null ? null : Math.max(0, a.qtd_site + dif)});
    return true;
  }
  async function produtosDos(t, contaId, itens) {
    const ids = new Set();
    for (const i of itens) { const a = await t.acha("anuncios", {conta_id: contaId, ext_id: i.ext_id, var_id: i.var_id || ""}); if (a?.produto_id) ids.add(a.produto_id); }
    return [...ids];
  }

  /** Depois de ligar um anúncio, dá baixa nas vendas dele que estavam esperando. */
  async function reaplicarPendentes(t) {
    const mexeu = new Set();
    for (const p of await t.lista("pedidos", {sem_vinculo: true})) {
      const conta = await t.acha("contas", {id: p.conta_id});
      if (!conta) continue;
      const r = await aplicarPedido(t, {...conta, desde: null}, {ext_id: p.ext_id, data: p.data, versao: p.versao, cancelado: p.cancelado, despachado: p.despachado, full: p.full, itens: p.itens});
      r.produtos.forEach(x => mexeu.add(x));
    }
    return [...mexeu];
  }

  async function resolverDevolucao(t, {pedido_id, voltou}, por) {
    const p = await t.acha("pedidos", {id: pedido_id});
    if (!p || p.devolucao !== "conferir") throw new Erro("Essa devolução já foi conferida.");
    const mexeu = [];
    if (voltou) for (const [id, q] of Object.entries(p.aplicado)) { await lancar(t, {produto_id: id, tipo: "devolucao", qtd: q, conta_id: p.conta_id, pedido_id: p.id, motivo: `voltou do pedido ${p.ext_id}`, por}); mexeu.push(id); }
    await t.altera("pedidos", p.id, {devolucao: "resolvida", aplicado: voltou ? {} : p.aplicado, atualizado: iso()});
    return mexeu;
  }

  // ---------------- anúncios

  /** Guarda o que o site respondeu sobre um anúncio e, se o código bater, já liga ao produto. */
  async function gravarAnuncio(t, conta, a) {
    const linha = {titulo: String(a.titulo || "").slice(0, 200), variacao: a.variacao ? String(a.variacao).slice(0, 120) : null, sku_site: a.sku ? String(a.sku).trim().slice(0, 100) : null,
      ean: a.ean ? String(a.ean).replace(/\D/g, "").slice(0, 14) || null : null, preco: a.preco ?? null, foto: a.foto || null, link: a.link || null, status: a.status || "ativo",
      logistica: a.logistica === "full" ? "full" : "propria", grupo: a.grupo || null, extra: a.extra || null,
      qtd_site: a.logistica === "full" ? null : a.qtd ?? null, qtd_full: a.logistica === "full" ? a.qtd ?? null : null, conferir_em: null, visto: iso()};
    const antes = await t.acha("anuncios", {conta_id: conta.id, ext_id: a.ext_id, var_id: a.var_id || ""});
    if (antes) return t.altera("anuncios", antes.id, linha);
    const p = linha.sku_site ? await t.acha("produtos", {sku: normSku(linha.sku_site), ativo: true}) : null;
    return t.cria("anuncios", {...linha, conta_id: conta.id, ext_id: a.ext_id, var_id: a.var_id || "", produto_id: p?.id || null, fator: 1, ignorar: false, mexidas: 0, acertada: 0, falhas: 0, qtd_alvo: null, tentar_em: null, enviado_em: null, erro: null, criado: iso()});
  }

  async function ligarAnuncio(t, {id, produto_id, fator = 1}) {
    const a = await t.acha("anuncios", {id});
    if (!a) throw new Erro("Anúncio não encontrado.");
    const p = await produtoVivo(t, produto_id), f = inteiro(fator || 1);
    if (!p.ativo) throw new Erro("Esse produto está arquivado.");
    if (!(f >= 1) || f > 1000) throw new Erro("Diga quantas unidades cada venda leva (1 ou mais).");
    return t.altera("anuncios", a.id, {produto_id: p.id, fator: f, ignorar: false, erro: null});
  }

  async function ligarPorSku(t, contaId) {
    let n = 0;
    const porSku = new Map((await t.lista("produtos", {ativo: true})).map(p => [p.sku, p]));
    for (const a of await t.lista("anuncios", contaId ? {conta_id: contaId, produto_id: null} : {produto_id: null})) {
      const p = a.sku_site && !a.ignorar ? porSku.get(normSku(a.sku_site)) : null;
      if (p) { await t.altera("anuncios", a.id, {produto_id: p.id, fator: 1}); n++; }
    }
    return n;
  }

  /** Cria um produto a partir de cada anúncio escolhido. O saldo começa com o que o site mostra hoje. */
  async function anuncioViraProduto(t, {ids, usar_saldo = true}, por) {
    const criados = [];
    for (const id of ids || []) {
      const a = await t.acha("anuncios", {id});
      if (!a || a.produto_id) continue;
      const sku = normSku(a.sku_site);
      let p = sku ? await t.acha("produtos", {sku, ativo: true}) : null;
      if (!p) {
        const eanLivre = a.ean && !(await t.acha("produtos", {ean: a.ean, ativo: true}));
        p = await salvarProduto(t, {sku, nome: a.variacao ? `${a.titulo} (${a.variacao})` : a.titulo, ean: eanLivre ? a.ean : null, saldo_inicial: usar_saldo && a.logistica !== "full" ? a.qtd_site || 0 : 0}, por);
        criados.push(p);
      }
      await t.altera("anuncios", a.id, {produto_id: p.id, fator: 1, ignorar: false, erro: null});
    }
    return criados;
  }

  /** O que cada anúncio da conta deveria mostrar agora. Não envia nada. */
  async function planejar(t, contaId, soProdutos = null) {
    const aj = await t.acha("ajustes", {id: 1}), kitItens = await t.lista("kit_itens", {});
    const porId = new Map((await t.lista("produtos", {})).map(p => [p.id, p]));
    let alvo = null;
    if (soProdutos) { alvo = new Set(soProdutos); for (const k of kitItens) if (alvo.has(k.componente_id)) alvo.add(k.kit_id); }
    const plano = [];
    for (const a of await t.lista("anuncios", {conta_id: contaId})) {
      if (!recebeEnvio(a) || (alvo && !alvo.has(a.produto_id))) continue;
      const p = porId.get(a.produto_id);
      if (!p) continue;
      const para = qtdDoAnuncio(a, disponivel(p, porId, kitItens, aj));
      if (para !== a.qtd_site || incerto(a)) plano.push({anuncio: a, produto_id: p.id, nome: p.nome, de: a.qtd_site, para});
    }
    return plano;
  }

  return {iso, lancar, salvarProduto, arquivarProduto, movimentar, contar, aguardandoEnvio, estornar, aplicarPedido, reaplicarPendentes, resolverDevolucao,
    gravarAnuncio, ligarAnuncio, ligarPorSku, anuncioViraProduto, planejar};
}

/** Aceita 12.5, "12,50", "R$ 1.234,56". Vazio vira nulo. */
export function dinheiro(v, campo) {
  if (v === "" || v === null || v === undefined) return null;
  let s = String(v).replace(/[^\d,.-]/g, "");
  if (s.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  const n = typeof v === "number" ? v : s === "" ? NaN : Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new Erro("Valor em dinheiro inválido.", {campo});
  return Math.round(n * 100) / 100;
}
