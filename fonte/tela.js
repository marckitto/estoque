// A tela do Estoque Central. Tudo passa por pedir(acao, dados): no servidor de verdade ou no modo de teste.
import {disponivel, incerto, qtdDoAnuncio, recebeEnvio, reservaDe, TIPOS} from "./motor.js";
import {h, ic, MARCA, n0, n1, reais, reais0, pl, sinal, quando, faz, hora, nomeDoDia, diaCurto, semAcento, chaveDia} from "./pecas.js";
import {figura, desenho} from "./figuras.js";
import {criarTeste} from "./exemplo.js";

const CFG = {servidor: __SERVIDOR__, so_teste: __SO_TESTE__, versao: __VERSAO__}; // preenchido por montar.mjs
const DIA = 86_400_000, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const NOMES = {ml: "Mercado Livre", shopee: "Shopee", fora: "Fora dos sites"}, CURTO = {ml: "ML", shopee: "Shopee"};
const E = {porta: null, d: null, aba: "inicio", filtro: {q: "", tipo: "todos"}, mov: novoMov("entrada"), dias: null, folha: null, vistos: new Map(), ultima: 0};
function novoMov(tipo) { return {tipo, linhas: [], q: "", motivo: "", como: tipo === "entrada" ? "compra" : "venda", descontar: true}; }

// ------------------------------------------------------------------ porta para o servidor
function criarRemoto(base) {
  const GAVETA = "estoque-central-acesso";
  let chave = null; try { chave = localStorage.getItem(GAVETA); } catch { /* navegador sem gaveta */ }
  const guardar = c => { chave = c; try { c ? localStorage.setItem(GAVETA, c) : localStorage.removeItem(GAVETA); } catch { /* vale só até fechar */ } };
  async function pedir(acao, dados = {}) {
    let r, j;
    try { r = await fetch(base, {method: "POST", headers: {"Content-Type": "application/json", ...(chave ? {"x-aparelho": chave} : {})}, body: JSON.stringify({acao, dados})}); }
    catch { throw falha("Sem conexão agora. Nada foi salvo; tente de novo.", {rede: true}); }
    try { j = await r.json(); } catch { throw falha("O servidor não respondeu direito. Tente de novo.", {rede: true}); }
    if (r.status === 401 && j.entrar) { guardar(null); telaDeEntrada("Este aparelho precisa entrar de novo."); throw falha(j.erro, {calado: true}); }
    if (j.erro) throw falha(j.erro, {campo: j.campo, tipo: j.tipo});
    return j.dados;
  }
  return {teste: false, pedir, tem: () => !!chave, async entrar(acao, d) { guardar((await pedir(acao, d)).chave); }, async sair() { try { await pedir("sair"); } finally { guardar(null); } }};
}
const falha = (m, x = {}) => Object.assign(new Error(m), {publico: true}, x);

// ------------------------------------------------------------------ dados prontos para mostrar
function preparar(d) {
  d.porId = new Map(d.produtos.map(p => [p.id, p])); d.conta = new Map(d.contas.map(c => [c.id, c])); d.kits = new Set(d.kit_itens.map(k => k.kit_id));
  const doProduto = new Map(); for (const a of d.anuncios) if (a.produto_id && a.status !== "fechado") (doProduto.get(a.produto_id) || doProduto.set(a.produto_id, []).get(a.produto_id)).push(a);
  const ordem = {ml: 0, shopee: 1};
  for (const p of d.produtos) {
    p.disp = disponivel(p, d.porId, d.kit_itens, d.ajustes); p.reserva_real = p.tipo === "kit" ? 0 : reservaDe(p, d.ajustes);
    p.anuncios = (doProduto.get(p.id) || []).sort((a, b) => (ordem[d.conta.get(a.conta_id)?.canal] ?? 9) - (ordem[d.conta.get(b.conta_id)?.canal] ?? 9) || (a.logistica === "full") - (b.logistica === "full"));
    p.v = d.vendas[p.id] || {d7: 0, d30: 0}; p.separar = d.separar[p.id] || 0; p.mostra = p.tipo === "kit" ? p.disp : p.saldo;
    p.estado = !p.ativo ? "" : p.saldo < 0 || (p.disp <= 0 && (p.anuncios.length || p.v.d30)) ? "critico" : p.mostra <= p.minimo && p.minimo > 0 ? "pendente" : p.disp <= 0 ? "pendente" : "ok";
    const janela = Math.min(30, Math.max(7, Math.ceil((Date.now() - Date.parse(p.criado)) / DIA)));
    p.media = p.v.d30 / janela; p.dura = p.media > 0 ? Math.floor(Math.max(0, p.mostra) / p.media) : null;
  }
  for (const a of d.anuncios) a.sit = situacao(a, d);
  d.ativos = d.produtos.filter(p => p.ativo);
  d.soltos = d.anuncios.filter(a => !a.produto_id && !a.ignorar && a.status !== "fechado" && d.conta.get(a.conta_id)?.ligada);
  return d;
}
function situacao(a, d) {
  const c = d.conta.get(a.conta_id), p = a.produto_id && d.porId.get(a.produto_id), n = a.logistica === "full" ? a.qtd_full : a.qtd_site, para = p ? qtdDoAnuncio(a, p.disp) : null;
  if (!c?.ligada) return {cor: "", txt: "conta desligada", n, para};
  if (a.logistica === "full") return {cor: "", txt: "no Full, controlado pelo site", n, full: true};
  if (!p) return {cor: "", txt: "sem produto", n};
  if (a.erro) return {cor: "critico", txt: a.erro, n, para};
  if (a.status === "revisao") return {cor: "pendente", txt: "em revisão no site, não recebe mudança", n, para};
  if (c.erro_tipo === "reconectar" || c.erro_tipo === "chave" || c.freio) return {cor: "critico", txt: c.freio ? "envio parado, esperando você confirmar" : "envio parado, a conta precisa de você", n, para};
  const certo = n === para && !incerto(a);
  if (c.modo !== "ativo") return {cor: certo ? "ok" : "", txt: certo ? "igual ao estoque" : "só observando", n, para, observa: true};
  return certo ? {cor: "ok", txt: n === 0 ? "zerado, o site pausa sozinho" : "igual ao estoque", n, para} : {cor: "pendente", txt: "atualizando", n, para};
}
const nomeConta = c => (E.d.contas.filter(x => x.canal === c.canal).length > 1 ? c.apelido : NOMES[c.canal]), curto = c => (E.d.contas.filter(x => x.canal === c.canal).length > 1 ? c.apelido : CURTO[c.canal]);
const tituloAnuncio = a => (a.variacao ? `${a.titulo} (${a.variacao})` : a.titulo);

// ------------------------------------------------------------------ pendências
function pendencias(d) {
  const l = [], p = (cor, titulo, texto, botao, a, extra = {}) => l.push({cor, titulo, texto, botao, a, ...extra});
  for (const c of d.contas) {
    if (c.ligada && ["reconectar", "chave", "ip"].includes(c.erro_tipo)) p("critico", `${nomeConta(c)} parou de receber o estoque`, c.erro, "Resolver", "abrir-conta", {id: c.id});
    else if (c.ligada && c.erro) p("pendente", `${nomeConta(c)} com problema`, c.erro, "Ver", "abrir-conta", {id: c.id});
    if (c.freio) p("critico", `${pl(c.freio, "anúncio iria", "anúncios iriam")} a zero de uma vez`, `O envio para ${nomeConta(c)} parou até você confirmar.`, "Conferir", "previa", {id: c.id});
    const meses = c.canal === "shopee" && c.ligada && c.chave_em ? Math.floor((Date.parse(c.chave_em) + 180 * DIA - Date.now()) / DIA) : 999, vence = c.vence && c.ligada ? Math.floor((Date.parse(c.vence) - Date.now()) / DIA) : 999;
    if (meses <= 20) p(meses < 4 ? "critico" : "pendente", "A chave da Shopee está vencendo", meses > 0 ? `Faltam ${pl(meses, "dia", "dias")}. Gere outra no painel da Shopee e cole aqui.` : "Gere outra no painel da Shopee e cole aqui.", "Trocar", "abrir-conta", {id: c.id});
    if (vence <= 15) p(vence < 4 ? "critico" : "pendente", "A autorização da loja está vencendo", `Autorize ${nomeConta(c)} de novo para não parar.`, "Autorizar", "abrir-conta", {id: c.id});
  }
  const erros = d.anuncios.filter(a => a.sit.cor === "critico" && a.erro);
  if (erros.length) p("critico", `${pl(erros.length, "anúncio não aceitou", "anúncios não aceitaram")} a quantidade`, erros[0].erro, "Ver", "abrir-produto", {id: erros[0].produto_id});
  const neg = d.ativos.filter(x => x.saldo < 0);
  if (neg.length) p("critico", `${pl(neg.length, "produto está", "produtos estão")} com saldo negativo`, `${neg[0].nome}: vendeu mais do que havia. Conte e acerte.`, "Contar", "contar", {id: neg[0].id});
  if (d.sem_vinculo.length) p("critico", `${pl(d.sem_vinculo.length, "venda ainda não baixou", "vendas ainda não baixaram")} o estoque`, "O anúncio não está ligado a nenhum produto.", "Ligar", "ir-soltos");
  if (d.a_conferir.length) p("pendente", `${pl(d.a_conferir.length, "pedido cancelado", "pedidos cancelados")} depois do envio`, "A mercadoria voltou? Confira antes de contar com ela.", "Conferir", "devolucoes");
  const comprar = d.ativos.filter(x => x.tipo === "simples" && (x.estado === "critico" || (x.minimo > 0 && x.saldo <= x.minimo)) && x.saldo >= 0);
  if (comprar.length) p(comprar.some(x => x.saldo <= 0) ? "critico" : "pendente", `${pl(comprar.length, "produto precisa", "produtos precisam")} de reposição`, comprar.slice(0, 3).map(x => x.nome.split(",")[0]).join(", ") + (comprar.length > 3 ? "…" : ""), "Comprar", "ir", {aba: "comprar"});
  if (d.soltos.length && !d.sem_vinculo.length) p("info", `${pl(d.soltos.length, "anúncio sem", "anúncios sem")} produto ligado`, "Enquanto não ligar, a venda dele não baixa o estoque.", "Ligar", "ir-soltos");
  for (const c of d.contas) if (c.ligada && c.modo !== "ativo" && !c.erro) p("info", `${nomeConta(c)} está só observando`, "O estoque ainda não é enviado para esta loja.", "Ver", "abrir-conta", {id: c.id});
  return l.sort((a, b) => ["critico", "pendente", "info"].indexOf(a.cor) - ["critico", "pendente", "info"].indexOf(b.cor));
}

// ------------------------------------------------------------------ peças que se repetem nas telas
const LETRAS = {ml: "ML", shopee: "Sh"};
const canal = (k, tam = "") => h`<i class="canal ${k} ${tam}" aria-hidden="true">${LETRAS[k]}</i>`;
const tile = (cor, icone, tam = "") => h`<span class="tile ${cor} ${tam}" aria-hidden="true">${ic(icone)}</span>`;
/** A prateleira: dez caixas. Cheia quer dizer que o que há em casa cobre o período de compra no ritmo atual. */
function nivel(p, d, compra) {
  const dias = E.dias ?? d.ajustes.dias_compra, alvo = compra ? p.media * dias + (p.minimo || 0) : p.media > 0 ? p.media * dias : p.minimo || 0, f = alvo > 0 ? Math.min(1, Math.max(0, p.mostra) / alvo) : p.mostra > 0 ? 1 : 0;
  const cor = p.mostra <= 0 ? "critico nada" : p.estado === "critico" ? "critico" : p.estado === "pendente" || f < .45 ? "pendente" : "";
  return h`<span class="nivel ${cor}" aria-hidden="true"><i style="--n:${p.mostra <= 0 ? 0 : f >= 1 ? 10 : Math.min(9, Math.max(1, Math.round(f * 10)))}"></i></span>`;
}
const dura = (p, curto) => (p.mostra <= 0 ? (p.saldo < 0 ? "negativo" : "acabou") : p.dura === null ? (curto ? "sem vendas" : "sem vendas no mês") : p.dura > 365 ? (curto ? "mais de 1 ano" : "dura mais de 1 ano") : p.dura < 1 ? "acaba hoje" : `dura ${pl(p.dura, "dia", "dias")}`);
const rotuloCasa = p => (p.saldo < 0 ? "negativo" : p.estado === "critico" && p.mostra <= 0 ? "acabou" : p.minimo > 0 && p.mostra <= p.minimo ? "no mínimo" : p.tipo === "kit" ? "dá p/ montar" : "em casa");

// ------------------------------------------------------------------ telas
function telaInicio(d) {
  if (!d.produtos.length) return h`<div class="painel vazio" style="margin-top:22px"><span class="foto g">${desenho("caixa")}</span><h1>Comece pelos produtos</h1><p>Cadastre um a um, cole uma planilha ou ligue uma loja e crie os produtos a partir dos anúncios.</p>
    <div class="linha quebra"><button class="btn forte" data-a="novo-produto">${ic("mais")}Cadastrar produto</button><button class="btn" data-a="colar">${ic("planilha")}Colar planilha</button><button class="btn" data-a="ir" data-aba="canais">${ic("canais")}Ligar uma loja</button></div></div>`;
  const pend = pendencias(d), simples = d.ativos.filter(p => p.tipo === "simples"), un = simples.reduce((s, p) => s + Math.max(0, p.saldo), 0), valor = simples.reduce((s, p) => s + Math.max(0, p.saldo) * (p.custo || 0), 0);
  const soma = l => l.reduce((s, x) => s + (x.ml || 0) + (x.shopee || 0) + (x.fora || 0), 0), semana = soma(d.serie.slice(-7)), antes = soma(d.serie.slice(-14, -7)), varia = antes ? Math.round((semana / antes - 1) * 100) : null;
  return h`<div class="tela-inicio"><div class="col">
      <section class="abertura o1"><div class="heroi ${E.chegou ? "" : "chega"}"><div class="alto"><h1><b data-k="t-7">${n0(semana)}</b><span>${semana === 1 ? "unidade vendida" : "unidades vendidas"} em 7 dias</span></h1>
          ${varia !== null && h`<span class="variacao ${varia >= 0 ? "sobe" : "desce"}">${ic(varia >= 0 ? "sobe" : "desce")}${varia === 0 ? "igual à semana anterior" : `${n0(Math.abs(varia))}% ${varia > 0 ? "a mais" : "a menos"} que na semana anterior`}</span>`}</div>${grafico(d.serie)}</div>
        <dl class="numeros" style="--l:${(n0(un) + reais0(valor) + n0(d.a_enviar)).length}"><div><dt>Em casa</dt><dd data-k="t-un">${n0(un)}<small>un.</small></dd></div><div><dt>Valor a custo</dt><dd>${reais0(valor)}</dd></div><div><dt>Para enviar</dt><dd data-k="t-env">${n0(d.a_enviar)}<small>${d.a_enviar === 1 ? "pedido" : "pedidos"}</small></dd></div></dl></section>
      <section class="painel o4"><header><h2>Últimos movimentos</h2></header>${fatos(d, d.movimentos.slice(0, 6))}</section></div>
    <div class="col"><section class="painel o2">${pend.length ? h`<header><h2>Precisa de você</h2><span class="contador">${pend.length}</span></header><ul class="pendencias">${pend.map(p => h`<li class="${p.cor}"><button data-a="${p.a}" data-id="${p.id}" data-aba="${p.aba}">${tile(p.cor, {critico: "alerta", pendente: "espera", info: "info"}[p.cor])}<span><b>${p.titulo}</b><span class="porque">${p.texto}</span><span class="faz">${p.botao}${ic("vai")}</span></span></button></li>`)}</ul>`
        : h`<div class="tudo-certo">${tile("ok", "ok")}<div><h2>Está tudo em dia</h2><p>Nenhum erro, nenhum produto faltando e todos os anúncios ligados.</p></div></div>`}</section>
      ${acabaPrimeiro(d)}${lideres(d)}</div></div>`;
}
function acabaPrimeiro(d) {
  const l = d.ativos.filter(p => p.tipo === "simples" && p.media > 0).sort((a, b) => (a.dura ?? 999) - (b.dura ?? 999)).slice(0, 8); if (l.length < 2) return "";
  return h`<section class="painel o3"><header><h2>O que acaba primeiro</h2></header><div class="ranque">${l.map(p => h`<button class="um" data-a="abrir-produto" data-id="${p.id}">${figura(p, "p")}<span class="nome">${p.nome}</span><span class="vale ${p.mostra <= 0 || p.dura < 7 ? "critico" : p.dura < 15 ? "pendente" : ""}">${p.mostra <= 0 ? "acabou" : pl(p.dura, "dia", "dias")}</span>${nivel(p, d)}</button>`)}</div></section>`;
}
function lideres(d) {
  const l = d.ativos.filter(p => p.tipo === "simples" && p.v.d30 > 0).sort((a, b) => b.v.d30 - a.v.d30).slice(0, 5); if (l.length < 2) return "";
  return h`<section class="painel o5"><header><h2>Mais vendidos em 30 dias</h2></header><div class="ranque">${l.map(p => h`<button class="um" data-a="abrir-produto" data-id="${p.id}">${figura(p, "p")}<span class="nome">${p.nome}</span><span class="vale">${n0(p.v.d30)}</span><span class="trilho"><i style="width:${Math.round((p.v.d30 / l[0].v.d30) * 100)}%"></i></span></button>`)}</div></section>`;
}
const DE_QUE = {inicial: "caixa", entrada: "entra", saida: "sai", perda: "perda", devolucao: "volta", contagem: "contar", venda: "venda", cancelamento: "volta", estorno: "refaz"};
function fatos(d, movimentos, comProduto = true) {
  if (!movimentos.length) return h`<p class="corpo suave peq">Nenhum movimento ainda.</p>`;
  const envios = d.registro.filter(r => r.tipo === "envio"), usados = new Set(); let dia = null;
  return h`<ul class="fatos">${movimentos.map(m => {
    const p = d.porId.get(m.produto_id), c = m.conta_id && d.conta.get(m.conta_id), t = Date.parse(m.em), kits = d.kit_itens.filter(k => k.componente_id === m.produto_id).map(k => k.kit_id);
    const rastro = envios.filter(r => !usados.has(r.id) && (r.produto_id === m.produto_id || kits.includes(r.produto_id)) && Date.parse(r.em) >= t - 500 && Date.parse(r.em) < t + 60_000).reverse(); rastro.forEach(r => usados.add(r.id));
    const doProduto = rastro.filter(r => r.produto_id === m.produto_id), k = chaveDia(m.em), abre = k !== dia; dia = k;
    const nota = m.tipo === "venda" || m.tipo === "cancelamento" ? null : m.motivo, marca = c ? canal(c.canal, "p") : tile(m.qtd > 0 ? "ok" : m.tipo === "perda" ? "critico" : "info", DE_QUE[m.tipo], "p");
    return h`${abre && h`<li class="dia">${nomeDoDia(m.em)}</li>`}<li class="fato"><span class="com-selo">${comProduto && p ? h`${figura(p, "p")}${marca}` : c ? canal(c.canal) : tile(m.qtd > 0 ? "ok" : m.tipo === "perda" ? "critico" : "info", DE_QUE[m.tipo])}</span>
      <div class="oque"><b>${comProduto ? p?.nome : TIPOS[m.tipo]}</b><span><time datetime="${m.em}">${hora(m.em)}</time> · ${[comProduto && !nota && TIPOS[m.tipo], c && nomeConta(c), nota].filter(Boolean).join(" · ")}${m.por && m.por !== d.eu?.nome && ` · por ${m.por}`}</span>
        ${doProduto.length > 0 && h`<div class="rastro">${doProduto.map(r => { const x = d.conta.get(r.conta_id); return h`<span>${canal(x.canal, "p")}${r.de === null ? "" : `${n0(r.de)} → `}${n0(r.para)}</span>`; })}</div>`}</div>
      <div class="qtd ${m.qtd > 0 ? "mais" : ""}">${sinal(m.qtd)}<small>ficou ${n0(m.saldo_depois)}</small></div></li>`; })}</ul>`;
}

function grafico(serie) {
  const tot = x => (x.ml || 0) + (x.shopee || 0) + (x.fora || 0), max = Math.max(4, ...serie.map(tot)), passo = max <= 6 ? 2 : max <= 14 ? 5 : max <= 30 ? 10 : Math.ceil(max / 30) * 10, teto = Math.ceil(max / passo) * passo, linhas = []; for (let v = passo; v <= teto; v += passo) linhas.push(v);
  const canais = [["ml", "s1", "Mercado Livre"], ["shopee", "s2", "Shopee"], ["fora", "s3", "Fora dos sites"]].map(([k, c, nome]) => ({k, c, nome, n: serie.reduce((s, x) => s + (x[k] || 0), 0)})), vistos = canais.filter(c => c.n > 0);
  return h`<div class="barras" data-barras role="img" aria-label="Unidades vendidas por dia nos últimos 30 dias. Os números estão na tabela logo abaixo."><div class="regua" aria-hidden="true">${linhas.map(v => h`<span style="bottom:${(v / teto) * 100}%"><em>${v}</em></span>`)}<span style="bottom:0"></span></div>
      <div class="dias">${serie.map((x, i) => h`<div class="alvo" data-i="${i}"><span class="pilha" style="--a:${(tot(x) / teto) * 100}%;--i:${i}">${canais.map(c => x[c.k] > 0 && h`<i class="${c.c}" style="flex-grow:${x[c.k]}"></i>`)}</span></div>`)}</div></div>
    <div class="eixo-dias" aria-hidden="true">${[0, 7, 14, 21, 29].map(i => h`<span>${i === 29 ? "hoje" : diaCurto(serie[i].dia)}</span>`)}</div>
    <div class="pe-grafico">${vistos.length > 0 && h`<div class="legenda">${vistos.map(c => h`<span><i class="${c.c}"></i>${c.nome} <b>${n0(c.n)}</b></span>`)}</div>`}<details class="tabela"><summary>Tabela</summary><div><table><thead><tr>${["Dia", "Mercado Livre", "Shopee", "Fora"].map(t => h`<th>${t}</th>`)}</tr></thead><tbody>${[...serie].reverse().map(x => h`<tr>${[diaCurto(x.dia), x.ml || 0, x.shopee || 0, x.fora || 0].map(v => h`<td>${v}</td>`)}</tr>`)}</tbody></table></div></details></div>`;
}

const FILTROS = {todos: ["Todos", p => p.ativo], baixo: ["No mínimo", p => p.ativo && p.minimo > 0 && p.mostra <= p.minimo], zerado: ["Zerados", p => p.ativo && p.disp <= 0], kit: ["Kits", p => p.ativo && p.tipo === "kit"], semsite: ["Sem anúncio", p => p.ativo && !p.anuncios.length], arquivo: ["Arquivados", p => !p.ativo]};
function achar(d, q, lista = d.ativos) {
  const t = semAcento(q).trim(); if (!t) return lista;
  const partes = t.split(/\s+/); return lista.filter(p => { const s = semAcento(`${p.nome} ${p.sku} ${p.ean || ""} ${p.local || ""} ${p.fornecedor || ""}`); return partes.every(x => s.includes(x)); });
}
function telaProdutos(d) {
  return h`<header class="cabeca linha espalha"><h1>Produtos</h1><div class="linha"><button class="btn so" data-a="colar" aria-label="Colar de uma planilha" title="Colar de uma planilha">${ic("planilha")}</button><button class="btn forte" data-a="novo-produto">${ic("mais")}Novo</button></div></header>
    <div class="empilha"><div class="linha"><div class="busca" style="flex:1">${ic("busca")}<input class="entra" id="q-produtos" type="search" placeholder="Nome, código ou prateleira" aria-label="Procurar produto" value="${E.filtro.q}" autocomplete="off"></div>${botaoCamera("camera-produtos")}</div>
    <div class="escolhas" role="group" aria-label="Mostrar">${Object.entries(FILTROS).map(([k, [nome, f]]) => { const n = k === "semsite" && !d.contas.length ? 0 : d.produtos.filter(f).length; return (n > 0 || k === "todos" || k === E.filtro.tipo) && h`<button data-a="filtrar" data-tipo="${k}" aria-pressed="${E.filtro.tipo === k}">${nome}<b>${n}</b></button>`; })}</div>
    <div id="quadro">${quadro(d)}</div></div>`;
}
function quadro(d) {
  const l = achar(d, E.filtro.q, d.produtos.filter(FILTROS[E.filtro.tipo][1]));
  if (!l.length) return h`<div class="painel vazio"><span class="foto">${desenho("caixa")}</span><h2>Nada por aqui</h2><p>${E.filtro.q ? `Nenhum produto com "${E.filtro.q}".` : "Nenhum produto nesta lista."}</p></div>`;
  return h`<div class="quadro ${d.contas.length ? "" : "sem-loja"}"><div class="titulos" aria-hidden="true"><span>Produto</span><span>Quanto dura</span><span>Em casa</span><span>Nas lojas</span><span>30 dias</span></div>${l.slice(0, 300).map(p => h`<button class="item ${p.estado} ${p.ativo ? "" : "arquivado"}" data-a="abrir-produto" data-id="${p.id}">${figura(p)}<span class="quem"><span class="nome">${p.nome}</span><span class="sku">${p.sku}${p.local && ` · ${p.local}`}</span></span>
    <span class="cobre">${nivel(p, d)}<span>${dura(p, true)}</span></span><span class="casa"><span data-k="p-${p.id}">${n0(p.mostra)}</span><small>${rotuloCasa(p)}</small></span>
    <span class="sites">${p.anuncios.length ? p.anuncios.map(a => selo(a)) : h`<span class="selo nada">sem anúncio</span>`}</span><span class="giro">${n0(p.v.d30)}</span></button>`)}</div>${l.length > 300 && h`<p class="fraco" style="padding:12px">Mostrando 300 de ${n0(l.length)}. Use a busca para achar os outros.</p>`}`;
}
function selo(a) {
  const c = E.d.conta.get(a.conta_id), s = a.sit, muda = s.para !== null && s.para !== undefined && s.n !== s.para && !s.full;
  return h`<span class="selo ${s.cor}" title="${nomeConta(c)}: ${s.txt}">${canal(c.canal, "p")}${s.full && "Full "}<span data-k="a-${a.id}">${s.n === null || s.n === undefined ? "?" : n0(s.n)}</span>${muda && ` → ${n0(s.para)}`}${s.cor === "ok" ? ic("certo") : s.cor === "critico" ? ic("alerta") : s.cor === "pendente" ? ic("espera") : s.observa && ic("olho")}</span>`;
}

// ---------------- movimentar
const podeLer = () => !CFG.so_teste && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
const botaoCamera = a => podeLer() && h`<button class="btn so" data-a="${a}" aria-label="Ler código de barras" title="Ler código de barras">${ic("camera")}</button>`;
function telaMovimentar(d) {
  const m = E.mov, un = m.linhas.reduce((s, l) => s + (Number(l.qtd) || 0), 0), n = m.linhas.length, contando = m.tipo === "contagem", temSeparar = contando && m.linhas.some(l => d.porId.get(l.id)?.separar);
  return h`<header class="cabeca"><h1>Movimentar</h1><p>${{entrada: "Chegou mercadoria. O custo entra na média do produto.", saida: "Saiu sem ser por um dos sites. Venda do Mercado Livre e da Shopee baixa sozinha.", contagem: "Conte a prateleira e digite o que achou. O sistema lança só a diferença."}[m.tipo]}</p></header><div class="dupla"><div class="empilha">
    <div class="trio" role="group" aria-label="Tipo">${[["entrada", "Entrada", "entra"], ["saida", "Saída", "sai"], ["contagem", "Contagem", "contar"]].map(([k, t, i]) => h`<button data-a="mov-tipo" data-tipo="${k}" aria-pressed="${m.tipo === k}">${ic(i)}${t}</button>`)}</div>
    <div class="linha"><div class="busca" style="flex:1">${ic("busca")}<input class="entra" id="q-mov" type="search" placeholder="Procurar produto" aria-label="Procurar produto" autocomplete="off" value="${m.q}"></div>${botaoCamera("camera-mov")}</div>
    <div id="sug">${sugestoes(d)}</div>
    ${n > 0 && h`<ul class="linhas-mov">${m.linhas.map(l => linhaMov(d, l, m))}</ul>`}
    ${n > 0 && !contando && h`<div class="grade"><div class="campo meia"><label for="mov-como">${m.tipo === "entrada" ? "De onde veio" : "Por que saiu"}</label><select class="entra" id="mov-como">${(m.tipo === "entrada" ? [["compra", "Compra"], ["devolucao", "Devolução de cliente"]] : [["venda", "Venda fora dos sites"], ["perda", "Perda ou avaria"], ["uso", "Uso próprio"], ["fornecedor", "Devolvi ao fornecedor"], ["outro", "Outro motivo"]]).map(([k, t]) => h`<option value="${k}" ${m.como === k ? "selected" : ""}>${t}</option>`)}</select></div>
      <div class="campo meia"><label for="mov-motivo">${m.tipo === "entrada" ? "Nota ou fornecedor" : "Observação"}</label><input class="entra" id="mov-motivo" maxlength="160" placeholder="opcional" value="${m.motivo}"></div></div>`}
    ${temSeparar && h`<label class="marca-op recado info"><input type="checkbox" id="mov-descontar" ${m.descontar ? "checked" : ""}><span>Contei também o que já foi vendido e ainda não saiu de casa. <b>Deixe marcado</b> para o sistema descontar essas unidades.</span></label>`}
    ${n > 0 && h`<div class="fixo"><button class="btn forte cheio" data-a="mov-confirmar">${contando ? `Salvar contagem de ${pl(n, "produto", "produtos")}` : `${m.tipo === "entrada" ? "Dar entrada" : "Dar saída"}: ${pl(un, "unidade", "unidades")}`}</button></div>`}
    ${!n && h`<div class="painel vazio so-mesa"><span class="foto">${desenho("caixa")}</span><h2>Procure o produto acima</h2><p>Dá para juntar vários no mesmo lançamento.</p></div>`}</div>
    <section class="painel ${n || m.q ? "so-mesa" : ""}"><header><h2>Lançados à mão</h2></header>${fatosManuais(d)}</section></div>`;
}
const opcaoProduto = (p, atributos) => h`<button ${atributos}>${figura(p, "p")}<span><b>${p.nome}</b><span class="fraco">${p.sku}</span></span><span class="vale">${n0(p.mostra)}</span></button>`;
function sugestoes(d) {
  const m = E.mov; if (!m.q.trim()) return "";
  const l = achar(d, m.q).filter(p => !m.linhas.some(x => x.id === p.id) && !(m.tipo === "contagem" && p.tipo === "kit")).slice(0, 8);
  return l.length ? h`<div class="sugestoes">${l.map(p => opcaoProduto(p, h`data-a="mov-por" data-id="${p.id}"`))}</div>`
    : h`<p class="recado">Nenhum produto com "${m.q}". <button class="btn leve curto" data-a="novo-produto" data-nome="${m.q}">Cadastrar</button></p>`;
}
function linhaMov(d, l, m) {
  const p = d.porId.get(l.id);
  return h`<li>${figura(p, "p")}<div><b>${p.nome}</b><span class="fraco">${m.tipo === "contagem" ? `o sistema tem ${n0(p.saldo)}${p.separar ? ` e mais ${n0(p.separar)} para enviar` : ""}` : `${p.sku} · tem ${n0(p.mostra)}`}</span></div><button class="btn so leve" data-a="mov-tirar" data-id="${p.id}" aria-label="Tirar ${p.nome} da lista">${ic("x")}</button>
    <div class="ajuste">${m.tipo === "contagem" ? h`<div class="campo" style="flex:1"><label for="q-${p.id}">Quantas você contou</label><input class="entra num" id="q-${p.id}" data-mov="qtd" data-id="${p.id}" type="number" inputmode="numeric" min="0" value="${l.qtd}"></div>`
      : h`${passo(`q-${p.id}`, l.qtd, {min: 1, dados: h`data-mov="qtd" data-id="${p.id}"`, rotulo: `Quantidade de ${p.nome}`})}${m.tipo === "entrada" && m.como === "compra" && p.tipo !== "kit" && h`<div class="custo"><label class="fraco" for="c-${p.id}">custo un.</label><input class="entra num" id="c-${p.id}" data-mov="custo" data-id="${p.id}" inputmode="decimal" placeholder="${p.custo === null ? "R$" : String(p.custo).replace(".", ",")}" value="${l.custo}"></div>`}`}</div></li>`;
}
const passo = (id, v, {min = 0, max = 99999, dados = "", rotulo = "Quantidade", nome = ""} = {}) => h`<span class="passo"><button type="button" data-a="passo" data-d="-1" aria-label="Menos">${ic("menos")}</button><input id="${id}" name="${nome}" type="number" inputmode="numeric" min="${min}" max="${max}" value="${v}" aria-label="${rotulo}" ${dados}><button type="button" data-a="passo" data-d="1" aria-label="Mais">${ic("mais")}</button></span>`;
function fatosManuais(d) { const l = d.movimentos.filter(m => !m.pedido_id && !["venda", "cancelamento"].includes(m.tipo)).slice(0, 8); return fatos(d, l); }

// ---------------- canais
const linhaMenu = (a, icone, t, s, cor = "info") => h`<button type="button" data-a="${a}">${tile(cor, icone)}<span><b>${t}</b><span class="fraco">${s}</span></span>${ic("seta")}</button>`;
const escolhasDeLoja = () => h`<div class="escolher"><button data-a="passo-a-passo" data-canal="ml">${canal("ml", "g")}<span><b>Mercado Livre</b><span class="fraco">Precisa do login principal da loja</span></span>${ic("seta")}</button><button data-a="passo-a-passo" data-canal="shopee">${canal("shopee", "g")}<span><b>Shopee</b><span class="fraco">Precisa de CNPJ e inscrição estadual</span></span>${ic("seta")}</button></div>`;
function telaCanais(d) {
  const outros = d.anuncios.filter(a => a.ignorar && a.status !== "fechado").length;
  return h`<header class="cabeca linha espalha"><div><h1>Lojas</h1>${!d.contas.length && h`<p>Você liga cada loja uma vez. Depois disso, a venda em uma baixa o estoque das outras sozinha.</p>`}</div>${d.contas.length > 0 && h`<button class="btn" data-a="nova-conta">${ic("mais")}Ligar loja</button>`}</header>
    ${!d.contas.length ? h`<div class="limite vazio-lojas">${escolhasDeLoja()}</div>` : h`<div class="contas">${d.contas.map(c => cartaoConta(d, c))}</div>`}
    ${d.soltos.length > 0 && h`<section class="painel" id="soltos" style="margin-top:18px"><header><h2>Anúncios sem produto</h2><span class="contador">${d.soltos.length}</span></header><ul class="soltos">${d.soltos.slice(0, 60).map(a => { const v = d.sem_vinculo.filter(p => p.conta_id === a.conta_id && p.itens.some(i => i.ext_id === a.ext_id && i.var_id === a.var_id)).length;
      return h`<li><span class="com-selo">${figura({nome: a.titulo, anuncios: [a]}, "p")}${canal(d.conta.get(a.conta_id).canal, "p")}</span><div><b>${tituloAnuncio(a)}</b><span class="fraco">${a.sku_site || a.ext_id} · mostra ${n0(a.sit.n ?? 0)}</span>${v > 0 && h`<span class="estado critico" style="display:flex">${pl(v, "venda esperando", "vendas esperando")}</span>`}</div><button class="btn tom curto" data-a="ligar" data-id="${a.id}">Ligar</button></li>`; })}</ul>
      ${d.soltos.length > 1 && h`<div class="corpo" style="border-top:1px solid var(--linha)"><button class="btn cheio" data-a="virar-todos">Criar um produto para cada um</button></div>`}</section>`}
    ${outros > 0 && h`<p class="fraco" style="margin-top:14px">${pl(outros, "anúncio está fora do controle", "anúncios estão fora do controle")}. <button class="btn leve curto" data-a="ver-ignorados">Ver</button></p>`}`;
}
function cartaoConta(d, c) {
  const l = d.anuncios.filter(a => a.conta_id === c.id && a.status !== "fechado"), ligados = l.filter(a => a.produto_id), dif = ligados.filter(a => a.sit.para !== undefined && a.sit.para !== null && a.sit.n !== a.sit.para && !a.sit.full).length, unica = d.contas.filter(x => x.canal === c.canal).length === 1;
  const cor = !c.ligada ? "" : c.erro || c.freio ? "critico" : c.modo === "ativo" ? "ok" : "info";
  return h`<section class="painel ${cor}"><div class="conta-cab">${canal(c.canal, "g")}<div><h2>${c.apelido}</h2><span class="fraco">${c.nome_loja || (c.ligada ? NOMES[c.canal] : "falta autorizar")}</span></div><span class="sinal ${cor}">${!c.ligada ? "desligada" : c.erro ? "parada" : c.freio ? "esperando você" : c.modo === "ativo" ? "enviando" : "observando"}</span></div>
    <div class="corpo empilha">${c.erro && h`<p class="recado critico">${c.erro}</p>`}${c.freio && h`<p class="recado critico">${pl(c.freio, "anúncio iria", "anúncios iriam")} a zero de uma vez. Confira antes de enviar.</p>`}
      <dl class="trio-dados"><div><dt>Anúncios ligados</dt><dd>${n0(ligados.length)} de ${n0(l.length)}</dd></div><div><dt>Última leitura</dt><dd>${c.lido_ate ? faz(c.lido_ate) : "—"}</dd></div><div><dt>${unica ? "Vendeu em 30 dias" : "Fora do ar"}</dt><dd>${unica ? `${n0(d.serie.reduce((s, x) => s + (x[c.canal] || 0), 0))} un.` : n0(l.filter(a => a.status !== "ativo").length)}</dd></div></dl>
      ${!c.ligada ? h`<button class="btn forte" data-a="abrir-conta" data-id="${c.id}">Autorizar</button>`
        : c.freio ? h`<button class="btn forte" data-a="previa" data-id="${c.id}">Conferir e decidir</button>`
        : c.modo !== "ativo" ? h`<p class="suave peq">A ferramenta lê anúncios e vendas, mas não muda nada na loja. ${dif ? `Se ligar o envio, ${pl(dif, "anúncio muda", "anúncios mudam")} de quantidade.` : ""}</p><button class="btn forte" data-a="previa" data-id="${c.id}">Ver o que mudaria</button>` : ""}
      <div class="linha"><button class="btn curto" style="flex:1" data-a="ler-conta" data-id="${c.id}" ${c.ligada ? "" : "disabled"}>${ic("ler")}Ler agora</button><button class="btn curto" style="flex:1" data-a="abrir-conta" data-id="${c.id}">${ic("ajustes")}Ajustar</button></div></div></section>`;
}

// ---------------- comprar
function listaCompra(d) {
  const dias = E.dias ?? d.ajustes.dias_compra;
  return d.ativos.filter(p => p.tipo === "simples").map(p => { const falta = p.media * dias + (p.minimo || 0) - Math.max(0, p.saldo), q = p.media > 0 ? Math.max(0, Math.ceil(falta - 1e-9)) : p.saldo < p.minimo ? p.minimo - Math.max(0, p.saldo) : 0;
    return {p, q, cor: p.saldo <= 0 || (p.dura !== null && p.dura < 7) ? "critico" : p.saldo <= p.minimo || (p.dura !== null && p.dura < dias / 2) ? "pendente" : ""}; }).filter(x => x.q > 0).sort((a, b) => (a.p.dura ?? 999) - (b.p.dura ?? 999));
}
function telaComprar(d) {
  const dias = E.dias ?? d.ajustes.dias_compra, l = listaCompra(d), total = l.reduce((s, x) => s + x.q * (x.p.custo || 0), 0), semCusto = l.filter(x => x.p.custo === null).length;
  return h`<div class="tela-comprar ${l.length ? "" : "limite"}"><div class="col"><section class="resumo o1"><h1>${l.length ? `Comprar ${pl(l.length, "produto", "produtos")}` : "Nada para comprar agora"}</h1>${l.length > 0 && h`<div class="total" style="--l:${reais0(total).length}">${reais0(total)}</div>`}<p>${l.length ? `${pl(l.reduce((s, x) => s + x.q, 0), "unidade", "unidades")} a custo, no ritmo de vendas do último mês.${semCusto > 0 ? ` ${pl(semCusto, "produto está", "produtos estão")} sem custo e fora dessa soma.` : ""}` : `O que você tem cobre ${dias} dias no ritmo do último mês.`}</p>
      <div class="para-dias" role="group" aria-label="Ter estoque para quantos dias"><span>Ter estoque para quantos dias</span><div>${[15, 30, 45, 60, 90].map(n => h`<button data-a="dias" data-n="${n}" aria-pressed="${dias === n}" aria-label="${n} dias">${n}</button>`)}</div></div></section>
    ${l.length > 0 && h`<div class="linha quebra o3"><button class="btn forte" style="flex:1" data-a="copiar-compra">${ic("copiar")}Copiar lista</button><button class="btn" style="flex:1" data-a="compra-chegou">${ic("entra")}Dar entrada nela</button></div>`}
    <p class="fraco o4">A conta usa as vendas dos últimos 30 dias, em todos os sites, incluindo o que saiu dentro de kits. Ela não conhece promoção nem data especial: ajuste antes de fechar o pedido.</p></div>
    ${l.length > 0 && h`<div class="quadro o2"><div class="titulos compra-titulos" aria-hidden="true"><span>Produto</span><span>Quanto tem</span><span>Comprar</span></div>${l.map(({p, q, cor}) => h`<div class="compra">${figura(p)}<div><h3>${p.nome}</h3><p class="fraco"><span class="${cor}">${p.saldo <= 0 ? "acabou" : `tem ${n0(p.saldo)}`}${p.media > 0 && p.saldo > 0 ? `, ${dura(p)}` : ""}</span><br>${p.media > 0 ? `vende ${n1(p.media)} por dia` : `mínimo ${n0(p.minimo)}`}${p.fornecedor ? ` · ${p.fornecedor}` : ""}</p></div><span class="cobre">${nivel(p, d, true)}</span><div class="n">${n0(q)} un.<small>${p.custo !== null ? reais0(q * p.custo) : "sem custo"}</small></div></div>`)}</div>`}</div>`;
}

// ------------------------------------------------------------------ folhas
const FOLHAS = {
  produto({id}) {
    const d = E.d, p = d.porId.get(id); if (!p) return null; const kit = p.tipo === "kit", partes = d.kit_itens.filter(k => k.kit_id === id), dias = E.dias ?? d.ajustes.dias_compra;
    return {titulo: p.nome, corpo: h`<div class="capa">${figura(p, "g")}<div class="grande"><div class="n"><span data-k="f-${p.id}">${n0(p.mostra)}</span><small>${kit ? "dá para montar com o que há em casa" : "em casa"}</small></div><div class="etiquetas"><span class="etiqueta">${p.sku}</span>${p.local && h`<span class="etiqueta">${ic("local")}${p.local}</span>`}${p.estado === "critico" ? h`<span class="sinal critico">${p.saldo < 0 ? "negativo" : "acabou"}</span>` : p.minimo > 0 && p.mostra <= p.minimo && h`<span class="sinal pendente">no mínimo</span>`}</div></div></div>
      <div class="cobertura">${nivel(p, d)}<p><b>${dura(p).replace(/^./, x => x.toUpperCase())}</b><span>${p.media > 0 ? `vende ${n1(p.media)} por dia` : p.minimo > 0 && `mínimo ${n0(p.minimo)}`}</span></p></div>
      ${p.ativo ? h`<div class="acoes">${!kit && h`<button class="btn" data-a="mover-este" data-tipo="entrada" data-id="${id}">${ic("entra")}Entrada</button><button class="btn" data-a="mover-este" data-tipo="saida" data-id="${id}">${ic("sai")}Saída</button><button class="btn" data-a="contar" data-id="${id}">${ic("contar")}Contar</button>`}<button class="btn" data-a="editar" data-id="${id}">${ic("lapis")}Editar</button></div>` : h`<p class="recado">Produto arquivado. <button class="btn curto leve" data-a="desarquivar" data-id="${id}">Trazer de volta</button></p>`}
      ${kit && h`<section class="empilha"><h3>O que vai no kit</h3><div class="sugestoes">${partes.map(k => { const c = d.porId.get(k.componente_id); return h`<button data-a="abrir-produto" data-id="${c.id}">${figura(c, "p")}<span><b>${n0(k.qtd)} × ${c.nome}</b><span class="fraco">${c.sku}</span></span><span class="vale">${n0(c.saldo)}</span></button>`; })}</div></section>`}
      <section class="empilha"><h3>Onde está à venda</h3>${p.anuncios.length ? h`<ul class="lojas">${p.anuncios.map(a => { const c = d.conta.get(a.conta_id), s = a.sit; return h`<li class="loja ${s.cor === "ok" ? "" : s.cor}"><div class="alto">${canal(c.canal)}<div class="meio"><b>${nomeConta(c)}${a.logistica === "full" && " Full"}</b><span class="fraco">${tituloAnuncio(a)}${a.preco !== null && ` · ${reais(a.preco)}`}</span>${a.fator > 1 && h`<span class="fraco" style="display:block;color:var(--tinta-1)">Cada venda leva ${n0(a.fator)}.</span>`}</div><span class="dado"><span data-k="fa-${a.id}">${s.n === null || s.n === undefined ? "?" : n0(s.n)}</span>${s.para !== undefined && s.para !== null && s.para !== s.n && !s.full && ` → ${n0(s.para)}`}</span></div><div class="linha espalha pe-loja"><span class="estado ${s.cor}">${s.txt}</span><span class="linha">${a.erro && h`<button class="btn curto" data-a="tentar" data-id="${a.id}">Tentar de novo</button>`}${a.link && h`<a class="btn curto leve" href="${a.link}" target="_blank" rel="noopener">Abrir</a>`}<button class="btn curto leve" data-a="ligar" data-id="${a.id}">Trocar</button></span></div></li>`; })}</ul>` : h`<p class="recado">Nenhum anúncio ligado a este produto.</p>`}</section>
      <section class="empilha" style="gap:6px"><h3>Números</h3><dl class="ficha">${[["À venda agora", n0(p.disp)], !kit && ["Reserva fora dos sites", n0(p.reserva_real)], ["Avisar com", p.minimo ? `${n0(p.minimo)} ou menos` : "sem aviso"], ["Vendidas em 30 dias", n0(p.v.d30)], !kit && ["Para enviar", n0(p.separar)], !kit && ["Custo médio", reais(p.custo)], !kit && p.custo !== null && ["Valor em casa", reais(p.custo * Math.max(0, p.saldo))], p.fornecedor && ["Fornecedor", p.fornecedor], p.ean && ["Código de barras", p.ean]].filter(Boolean).map(([t, v]) => h`<div><dt>${t}</dt><dd>${v}</dd></div>`)}</dl>${p.obs && h`<p class="recado">${p.obs}</p>`}</section>
      <section class="empilha"><h3>${kit ? "Movimentos dos componentes" : "Movimentos"}</h3><div id="historia">${E.folha?.historia ? historia(E.folha.historia) : h`<p class="fraco">Buscando…</p>`}</div></section>`};
  },
  editar({id, classe = "simples", nome = "", itens}) {
    const d = E.d, p = id ? d.porId.get(id) : null, kit = (p?.tipo || classe) === "kit", v = (k, x = "") => p?.[k] ?? x, l = itens || (p ? d.kit_itens.filter(k => k.kit_id === id).map(k => ({id: k.componente_id, qtd: k.qtd})) : []); E.folha.itens = l;
    return {titulo: p ? "Editar produto" : kit ? "Novo kit" : "Novo produto", form: "salvar-produto", rodape: h`<button type="button" class="btn" data-a="fechar">Cancelar</button><button class="btn forte">${p ? "Salvar" : kit ? "Criar kit" : "Cadastrar"}</button>`,
      corpo: h`${!p && h`<div class="trio" role="group" aria-label="O que é">${[["simples", "Produto"], ["kit", "Kit"]].map(([k, t]) => h`<button type="button" data-a="tipo-novo" data-tipo="${k}" aria-pressed="${kit === (k === "kit")}">${t}</button>`)}</div>`}
      <div class="grade">${campo("nome", "Nome", v("nome", nome), {toda: true, exige: true, max: 200})}${campo("sku", "Código (SKU)", v("sku"), {dica: p ? "" : "Use o mesmo código do anúncio e a ligação é automática. Vazio: o sistema cria um.", mono: true, max: 60})}${!kit && campo("ean", "Código de barras", v("ean"), {mono: true, modo: "numeric", max: 14})}
        ${!p && !kit && campo("saldo_inicial", "Quantos há em casa", "", {meia: true, mono: true, modo: "numeric"})}${!kit && campo("custo", "Custo por unidade", p?.custo !== null && p?.custo !== undefined ? String(p.custo).replace(".", ",") : "", {meia: true, mono: true, modo: "decimal", ph: "R$"})}${campo("minimo", "Avisar quando chegar a", v("minimo", ""), {meia: Boolean(p) || kit, mono: true, modo: "numeric", ph: "0"})}
        ${!kit && campo("reserva", "Reserva fora dos sites", v("reserva", ""), {mono: true, modo: "numeric", ph: String(d.ajustes.reserva_padrao), dica: "Unidades que os sites não veem. Protege de duas vendas ao mesmo tempo."})}${!kit && campo("local", "Prateleira", v("local"), {meia: true, max: 60})}${campo("fornecedor", "Fornecedor", v("fornecedor"), {meia: true, max: 120})}</div>
      ${kit && h`<section class="empilha"><h3>O que vai no kit</h3><div id="partes">${partesKit()}</div></section>`}
      <div class="campo"><label for="f-obs">Observação</label><textarea class="entra" id="f-obs" name="obs" maxlength="500" rows="2">${v("obs")}</textarea></div>
      ${p && h`<button type="button" class="btn risco" data-a="arquivar" data-id="${id}">Arquivar produto</button>`}`};
  },
  contar({id}) {
    const p = E.d.porId.get(id);
    return {titulo: "Contar", form: "salvar-contagem", rodape: h`<button type="button" class="btn" data-a="fechar">Cancelar</button><button class="btn forte">Salvar contagem</button>`,
      corpo: h`<div class="linha" style="gap:14px">${figura(p)}<div><b>${p.nome}</b><p class="suave peq">O sistema tem <b>${n0(p.saldo)}</b> em casa${p.separar > 0 && h` e mais <b class="dado">${n0(p.separar)}</b> ${p.separar === 1 ? "vendida que ainda não saiu" : "vendidas que ainda não saíram"}`}.</p></div></div>${campo("contado", "Quantas você contou", "", {mono: true, modo: "numeric", exige: true, foco: true})}
      ${p.separar > 0 && h`<label class="marca-op recado info"><input type="checkbox" name="descontar" checked><span>Contei junto o que já foi vendido e ainda está aqui. <b>Deixe marcado</b> para o sistema descontar.</span></label>`}`};
  },
  ligar({id, q = ""}) {
    const d = E.d, a = d.anuncios.find(x => x.id === id), c = d.conta.get(a.conta_id), p = a.produto_id && d.porId.get(a.produto_id);
    return {titulo: "Ligar anúncio a um produto", corpo: h`<div class="recado linha" style="gap:13px">${canal(c.canal)}<div><b>${tituloAnuncio(a)}</b><div class="fraco">${a.sku_site || a.ext_id}${p && ` · hoje: ${p.nome}`}</div></div></div>
      <div class="campo"><label for="lig-fator">Cada venda deste anúncio leva</label><div class="linha">${passo("lig-fator", a.fator || 1, {min: 1, max: 1000, rotulo: "Unidades por venda"})}<span class="suave peq">un. do produto</span></div></div>
      <div class="busca">${ic("busca")}<input class="entra" id="q-ligar" type="search" placeholder="Procurar produto" aria-label="Procurar produto" autocomplete="off" value="${q}"></div><div id="sug-ligar">${sugestoesLigar(a, q)}</div>
      ${!p && h`<div class="empilha"><button class="btn" data-a="virar-um" data-id="${id}">Criar produto a partir deste anúncio</button><button class="btn leve" data-a="ignorar" data-id="${id}">Deixar este anúncio fora do controle</button></div>`}${p && h`<button class="btn risco" data-a="soltar" data-id="${id}">Soltar deste produto</button>`}`};
  },
  previa({id, plano}) {
    const c = E.d.conta.get(id), zera = plano?.filter(x => x.de > 0 && x.para === 0) || [], resto = plano?.filter(x => !(x.de > 0 && x.para === 0)) || [], ativa = c.modo === "ativo";
    const bloco = (t, l, cor) => l.length > 0 && h`<section class="empilha"><h3>${t}</h3><ul class="lojas">${l.slice(0, 80).map(x => h`<li class="loja ${cor}"><div class="alto"><span class="meio peq">${x.titulo}${x.variacao ? ` (${x.variacao})` : ""}</span><span class="dado">${x.de === null ? "?" : n0(x.de)} → ${n0(x.para)}</span></div></li>`)}</ul>${l.length > 80 && h`<p class="fraco">e mais ${n0(l.length - 80)}.</p>`}</section>`;
    return {titulo: ativa ? "Antes de enviar" : `Ligar o envio para ${nomeConta(c)}`, rodape: plano && h`<button class="btn" data-a="fechar">Agora não</button><button class="btn forte" data-a="${ativa ? "liberar" : "ativar"}" data-id="${id}">${ativa ? "Enviar mesmo assim" : "Ligar o envio"}</button>`,
      corpo: !plano ? h`<p class="suave">Calculando…</p>` : h`<p class="suave">${plano.length ? `${pl(plano.length, "anúncio muda", "anúncios mudam")} de quantidade. ` : "Os anúncios ligados já mostram a quantidade certa. "}Daqui em diante, o número que vale é o da ferramenta: se alguém mudar no site, ela corrige.</p>
        ${zera.length > 0 && h`<p class="recado critico">${pl(zera.length, "anúncio vai", "anúncios vão")} a zero, e o site pausa quem está zerado. Se isso não está certo, faça a contagem antes.</p>`}${bloco("Vão a zero", zera, "critico")}${bloco("Mudam de quantidade", resto, "")}`};
  },
  conta({id, canal: qual}) {
    const c = id ? E.d.conta.get(id) : null, k = c?.canal || qual, ml = k === "ml", e = enderecos(), teste = E.porta.teste;
    const copiar = (t, v) => h`<div class="copiar"><span><small>${t}</small>${v}</span><button type="button" class="btn so leve" data-a="copiar" data-texto="${v}" aria-label="Copiar ${t}">${ic("copiar")}</button></div>`;
    return {titulo: c ? (c.ligada ? "Ajustar loja" : `Ligar ${c.apelido}`) : `Ligar ${NOMES[k]}`, form: "salvar-conta", rodape: h`<button type="button" class="btn" data-a="fechar">Fechar</button><button class="btn forte" ${teste ? "disabled" : ""}>${c?.ligada ? "Salvar" : "Salvar e autorizar"}</button>`,
      corpo: h`<div class="linha" style="gap:14px">${canal(k, "g")}<div><b>${c?.ligada ? c.apelido : "Três passos, uma vez só"}</b><p class="fraco">${c?.ligada ? c.nome_loja || "loja ligada" : "No fim, a loja entra no mesmo estoque"}</p></div></div>${teste && h`<p class="recado info">Este é o caminho de verdade, só para você ver. No modo de teste nada é ligado.</p>`}${c?.erro && h`<p class="recado critico">${c.erro}</p>`}
      ${(!c?.ligada || c?.erro) && h`<ol class="passos">
        ${ml ? h`<li><div><h3>Antes de começar</h3><ul><li>Entre no Mercado Livre com o <b>login principal</b> da loja. Login de colaborador não consegue autorizar.</li><li>Os dados do titular precisam estar validados.</li><li>Conta que nunca teve aplicativo preenche um <b>formulário que o Mercado Livre analisa</b>. É assim desde 24 de novembro de 2026, então peça cedo.</li></ul></div></li>
          <li><div><h3>Crie o aplicativo</h3><a class="btn curto" href="https://developers.mercadolivre.com.br/devcenter" target="_blank" rel="noopener">${ic("link")}Abrir o DevCenter</a>${copiar("URI de redirect", e.retornoML)}${copiar("URL de notificações", e.avisoML)}<ul><li>Permissões: leitura, escrita e acesso offline.</li><li>Tópicos: <b>orders_v2</b>, <b>items</b> e <b>shipments</b>.</li><li>Deixe o PKCE desligado.</li></ul></div></li>`
        : h`<li><div><h3>Antes de começar</h3><ul><li>A loja precisa de <b>CNPJ ativo</b>, inscrição estadual e pelo menos <b>1 venda concluída nos últimos 30 dias</b>.</li><li>Crie o perfil de desenvolvedor como vendedor (Registered Business Seller) e espere a aprovação.</li></ul></div></li>
          <li><div><h3>Crie o aplicativo</h3><a class="btn curto" href="https://open.shopee.com" target="_blank" rel="noopener">${ic("link")}Abrir a Open Platform</a>${copiar("Domínio de redirect", e.dominio)}<ul><li>Categoria: <b>Seller In House System</b>.</li><li>Em "Does this App require buyer PII access?", responda <b>não</b>. A ferramenta não usa dados do comprador, e assim a Shopee não exige endereço de internet fixo.</li><li>Clique em Go Live e copie o <b>Live</b> Partner ID e a <b>Live</b> API Partner Key.</li></ul></div></li>`}
        <li><div><h3>Cole aqui e autorize</h3><p class="suave peq">As chaves ficam guardadas só no servidor. Não mande por mensagem.</p></div></li></ol>`}
      <div class="grade">${campo("apelido", "Nome desta loja", c?.apelido || NOMES[k], {toda: true, max: 40})}${campo("app_id", ml ? "ID do aplicativo" : "Live Partner ID", c?.app_id || "", {mono: true, modo: "numeric"})}${campo("app_secret", ml ? "Chave secreta" : "Live API Partner Key", "", {mono: true, segredo: true, ph: c ? "guardada; preencha só para trocar" : ""})}</div>
      ${c && h`<div class="empilha">${c.ligada && h`<button type="button" class="btn" data-a="autorizar" data-id="${id}" ${teste ? "disabled" : ""}>Autorizar de novo</button>`}${c.ligada && c.modo === "ativo" && h`<button type="button" class="btn" data-a="pausar" data-id="${id}">Parar o envio (só observar)</button>`}${c.ligada && h`<button type="button" class="btn risco" data-a="desligar" data-id="${id}">Desligar esta loja</button>`}${!c.ligada && h`<button type="button" class="btn risco" data-a="apagar-conta" data-id="${id}">Apagar</button>`}</div>`}`};
  },
  escolherConta: () => ({titulo: "Qual loja ligar?", corpo: escolhasDeLoja()}),
  devolucoes() {
    const d = E.d; return {titulo: "Cancelados depois do envio", corpo: h`<p class="suave">Quando a mercadoria chegar de volta, diga se dá para vender de novo.</p>${d.a_conferir.length ? h`<ul class="lojas">${d.a_conferir.map(p => h`<li class="loja"><div class="linha" style="gap:13px;align-items:flex-start">${canal(d.conta.get(p.conta_id).canal)}<div><b>${p.itens.map(i => `${i.qtd} × ${d.porId.get(i.produto_id)?.nome || i.titulo}`).join(", ")}</b><div class="fraco">pedido ${p.ext_id} · ${quando(p.data)}</div></div></div><div class="linha quebra"><button class="btn forte" style="flex:1" data-a="voltou" data-id="${p.id}">Voltou boa, somar</button><button class="btn" style="flex:1" data-a="nao-voltou" data-id="${p.id}">Não voltou ou estragou</button></div></li>`)}</ul>` : h`<div class="tudo-certo recado ok">${tile("ok", "ok")}<b>Tudo conferido.</b></div>`}`};
  },
  ignorados: () => ({titulo: "Fora do controle", corpo: h`<ul class="lojas">${E.d.anuncios.filter(a => a.ignorar && a.status !== "fechado").map(a => h`<li class="loja"><b class="peq">${tituloAnuncio(a)}</b><div class="linha espalha"><span class="fraco">${nomeConta(E.d.conta.get(a.conta_id))}</span><button class="btn curto" data-a="deixar-de-ignorar" data-id="${a.id}">Trazer de volta</button></div></li>`)}</ul>`}),
  colar: () => ({titulo: "Colar de uma planilha", form: "conferir-colagem", rodape: h`<button type="button" class="btn" data-a="fechar">Cancelar</button><button class="btn forte">Conferir</button>`, corpo: h`<p class="suave">No Excel ou no Google Planilhas, selecione as linhas com o cabeçalho, copie e cole aqui. Nomes de coluna que eu entendo: <b>código</b>, <b>nome</b>, <b>saldo</b>, <b>custo</b>, <b>mínimo</b>, <b>código de barras</b>, <b>prateleira</b> e <b>fornecedor</b>.</p>
    <div class="campo"><label for="f-planilha">Linhas copiadas</label><textarea class="entra num" id="f-planilha" name="planilha" rows="8" placeholder="código	nome	saldo	custo&#10;POTE-1L	Pote hermético 1 L	24	11,90"></textarea></div><p class="fraco">Código que já existe é atualizado, e o saldo entra como contagem.</p>`}),
  colagem({linhas}) { return {titulo: `Conferir ${pl(linhas.length, "linha", "linhas")}`, rodape: h`<button class="btn" data-a="colar">Voltar</button><button class="btn forte" data-a="importar">Importar</button>`, corpo: h`<ul class="conferir">${linhas.slice(0, 40).map(l => { const ja = l.sku && E.d.produtos.find(p => p.sku === l.sku.trim().toUpperCase()); return h`<li>${figura({nome: l.nome || ja?.nome || "", anuncios: ja?.anuncios || []}, "p")}<span><b class="peq">${l.nome || ja?.nome || h`<span class="erro-campo">sem nome</span>`}</b><span class="fraco" style="display:block">${l.sku || "código novo"}${l.custo ? ` · custo ${l.custo}` : ""}${ja ? " · já existe, atualiza" : ""}</span></span><b>${l.saldo ?? "—"}</b></li>`; })}</ul>${linhas.length > 40 && h`<p class="fraco">e mais ${n0(linhas.length - 40)} linhas.</p>`}`}; },
  resultado({titulo, r}) { return {titulo, rodape: h`<button class="btn forte" data-a="fechar">Pronto</button>`, corpo: h`<dl class="ficha"><div><dt>Produtos novos</dt><dd class="dado">${n0(r.novos)}</dd></div><div><dt>Atualizados</dt><dd class="dado">${n0(r.atualizados)}</dd></div></dl>${r.erros.length > 0 && h`<p class="recado critico">${pl(r.erros.length, "linha ficou", "linhas ficaram")} de fora:</p><ul class="lojas">${r.erros.map(e => h`<li class="loja critico"><b class="peq">Linha ${e.linha}: ${e.nome}</b><span class="fraco">${e.motivo}</span></li>`)}</ul>`}`}; },
  ajustes({aparelhos}) {
    const d = E.d, teste = E.porta.teste;
    return {titulo: "Ajustes", form: "salvar-ajustes", rodape: h`<button type="button" class="btn" data-a="fechar">Fechar</button><button class="btn forte">Salvar</button>`, corpo: h`<div class="grade">${campo("reserva_padrao", "Reserva de cada produto", d.ajustes.reserva_padrao, {mono: true, modo: "numeric", dica: "Unidades que os sites não veem. Com 1, duas vendas no mesmo segundo não viram problema."})}${campo("dias_compra", "Comprar para quantos dias", d.ajustes.dias_compra, {mono: true, modo: "numeric"})}</div>
      <section class="empilha"><h3>Planilha e cópia</h3><div class="sugestoes menu">${linhaMenu("colar", "planilha", "Colar planilha", "Traz produtos do Excel ou do Google Planilhas")}${linhaMenu("baixar-planilha", "baixar", "Baixar planilha", "Produtos, saldos e custos")}${linhaMenu("baixar-copia", "guardar", "Cópia de segurança", "Produtos, movimentos, pedidos e anúncios")}</div></section>
      ${teste ? h`<section class="empilha"><h3>Modo de teste</h3><div class="sugestoes menu">${linhaMenu("recomecar", "refaz", "Recomeçar o teste", "Volta aos dados de exemplo. O que você muda fica só neste aparelho", "pendente")}</div></section>`
        : h`<section class="empilha"><h3>Aparelhos com acesso</h3>${aparelhos ? h`<ul class="lojas">${aparelhos.lista.map(a => h`<li class="loja"><div class="linha" style="gap:13px">${tile("", "aparelho")}<span style="flex:1;min-width:0"><b class="peq">${a.nome}</b>${a.id === aparelhos.eu && " (este)"}<span class="fraco" style="display:block">usado ${faz(a.visto)}</span></span>${a.id !== aparelhos.eu && h`<button type="button" class="btn curto risco" data-a="tirar-aparelho" data-id="${a.id}">Tirar</button>`}</div></li>`)}</ul>` : h`<p class="fraco">Buscando…</p>`}</section>
          <section class="empilha"><h3>Acesso</h3><div class="sugestoes menu">${linhaMenu("trocar-codigo", "chave", "Trocar o código da equipe", "Os outros aparelhos entram de novo")}${linhaMenu("sair", "sair", "Sair deste aparelho", "Pede o código na próxima vez", "critico")}</div></section>`}<p class="fraco dado">versão ${CFG.versao}</p>`};
  },
  codigo: () => ({titulo: "Trocar o código da equipe", form: "salvar-codigo", rodape: h`<button type="button" class="btn" data-a="fechar">Cancelar</button><button class="btn forte">Trocar</button>`, corpo: h`<p class="suave">Os outros aparelhos saem e precisam entrar com o código novo.</p>${campo("atual", "Código atual", "", {segredo: true, exige: true})}${campo("novo", "Código novo", "", {segredo: true, exige: true, dica: "Pelo menos 8 caracteres."})}`}),
  camera: () => ({titulo: "Ler código de barras", corpo: h`<video id="olho" playsinline muted style="width:100%;border-radius:var(--r);background:#000;aspect-ratio:4/3;object-fit:cover"></video><p class="suave peq">Aponte para o código de barras do produto.</p>`}),
  venda({anuncio, qtd = 1, etapas, feito}) {
    const d = E.d, l = d.anuncios.filter(a => a.produto_id && a.status !== "fechado" && (a.sit.n > 0)), a = l.find(x => x.id === anuncio) || l.find(x => d.conta.get(x.conta_id).canal === "shopee" && d.porId.get(x.produto_id).anuncios.length > 1) || l[0];
    if (etapas) return {titulo: "Venda simulada", corpo: h`<ol class="fluxo">${etapas.map(e => h`<li class="${e.estado}"><span class="marco">${e.k ? canal(e.k) : tile("info", "casa")}</span><div><b>${e.t}</b>${e.s && h`<div class="fraco">${e.s}</div>`}</div><span class="n">${e.n}</span></li>`)}</ol>${feito && h`<p class="recado ok">${feito.texto}</p>`}`,
      rodape: feito && h`<button class="btn" data-a="cancelar-venda">Cancelar essa venda</button><button class="btn forte" data-a="simular">Vender outra</button>`};
    if (!a) return {titulo: "Simular venda", corpo: h`<p>Nenhum anúncio de exemplo tem estoque agora. Dê entrada em algum produto.</p>`};
    E.folha.anuncio = a.id; const max = a.sit.n;
    return {titulo: "Simular venda", rodape: h`<button class="btn forte" data-a="vender">Vender</button>`, corpo: h`<p class="suave">Escolha o anúncio que um comprador de mentira vai comprar e veja o estoque andar.</p><div class="recado linha" style="gap:14px"><span class="com-selo">${figura(d.porId.get(a.produto_id))}${canal(d.conta.get(a.conta_id).canal, "p")}</span><div><b>${d.porId.get(a.produto_id).nome}</b><div class="fraco">${NOMES[d.conta.get(a.conta_id).canal]} · em casa ${n0(d.porId.get(a.produto_id).mostra)}</div></div></div><div class="campo"><label for="v-an">Anúncio</label><select class="entra" id="v-an">${["ml", "shopee"].map(k => h`<optgroup label="${NOMES[k]}">${l.filter(x => d.conta.get(x.conta_id).canal === k).map(x => h`<option value="${x.id}" ${x.id === a.id ? "selected" : ""}>${tituloAnuncio(x)}: ${x.sit.n}</option>`)}</optgroup>`)}</select></div>
      <div class="linha">${passo("v-qtd", Math.min(qtd, max), {min: 1, max})}<span class="suave peq">de ${n0(max)} que o anúncio mostra</span></div>`};
  },
};
const enderecos = () => { const e = E.d?.enderecos; if (e?.retornoML) return e; return {retornoML: `${CFG.servidor}/ml/retorno`, avisoML: `${CFG.servidor}/ml/aviso`, dominio: CFG.servidor.split("/")[2]}; };
function campo(nome, rotulo, valor, {toda, meia, exige, dica, mono, modo, ph, max, segredo, foco} = {}) { return h`<div class="campo ${toda ? "toda" : ""} ${meia ? "meia" : ""}"><label for="f-${nome}">${rotulo}</label><input class="entra ${mono ? "num" : ""}" id="f-${nome}" name="${nome}" value="${valor}" ${exige ? "required" : ""} ${modo ? h`inputmode="${modo}"` : ""} ${ph ? h`placeholder="${ph}"` : ""} ${max ? h`maxlength="${max}"` : ""} ${segredo ? h`type="password" autocomplete="off"` : h`autocomplete="off"`} ${foco ? "data-foco" : ""}>${dica && h`<span class="dica">${dica}</span>`}</div>`; }
function partesKit() { const l = E.folha.itens, d = E.d; return h`<div class="empilha">${l.map((x, i) => h`<div class="linha parte">${figura(d.porId.get(x.id), "p")}<b class="peq" style="flex:1;line-height:1.25">${d.porId.get(x.id)?.nome}</b>${passo(`k-${i}`, x.qtd, {min: 1, dados: h`data-parte="${i}"`})}<button type="button" class="btn so leve" data-a="tirar-parte" data-i="${i}" aria-label="Tirar">${ic("x")}</button></div>`)}<select class="entra" id="mais-parte" aria-label="Acrescentar item ao kit"><option value="">Acrescentar item…</option>${d.ativos.filter(p => p.tipo === "simples" && !l.some(x => x.id === p.id)).map(p => h`<option value="${p.id}">${p.nome} (${p.sku})</option>`)}</select></div>`; }
function sugestoesLigar(a, q) {
  const d = E.d, palavras = semAcento(tituloAnuncio(a)).split(/[^a-z0-9]+/).filter(x => x.length > 2), nota = p => { const s = semAcento(p.nome + " " + p.sku); return (a.ean && a.ean === p.ean ? 50 : 0) + palavras.filter(x => s.includes(x)).length; };
  const l = q.trim() ? achar(d, q) : d.ativos.map(p => [nota(p), p]).filter(x => x[0] > 0).sort((x, y) => y[0] - x[0]).map(x => x[1]);
  return l.length ? h`${!q.trim() && h`<p class="fraco" style="margin-bottom:8px">Mais parecidos</p>`}<div class="sugestoes">${l.slice(0, q.trim() ? 12 : 4).map(p => opcaoProduto(p, h`data-a="ligar-em" data-id="${a.id}" data-produto="${p.id}"`))}</div>` : h`<p class="fraco">${q.trim() ? "Nenhum produto com esse nome." : "Nenhum produto parecido. Procure acima ou crie um."}</p>`;
}
function historia(l) { const d = E.d, desfeitos = new Set(l.filter(m => m.estorno_de).map(m => m.estorno_de)); if (!l.length) return h`<p class="fraco">Nenhum movimento ainda.</p>`;
  return h`<div class="historia">${fatos(d, l, E.folha.kit)}</div>${(() => { const m = l.find(x => !x.pedido_id && ["entrada", "saida", "perda", "devolucao", "contagem"].includes(x.tipo) && !desfeitos.has(x.id)); return m && h`<button class="btn curto leve" style="margin-top:8px" data-a="estornar" data-id="${m.id}">${ic("volta")}Desfazer ${TIPOS[m.tipo].toLowerCase()} de ${sinal(m.qtd)} (${quando(m.em)})</button>`; })()}`; }

// ------------------------------------------------------------------ desenhar
const TELAS = {inicio: telaInicio, produtos: telaProdutos, movimentar: telaMovimentar, canais: telaCanais, comprar: telaComprar};
function moldura() {
  document.body.innerHTML = h`<div class="app" data-aba="${E.aba}"><div class="lado"><header class="topo"><span class="marca">${MARCA}Estoque Central</span><span class="ligacoes"></span><button class="btn so curto" data-a="ajustes" aria-label="Ajustes" title="Ajustes">${ic("ajustes")}</button></header>
    ${E.porta.teste && h`<div class="teste"><p>${ic("frasco")}<span style="opacity:1"><b>Modo de teste</b><span>Tudo aqui é exemplo.</span></span></p>${!CFG.so_teste && h`<button class="btn curto" data-a="sair-teste">Sair</button>`}<button class="btn curto forte" data-a="simular">Simular venda</button></div>`}
    <nav class="abas" aria-label="Partes">${[["inicio", "Início", "inicio"], ["produtos", "Produtos", "caixa"], ["movimentar", "Movimentar", "mover"], ["canais", "Lojas", "canais"], ["comprar", "Comprar", "comprar"]].map(([k, t, i]) => h`<button data-a="ir" data-aba="${k}" class="${k === "movimentar" ? "mais" : ""}">${ic(i)}<span>${t}</span></button>`)}</nav>
    <div class="pe-lado"><span class="ligacoes"></span><button data-a="ajustes">${ic("ajustes")}<span>Ajustes</span></button></div></div><main id="tela" tabindex="-1"></main></div><dialog class="folha" id="folha"></dialog>`.s; pousarRecado();
}
function desenhar() {
  if (!E.d) return; const main = $("#tela"), foco = document.activeElement?.id;
  $(".app").dataset.aba = E.aba; main.innerHTML = String(TELAS[E.aba](E.d)); if (E.aba === "inicio") setTimeout(() => { E.chegou = true; }, 1200);
  for (const b of $$(".abas button")) b.dataset.aba === E.aba ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current");
  for (const x of $$(".ligacoes")) x.innerHTML = String(h`${E.d.contas.filter(c => c.ligada).map(c => { const como = c.erro ? "parada" : c.freio ? "esperando você" : c.modo === "ativo" ? "enviando" : "observando"; return h`<span class="lig ${c.erro || c.freio ? "critico" : c.modo === "ativo" ? "" : "info"}" title="${c.apelido}: ${c.erro || como}">${canal(c.canal)}<em>${nomeConta(c)}<small>${como}</small></em></span>`; })}`);
  $(".abas .conta")?.remove(); const graves = pendencias(E.d).filter(p => p.cor === "critico").length; if (graves) $('.abas [data-aba="inicio"]').insertAdjacentHTML("beforeend", `<span class="conta" aria-label="${graves} ${graves === 1 ? "urgente" : "urgentes"}">${graves}</span>`);
  if (foco && main.querySelector("#" + CSS.escape(foco))) { const x = $("#" + CSS.escape(foco)); x.focus({preventScroll: true}); if (x.setSelectionRange && x.type !== "number") try { x.setSelectionRange(x.value.length, x.value.length); } catch { /* tipo de campo sem seleção */ } }
  marcarMudancas(document);
}
function marcarMudancas(raiz) { for (const x of $$("[data-k]", raiz)) { const k = x.dataset.k.replace(/^f(a?)-/, (_, a) => (a ? "a-" : "p-")), v = x.textContent, antes = E.vistos.get(k); if (antes !== undefined && antes !== v) { x.classList.add("mudou"); setTimeout(() => x.classList.remove("mudou"), 1700); } } clearTimeout(E.vt); E.vt = setTimeout(() => { for (const x of $$("[data-k]")) E.vistos.set(x.dataset.k.replace(/^f(a?)-/, (_, a) => (a ? "a-" : "p-")), x.textContent); }, 30); }

function abrir(tipo, dados = {}) {
  pararCamera(); E.folha = {...dados, tipo}; const f = $("#folha"); desenharFolha(true); if (!f.open) f.showModal(); f.querySelector("[data-foco]")?.focus();
  if (tipo === "produto") { E.folha.kit = E.d.porId.get(dados.id)?.tipo === "kit"; E.porta.pedir("historico", {produto_id: dados.id}).then(r => { if (E.folha?.tipo === "produto" && E.folha.id === dados.id) { E.folha.historia = r.movimentos; const x = $("#historia"); if (x) x.innerHTML = String(historia(r.movimentos)); } }).catch(mostrarErro); }
}
function desenharFolha(doZero) {
  const f = $("#folha"); if (!E.folha) return; const x = FOLHAS[E.folha.tipo](E.folha); if (!x) return fechar(); const rolou = f.querySelector(".rola")?.scrollTop || 0;
  const dentro = h`<header><h2>${x.titulo}</h2><button type="button" class="btn so leve" data-a="fechar" aria-label="Fechar">${ic("x")}</button></header><div class="rola">${x.corpo}</div>${x.rodape && h`<footer>${x.rodape}</footer>`}`;
  f.innerHTML = String(x.form ? h`<form data-form="${x.form}" novalidate>${dentro}</form>` : dentro); if (!doZero) f.querySelector(".rola").scrollTop = rolou; pousarRecado(); marcarMudancas(f);
}
function fechar() { pararCamera(); E.folha = null; const f = $("#folha"); if (f?.open) f.close(); pousarRecado(); }
// O recado mora dentro da folha enquanto ela está aberta (senão ficaria atrás dela) e volta para a página quando ela fecha.
const RECADO = Object.assign(document.createElement("div"), {id: "toast", className: "toast"}); RECADO.setAttribute("role", "status"); RECADO.setAttribute("aria-live", "polite");
const pousarRecado = () => ($("#folha")?.open ? $("#folha") : document.body).append(RECADO);
let relogioToast; function avisar(texto, cor = "") { pousarRecado(); RECADO.textContent = texto; RECADO.className = `toast vivo ${cor}`; RECADO.desde = Date.now(); clearTimeout(relogioToast); relogioToast = setTimeout(() => RECADO.classList.remove("vivo"), cor ? 6000 : 3200); }
function mostrarErro(e) { if (e?.calado) return; if (!e?.publico) console.error(e); avisar(e?.publico ? e.message : "Algo deu errado. Tente de novo.", "critico"); }

async function carregar(forcar) {
  const r = await E.porta.pedir("tudo", forcar || !E.d ? {} : {versao: E.d.versao}); E.ultima = Date.now(); if (r.igual) return false;
  E.d = preparar(r); return true;
}
/** Depois de mexer em algo: mostra já e busca de novo, porque o envio aos sites termina uns segundos depois. */
async function atualizar() { await carregar(true); repintar(); if (!E.porta.teste) for (const ms of [1500, 4000]) setTimeout(() => carregar().then(m => m && repintar()).catch(() => {}), ms); }
function repintar() { const digitando = $("#tela")?.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && E.aba === "movimentar"; if (!digitando) desenhar(); if (E.folha && ["produto", "devolucoes", "previa"].includes(E.folha.tipo)) desenharFolha(); }
async function ocupar(botao, fn) { if (botao?.disabled) return; const era = botao?.innerHTML; if (botao) { botao.disabled = true; botao.dataset.antes = "1"; } try { return await fn(); } catch (e) { const c = e?.campo && $(`#folha [name="${CSS.escape(e.campo)}"]`); if (c) { c.setAttribute("aria-invalid", "true"); c.parentElement.querySelector(".erro-campo")?.remove(); c.insertAdjacentHTML("afterend", String(h`<span class="erro-campo">${e.message}</span>`)); c.focus(); } else mostrarErro(e); } finally { if (botao?.isConnected) { botao.disabled = false; botao.innerHTML = era; } } }
async function copiar(texto, ok = "Copiado") { try { await navigator.clipboard.writeText(texto); avisar(ok); } catch { avisar("O navegador não deixou copiar. Segure o dedo no texto e copie.", "critico"); } }
async function baixar(nome, texto, tipo) {
  const dados = new Blob([texto], {type: tipo});
  if (window.claude?.use) { const g = await window.claude.use("downloads"); if (!g) throw falha("Baixar arquivo não funciona nesta visualização."); try { return await g.save({filename: nome, data: dados}); } catch { throw falha("O arquivo não foi salvo."); } }
  const a = Object.assign(document.createElement("a"), {href: URL.createObjectURL(dados), download: nome}); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const ir = aba => { E.aba = TELAS[aba] ? aba : "inicio"; if (location.hash.slice(1) !== E.aba) location.replace("#" + E.aba); desenhar(); window.scrollTo(0, 0); };
/** Pergunta dentro da página, sem o confirm() do navegador. */
function perguntar(titulo, texto, sim, cor = "forte") { return new Promise(r => { const volta = E.folha, f = $("#folha"); E.folha = {tipo: "x"}; f.innerHTML = String(h`<header><h2>${titulo}</h2></header><div class="rola"><p>${texto}</p></div><footer><button class="btn" data-r="0">Voltar</button><button class="btn ${cor}" data-r="1">${sim}</button></footer>`); if (!f.open) f.showModal(); f.onclick = e => { const b = e.target.closest("[data-r]"); if (!b) return; f.onclick = null; E.folha = volta; if (volta) desenharFolha(true); else fechar(); r(b.dataset.r === "1"); }; }); }

// ------------------------------------------------------------------ câmera
let correnteCamera = null; function pararCamera() { correnteCamera?.getTracks().forEach(t => t.stop()); correnteCamera = null; }
async function lerCodigo(ao) {
  abrir("camera"); try { correnteCamera = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}}); } catch { fechar(); return avisar("Não consegui abrir a câmera. Libere o acesso nas permissões do navegador.", "critico"); }
  const v = $("#olho"); v.srcObject = correnteCamera; await v.play(); const leitor = new window.BarcodeDetector({formats: ["ean_13", "ean_8", "upc_a", "code_128"]});
  while (correnteCamera && E.folha?.tipo === "camera") { const r = await leitor.detect(v).catch(() => []); if (r[0]) { const c = r[0].rawValue; navigator.vibrate?.(60); fechar(); return ao(c); } await new Promise(x => setTimeout(x, 180)); }
}
const porCodigo = c => E.d.ativos.find(p => p.ean === c || p.sku === c.toUpperCase());

// ------------------------------------------------------------------ o que cada botão faz
const porNaLista = id => { const m = E.mov; if (!m.linhas.some(l => l.id === id)) m.linhas.push({id, qtd: m.tipo === "contagem" ? "" : 1, custo: ""}); m.q = ""; };
const ACOES = {
  ir: b => { fechar(); ir(b.dataset.aba); }, fechar, ajustes() { abrir("ajustes"); if (!E.porta.teste) E.porta.pedir("aparelhos").then(r => { if (E.folha?.tipo === "ajustes") { E.folha.aparelhos = r; desenharFolha(); } }).catch(mostrarErro); },
  filtrar: b => { E.filtro.tipo = b.dataset.tipo; desenhar(); }, "abrir-produto": b => abrir("produto", {id: b.dataset.id}), "novo-produto": b => abrir("editar", {nome: b.dataset.nome || ""}), editar: b => abrir("editar", {id: b.dataset.id}), contar: b => abrir("contar", {id: b.dataset.id}),
  "tipo-novo": b => { const nome = $("#f-nome").value; abrir("editar", {classe: b.dataset.tipo, nome}); }, "tirar-parte": b => { E.folha.itens.splice(Number(b.dataset.i), 1); $("#partes").innerHTML = String(partesKit()); },
  passo: b => { const i = b.parentElement.querySelector("input"), v = Math.min(Number(i.max || 1e6), Math.max(Number(i.min || 0), (Number(i.value) || 0) + Number(b.dataset.d))); i.value = v; i.dispatchEvent(new Event("input", {bubbles: true})); },
  "mover-este": b => { fechar(); E.mov = novoMov(b.dataset.tipo); porNaLista(b.dataset.id); ir("movimentar"); }, "mov-tipo": b => { const l = E.mov.linhas; E.mov = novoMov(b.dataset.tipo); for (const x of l) if (!(b.dataset.tipo === "contagem" && E.d.porId.get(x.id)?.tipo === "kit")) porNaLista(x.id); desenhar(); },
  "mov-por": b => { porNaLista(b.dataset.id); desenhar(); if (E.mov.tipo === "contagem") $(`#q-${CSS.escape(b.dataset.id)}`)?.focus(); }, "mov-tirar": b => { E.mov.linhas = E.mov.linhas.filter(l => l.id !== b.dataset.id); desenhar(); },
  "mov-confirmar": b => ocupar(b, async () => {
    const m = E.mov, vazia = m.linhas.find(l => l.qtd === "" || !Number.isInteger(Number(l.qtd)) || Number(l.qtd) < (m.tipo === "contagem" ? 0 : 1)); if (vazia) { $(`#q-${CSS.escape(vazia.id)}`)?.focus(); throw falha(`Falta a quantidade de "${E.d.porId.get(vazia.id).nome}".`); }
    if (m.tipo === "contagem") { let mudou = 0; for (const l of [...m.linhas]) { const r = await E.porta.pedir("contar", {produto_id: l.id, contado: Number(l.qtd), descontar: m.descontar}); if (!r.igual) mudou++; m.linhas = m.linhas.filter(x => x !== l); } avisar(mudou ? `Contagem salva. ${pl(mudou, "saldo corrigido", "saldos corrigidos")}.` : "Contagem salva. Tudo batia."); }
    else { const tipo = m.tipo === "entrada" ? (m.como === "devolucao" ? "devolucao" : "entrada") : m.como === "perda" ? "perda" : "saida", nome = {venda: "Venda fora dos sites", uso: "Uso próprio", fornecedor: "Devolvido ao fornecedor", compra: null}[m.como], motivo = [nome, m.motivo.trim()].filter(Boolean).join(": ");
      await E.porta.pedir("movimentar", {tipo, motivo, itens: m.linhas.map(l => ({produto_id: l.id, qtd: Number(l.qtd), custo: tipo === "entrada" ? l.custo : undefined}))}); avisar(m.tipo === "entrada" ? "Entrada lançada." : "Saída lançada."); }
    E.mov = novoMov(m.tipo); await atualizar(); }),
  estornar: b => ocupar(b, async () => { await E.porta.pedir("estornar", {movimento_id: Number(b.dataset.id)}); avisar("Movimento desfeito."); await atualizar(); if (E.folha?.tipo === "produto") abrir("produto", {id: E.folha.id}); }),
  arquivar: b => ocupar(b, async () => { await E.porta.pedir("produto_arquivar", {id: b.dataset.id, ativo: false}); fechar(); avisar("Produto arquivado."); await atualizar(); }), desarquivar: b => ocupar(b, async () => { await E.porta.pedir("produto_arquivar", {id: b.dataset.id, ativo: true}); avisar("Produto de volta."); await atualizar(); }),
  // anúncios
  "ir-soltos": () => { fechar(); ir("canais"); $("#soltos")?.scrollIntoView({block: "start"}); }, ligar: b => abrir("ligar", {id: b.dataset.id}), "ver-ignorados": () => abrir("ignorados"),
  "ligar-em": b => ocupar(b, async () => { const r = await E.porta.pedir("anuncio_ligar", {id: b.dataset.id, produto_id: b.dataset.produto, fator: Number($("#lig-fator").value) || 1}); fechar(); avisar(r.vendas_baixadas ? "Ligado. As vendas que esperavam já baixaram." : "Anúncio ligado."); await atualizar(); }),
  "virar-um": b => ocupar(b, async () => { await E.porta.pedir("anuncio_virar_produto", {ids: [b.dataset.id]}); fechar(); avisar("Produto criado com a quantidade que o site mostra."); await atualizar(); }),
  "virar-todos": async b => { const l = E.d.soltos; if (await perguntar("Criar produtos dos anúncios?", `${pl(l.length, "produto será criado", "produtos serão criados")}, cada um com a quantidade que o site mostra hoje. Se dois anúncios são do mesmo produto, volte e ligue um a um.`, "Criar")) await ocupar(null, async () => { const r = await E.porta.pedir("anuncio_virar_produto", {ids: l.map(a => a.id)}); avisar(`${pl(r.criados, "produto criado", "produtos criados")}.`); await atualizar(); }); },
  soltar: b => ocupar(b, async () => { await E.porta.pedir("anuncio_soltar", {id: b.dataset.id}); fechar(); avisar("Anúncio solto."); await atualizar(); }), ignorar: b => ocupar(b, async () => { await E.porta.pedir("anuncio_ignorar", {id: b.dataset.id, ignorar: true}); fechar(); avisar("Este anúncio ficou fora do controle."); await atualizar(); }), "deixar-de-ignorar": b => ocupar(b, async () => { await E.porta.pedir("anuncio_ignorar", {id: b.dataset.id, ignorar: false}); await atualizar(); fechar(); }),
  tentar: b => ocupar(b, async () => { await E.porta.pedir("anuncio_tentar", {id: b.dataset.id}); await atualizar(); }),
  // lojas
  "nova-conta": () => abrir("escolherConta"), "passo-a-passo": b => abrir("conta", {canal: b.dataset.canal}), "abrir-conta": b => abrir("conta", {id: b.dataset.id}), copiar: b => copiar(b.dataset.texto),
  "ler-conta": b => ocupar(b, async () => { const r = await E.porta.pedir("conta_ler", {id: b.dataset.id}); avisar(r.ocupada ? "A leitura já está andando." : r.erro ? r.erro : `${pl(r.lidos ?? 0, "anúncio lido", "anúncios lidos")}.`, r.erro ? "critico" : ""); await atualizar(); }),
  previa: b => { const id = b.dataset.id; abrir("previa", {id}); E.porta.pedir("conta_previa", {id}).then(r => { if (E.folha?.tipo === "previa") { E.folha.plano = r.plano; desenharFolha(); } }).catch(mostrarErro); },
  ativar: b => ocupar(b, async () => { const r = await E.porta.pedir("conta_modo", {id: b.dataset.id, modo: "ativo"}); fechar(); avisar(r.enviados !== undefined ? `Envio ligado. ${pl(r.enviados, "anúncio atualizado", "anúncios atualizados")}.` : "Envio ligado."); await atualizar(); }), liberar: b => ocupar(b, async () => { await E.porta.pedir("conta_liberar", {id: b.dataset.id}); fechar(); avisar("Enviado."); await atualizar(); }),
  pausar: b => ocupar(b, async () => { await E.porta.pedir("conta_modo", {id: b.dataset.id, modo: "observar"}); fechar(); avisar("Envio parado. A loja continua sendo lida."); await atualizar(); }),
  autorizar: b => ocupar(b, () => autorizar(b.dataset.id)), desligar: async b => { const id = b.dataset.id; if (await perguntar("Desligar esta loja?", "O estoque para de ser enviado e as vendas dela param de baixar. O histórico continua guardado.", "Desligar", "risco")) await ocupar(null, async () => { await E.porta.pedir("conta_desligar", {id}); fechar(); await atualizar(); }); },
  "apagar-conta": b => ocupar(b, async () => { await E.porta.pedir("conta_apagar", {id: b.dataset.id}); fechar(); await atualizar(); }),
  devolucoes: () => abrir("devolucoes"), voltou: b => ocupar(b, async () => { await E.porta.pedir("devolucao_resolver", {pedido_id: b.dataset.id, voltou: true}); avisar("Somado de volta ao estoque."); await atualizar(); }), "nao-voltou": b => ocupar(b, async () => { await E.porta.pedir("devolucao_resolver", {pedido_id: b.dataset.id, voltou: false}); avisar("Anotado. O estoque não muda."); await atualizar(); }),
  // comprar, planilha e ajustes
  dias: b => { E.dias = Number(b.dataset.n); desenhar(); }, "copiar-compra": () => copiar(listaCompra(E.d).map(x => `${x.p.nome} (${x.p.sku}): ${x.q} un.`).join("\n"), "Lista copiada"),
  "compra-chegou": () => { E.mov = novoMov("entrada"); for (const x of listaCompra(E.d)) E.mov.linhas.push({id: x.p.id, qtd: x.q, custo: ""}); ir("movimentar"); }, colar: () => abrir("colar"),
  importar: b => ocupar(b, async () => { const r = await E.porta.pedir("produtos_colar", {linhas: E.folha.linhas}); await atualizar(); abrir("resultado", {titulo: "Planilha importada", r}); }),
  "baixar-planilha": b => ocupar(b, async () => { const c = v => (/[;"\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? "").replace(/^([=+@-])/, "'$1")), d = E.d; await baixar(`estoque ${chaveDia(Date.now())}.csv`, "\ufeff" + [["código", "nome", "tipo", "saldo", "à venda", "custo", "mínimo", "código de barras", "prateleira", "fornecedor", "vendidas em 30 dias"], ...d.ativos.map(p => [p.sku, p.nome, p.tipo, p.tipo === "kit" ? "" : p.saldo, p.disp, p.custo === null ? "" : String(p.custo).replace(".", ","), p.minimo, p.ean, p.local, p.fornecedor, p.v.d30])].map(l => l.map(c).join(";")).join("\r\n"), "text/csv;charset=utf-8"); avisar("Planilha pronta."); }),
  "baixar-copia": b => ocupar(b, async () => { await baixar(`estoque-copia ${chaveDia(Date.now())}.json`, JSON.stringify(await E.porta.pedir("copia"), null, 1), "application/json"); avisar("Cópia pronta."); }),
  "trocar-codigo": () => abrir("codigo"), "tirar-aparelho": b => ocupar(b, async () => { await E.porta.pedir("aparelho_tirar", {id: b.dataset.id}); ACOES.ajustes(); }), sair: () => ocupar(null, async () => { await E.porta.sair(); telaDeEntrada(); }), "sair-teste": () => { location.hash = ""; iniciar(); },
  recomecar: async () => { if (await perguntar("Recomeçar o teste?", "O que você mudou no modo de teste some, e os dados de exemplo voltam.", "Recomeçar", "risco")) { E.porta.recomecar(); E.d = null; E.vistos.clear(); E.porta = await criarTeste(); fechar(); await carregar(true); ir("inicio"); } },
  "camera-produtos": () => lerCodigo(c => { const p = porCodigo(c); if (p) abrir("produto", {id: p.id}); else { E.filtro = {q: c, tipo: "todos"}; desenhar(); avisar("Nenhum produto com esse código de barras.", "critico"); } }), "camera-mov": () => lerCodigo(c => { const p = porCodigo(c); if (p) { const l = E.mov.linhas.find(x => x.id === p.id); if (l && E.mov.tipo !== "contagem") l.qtd = Number(l.qtd) + 1; else porNaLista(p.id); } else avisar("Nenhum produto com esse código de barras.", "critico"); desenhar(); }),
  // venda simulada
  simular: () => abrir("venda", {}), vender: b => ocupar(b, vendaSimulada),
  "cancelar-venda": b => ocupar(b, async () => { const v = E.folha.venda; await E.porta.cancelar(v); await carregar(true); desenhar(); const p = E.d.porId.get(v.produto); E.folha.etapas = etapasDe(v, p, true); E.folha.feito = {texto: "Venda cancelada antes do envio. As unidades voltaram para casa e para os outros sites."}; E.folha.venda = v; desenharFolha(true); $('#folha [data-a="cancelar-venda"]')?.remove(); }),
};
function etapasDe(v, p, volta) {
  const alvo = p.anuncios.filter(a => a.logistica !== "full"), full = v.full, vendeu = {k: v.site, t: volta ? `${NOMES[v.site]} cancelou a venda` : `${NOMES[v.site]} vendeu ${pl(v.qtd, "unidade", "unidades")}`, s: v.titulo, n: "", estado: "feito"};
  if (full) return [vendeu, {t: "Em casa não muda", s: "A mercadoria sai do depósito do Mercado Livre.", n: n0(p.mostra), estado: "feito"}];
  return [vendeu, {t: p.tipo === "kit" ? "Kits que dá para montar" : "Em casa", s: p.tipo === "kit" ? "Os componentes baixaram." : p.nome, n: `${n0(volta ? v.depois : v.antes)} → ${n0(p.mostra)}`, estado: "feito"}, ...alvo.map(a => { const k = E.d.conta.get(a.conta_id).canal; return {k, t: `${NOMES[k]} mostra`, s: tituloAnuncio(a), n: n0(a.qtd_site), estado: "feito"}; })];
}
async function vendaSimulada() {
  const a = E.d.anuncios.find(x => x.id === $("#v-an").value), qtd = Math.max(1, Number($("#v-qtd").value) || 1), p = E.d.porId.get(a.produto_id), site = E.d.conta.get(a.conta_id).canal, full = a.logistica === "full", v = {site, qtd, titulo: tituloAnuncio(a), antes: p.mostra, produto: p.id, full};
  const alvo = full ? [] : p.anuncios.filter(x => x.logistica !== "full"), etapas = [{k: site, t: `${NOMES[site]} vendeu ${pl(qtd, "unidade", "unidades")}`, s: v.titulo, n: "", estado: "feito"}, {t: full ? "Em casa" : p.tipo === "kit" ? "Kits que dá para montar" : "Em casa", n: n0(p.mostra), estado: "agora"}, ...alvo.map(x => { const k = E.d.conta.get(x.conta_id).canal; return {k, t: `${NOMES[k]} mostra`, s: tituloAnuncio(x), n: n0(x.qtd_site), estado: ""}; })];
  Object.assign(v, await E.porta.vender(a, qtd, () => { E.folha.etapas = etapas; desenharFolha(true); })); await carregar(true); const q = E.d.porId.get(p.id); v.depois = q.mostra; desenhar();
  if (E.folha?.tipo !== "venda") return; E.folha.venda = v; E.folha.etapas = etapasDe(v, q); E.folha.feito = {texto: full ? "Venda do Full aparece nas estatísticas, mas não mexe no que está com você." : alvo.length > 1 ? "Vendeu em um, os outros já mostram a quantidade nova." : "O estoque baixou. Este produto só tem um anúncio."}; desenharFolha(true);
}
async function autorizar(id) { const {url} = await E.porta.pedir("conta_autorizar", {id, tela: location.origin + location.pathname}); location.href = url; }

// ------------------------------------------------------------------ formulários
const COLUNAS = [["sku", /^(sku|codigo|cod|ref|referencia)$/], ["ean", /(barra|ean|gtin)/], ["nome", /^(nome|produto|descricao|titulo|item)/], ["saldo", /^(saldo|quantidade|qtd|qtde|estoque|em casa)/], ["custo", /^(custo|preco de custo|valor|compra|preco)/], ["minimo", /^min/], ["local", /^(local|prateleira|endereco|posicao)/], ["fornecedor", /^forn/]];
function lerPlanilha(texto) {
  const l = texto.replace(/\r/g, "").split("\n").filter(x => x.trim()); if (l.length < 1) throw falha("Cole as linhas da planilha.");
  const sep = l[0].includes("\t") ? "\t" : l[0].includes(";") ? ";" : ","; const partes = l.map(x => x.split(sep).map(c => c.trim().replace(/^"(.*)"$/, "$1")));
  const cab = partes[0].map(c => { const s = semAcento(c).trim(); return COLUNAS.find(([, r]) => r.test(s))?.[0] || null; });
  if (!cab.includes("nome") && !cab.includes("sku")) throw falha("Não reconheci o cabeçalho. A primeira linha precisa ter pelo menos código ou nome.", {campo: "planilha"});
  const linhas = partes.slice(1).map(p => { const o = {}; cab.forEach((k, i) => { if (k && p[i] !== undefined && p[i] !== "" && o[k] === undefined) o[k] = p[i]; }); if (o.saldo) o.saldo = o.saldo.replace(/\.(?=\d{3}\b)/g, "").replace(/,0+$/, ""); return o; }).filter(o => o.nome || o.sku);
  if (!linhas.length) throw falha("Só achei o cabeçalho. Copie também as linhas dos produtos.", {campo: "planilha"}); return linhas;
}
const FORMS = {
  async "salvar-produto"(v) { const kit = E.folha.id ? E.d.porId.get(E.folha.id).tipo === "kit" : E.folha.classe === "kit"; const r = await E.porta.pedir("produto_salvar", {...v, id: E.folha.id, tipo: kit ? "kit" : "simples", ...(kit ? {itens: E.folha.itens.map(x => ({componente_id: x.id, qtd: x.qtd}))} : {})}); const novo = !E.folha.id; fechar(); avisar(novo ? (r.ligados ? `Cadastrado e ligado a ${pl(r.ligados, "anúncio", "anúncios")}.` : "Produto cadastrado.") : "Alterações salvas."); if (novo && E.aba === "movimentar" && r.produto.tipo === "simples") { E.mov.q = ""; await carregar(true); porNaLista(r.produto.id); } await atualizar(); },
  async "salvar-contagem"(v) { if (!/^\d+$/.test(v.contado || "")) throw falha("Digite quantas unidades você contou.", {campo: "contado"}); const r = await E.porta.pedir("contar", {produto_id: E.folha.id, contado: Number(v.contado), descontar: $('[name="descontar"]') ? !!v.descontar : true}); const id = E.folha.id; avisar(r.igual ? "Contagem salva. O número já batia." : `Contagem salva: ${sinal(r.dif)}. Agora são ${n0(r.saldo)}.`); await atualizar(); abrir("produto", {id}); },
  async "salvar-conta"(v) { const r = await E.porta.pedir("conta_salvar", {...v, id: E.folha.id, canal: E.folha.canal}); if (r.ligada) { fechar(); avisar("Loja salva."); return atualizar(); } avisar("Abrindo a página de autorização…"); await autorizar(r.id); },
  async "conferir-colagem"(v) { abrir("colagem", {linhas: lerPlanilha(v.planilha || "")}); },
  async "salvar-ajustes"(v) { await E.porta.pedir("ajustes_salvar", v); E.dias = null; fechar(); avisar("Ajustes salvos."); await atualizar(); },
  async "salvar-codigo"(v) { await E.porta.pedir("codigo_trocar", v); fechar(); avisar("Código trocado. Os outros aparelhos saíram."); },
};

// ------------------------------------------------------------------ entrada
async function telaDeEntrada(recado) {
  E.d = null; let s = null, erro = recado || null; try { s = await E.porta.pedir("situacao"); } catch (e) { erro = e.message; }
  const cria = s?.pode_criar, comecarTeste = () => { $("#so-testar").onclick = () => { location.hash = "teste"; iniciar(); }; };
  const capa = dentro => h`<main class="entrada-tela"><div class="vitrine"><span class="marca">${MARCA}Estoque Central</span><h1>Um estoque só para todas as suas lojas</h1><p>Vendeu no Mercado Livre, baixa na Shopee. E o contrário também.</p><div class="mosaico" aria-hidden="true">${["pote", "luminaria", "caixa", "quebra", "garrafa", "cartas", "caneca", "organizador"].map(n => h`<span class="foto">${desenho(n)}</span>`)}</div></div><div class="porta">${dentro}<button class="btn leve" id="so-testar">Experimentar com dados de exemplo</button></div></main>`.s;
  if (s && !s.tem_codigo && !cria) { document.body.innerHTML = capa(h`<div><h2>Falta abrir o primeiro acesso</h2><p class="suave">O código da equipe ainda não foi criado, e a porta fica fechada até alguém liberar. Peça ao Claude para abrir e volte aqui em seguida.</p></div><button class="btn forte" onclick="location.reload()">Já foi aberto</button>`); return comecarTeste(); }
  document.body.innerHTML = capa(h`<div><h2>${cria ? "Crie o código da equipe" : "Entrar"}</h2><p class="suave">${cria ? "Quem tiver este código entra na ferramenta. Escolha um que ninguém adivinhe e guarde bem." : "Digite uma vez neste aparelho. Ele fica lembrado."}</p></div>${erro && h`<p class="recado pendente">${erro}</p>`}
    <form id="entrada" novalidate>${campo("nome", "Seu nome", "", {max: 40, exige: true})}${campo("codigo", "Código da equipe", "", {segredo: true, exige: true, dica: cria ? "Pelo menos 8 caracteres." : ""})}<p class="erro-campo" id="erro-entrada" role="alert" hidden></p><button class="btn forte">${cria ? "Criar e entrar" : "Entrar"}</button></form>`);
  $("#entrada").onsubmit = async e => { e.preventDefault(); const b = $("#entrada button"), v = Object.fromEntries(new FormData(e.target)), x = $("#erro-entrada"); b.disabled = true; x.hidden = true; try { await E.porta.entrar(cria ? "primeiro_acesso" : "entrar", v); await abrirSistema(); } catch (er) { x.textContent = er.publico ? er.message : "Algo deu errado. Tente de novo."; x.hidden = false; b.disabled = false; } };
  comecarTeste();
}
async function abrirSistema() { moldura(); $("#tela").innerHTML = '<p class="suave" role="status">Carregando…</p>'; try { await carregar(true); } catch (e) { if (!e.calado) $("#tela").innerHTML = String(h`<div class="painel vazio"><h2>Não consegui carregar</h2><p>${e.publico ? e.message : "Algo deu errado."}</p><button class="btn forte" onclick="location.reload()">Tentar de novo</button></div>`); return; }
  const m = location.hash.match(/^#(autorizada|erro)=(.*)$/); if (m) { let t = m[2]; try { t = decodeURIComponent(t); } catch { /* texto veio torto: mostra como está */ } ir("canais"); avisar(t.slice(0, 300), m[1] === "erro" ? "critico" : ""); setTimeout(() => atualizar().catch(() => {}), 4000); } else ir(location.hash.slice(1)); }
async function iniciar() { E.d = null; E.vistos.clear(); E.mov = novoMov("entrada"); if (CFG.so_teste || location.hash === "#teste") { E.porta = await criarTeste(); return abrirSistema(); } E.porta = criarRemoto(CFG.servidor); return E.porta.tem() ? abrirSistema() : telaDeEntrada(); }

document.addEventListener("pointerdown", () => { if (Date.now() - RECADO.desde > 700) RECADO.classList.remove("vivo"); }, true);
document.addEventListener("click", e => { const b = e.target.closest("[data-a]"); if (b && !b.disabled) { const f = ACOES[b.dataset.a]; if (f) { e.preventDefault(); Promise.resolve(f(b)).catch(mostrarErro); } } else if (e.target.id === "folha") fechar(); else if (e.target.closest(".alvo")) balao(e.target.closest(".alvo")); else tirarBalao(); });
document.addEventListener("submit", e => { const f = e.target.dataset.form; if (!f) return; e.preventDefault(); for (const x of $$(".erro-campo", e.target)) if (x.tagName === "SPAN" && x.previousElementSibling?.matches(".entra")) { x.previousElementSibling.removeAttribute("aria-invalid"); x.remove(); } ocupar(e.submitter || $("footer .forte", e.target), () => FORMS[f](Object.fromEntries(new FormData(e.target)))); });
document.addEventListener("input", e => {
  const x = e.target, d = E.d; if (x.id === "q-produtos") { E.filtro.q = x.value; $("#quadro").innerHTML = String(quadro(d)); } else if (x.id === "q-mov") { E.mov.q = x.value; $("#sug").innerHTML = String(sugestoes(d)); }
  else if (x.id === "q-ligar") $("#sug-ligar").innerHTML = String(sugestoesLigar(d.anuncios.find(a => a.id === E.folha.id), x.value)); else if (x.dataset.mov) { const l = E.mov.linhas.find(l => l.id === x.dataset.id); l[x.dataset.mov] = x.value; const b = $('[data-a="mov-confirmar"]'); if (b && E.mov.tipo !== "contagem") b.textContent = `${E.mov.tipo === "entrada" ? "Dar entrada" : "Dar saída"}: ${pl(E.mov.linhas.reduce((s, l) => s + (Number(l.qtd) || 0), 0), "unidade", "unidades")}`; }
  else if (x.dataset.parte) E.folha.itens[Number(x.dataset.parte)].qtd = Number(x.value) || 1; else if (x.id === "mov-motivo") E.mov.motivo = x.value; });
document.addEventListener("change", e => { const x = e.target; if (x.id === "mov-como") { E.mov.como = x.value; desenhar(); } else if (x.id === "mov-descontar") E.mov.descontar = x.checked; else if (x.id === "mais-parte" && x.value) { E.folha.itens.push({id: x.value, qtd: 1}); $("#partes").innerHTML = String(partesKit()); } else if (x.id === "v-an") abrir("venda", {anuncio: x.value, qtd: Number($("#v-qtd").value) || 1}); });
document.addEventListener("cancel", e => { if (e.target.id === "folha") { e.preventDefault(); fechar(); } }, true);
document.addEventListener("pointerover", e => { if (e.pointerType === "mouse") e.target.closest?.(".alvo") ? balao(e.target.closest(".alvo")) : tirarBalao(); });
function tirarBalao() { $(".balao")?.remove(); $$(".alvo.vivo").forEach(y => y.classList.remove("vivo")); }
function balao(x) { const c = x.closest("[data-barras]"), s = E.d.serie[Number(x.dataset.i)], r = c.getBoundingClientRect(), a = x.getBoundingClientRect(); $(".balao")?.remove(); $$(".alvo.vivo").forEach(y => y.classList.remove("vivo")); x.classList.add("vivo"); const total = (s.ml || 0) + (s.shopee || 0) + (s.fora || 0); c.insertAdjacentHTML("beforeend", String(h`<div class="balao"><b>${diaCurto(s.dia)}: ${pl(total, "unidade", "unidades")}</b><br>ML ${s.ml || 0} · Shopee ${s.shopee || 0}${s.fora ? ` · fora ${s.fora}` : ""}</div>`)); const b = $(".balao", c), m = b.offsetWidth / 2; b.style.left = `${Math.min(r.width - m, Math.max(m, a.left - r.left + a.width / 2))}px`; b.style.top = "-4px"; }
window.addEventListener("hashchange", () => { if (E.d && TELAS[location.hash.slice(1)] && location.hash.slice(1) !== E.aba) ir(location.hash.slice(1)); });
const conferirDeNovo = () => { if (E.d && !E.porta.teste && document.visibilityState === "visible" && Date.now() - E.ultima > 12_000) carregar().then(m => m && repintar()).catch(() => {}); };
setInterval(conferirDeNovo, 15_000); document.addEventListener("visibilitychange", conferirDeNovo);
// Quando sai versão nova da página, o que estava sendo digitado em Movimentar volta no lugar.
const quente = window.claude?.hot, voltarDe = v => { if (TELAS[v?.aba]) location.replace("#" + v.aba); return iniciar().then(() => { if (!v?.mov || !E.d) return; E.mov = {...v.mov, linhas: v.mov.linhas.filter(l => E.d.porId.has(l.id))}; E.filtro = v.filtro || E.filtro; desenhar(); }); };
quente?.snapshot?.(() => ({aba: E.aba, mov: E.mov, filtro: E.filtro}));
const comecar = v => voltarDe(v).catch(e => { console.error(e); document.body.innerHTML = String(h`<main class="entrada-tela"><div class="vitrine"><span class="marca">${MARCA}Estoque Central</span></div><div class="porta"><div><h2>Não consegui abrir</h2><p>${e.message}</p></div></div></main>`); });
quente?.ready ? quente.ready(comecar) : comecar(quente?.data);
