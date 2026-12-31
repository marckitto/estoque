import test from "node:test";
import assert from "node:assert/strict";
import {criarMotor, disponivel, dinheiro, normSku, qtdDoAnuncio} from "../fonte/motor.js";
import {criarMemoria} from "../fonte/memoria.js";

const T0 = Date.parse("2027-01-10T12:00:00Z");
function novo() { let t = T0; const b = criarMemoria(), m = criarMotor({agora: () => t}); return {b, m, tx: b.transacao, passa: ms => (t += ms), agora: () => t}; }
const conta = {id: "c1", canal: "ml", desde: "2027-01-01T00:00:00Z"};
const ped = (x = {}) => ({ext_id: "P1", data: "2027-01-10T10:00:00Z", versao: 1, cancelado: false, despachado: false, full: false, itens: [{ext_id: "A1", var_id: "", qtd: 2}], ...x});
const saldo = async (e, id) => (await e.tx(t => t.acha("produtos", {id}))).saldo;
async function montar(e, qtd = 10) {
  return e.tx(async t => {
    const p = await e.m.salvarProduto(t, {sku: "pote 1l", nome: "Pote 1 L", saldo_inicial: qtd, custo: "12,50"}, "Marcos");
    await t.cria("contas", conta);
    const a = await e.m.gravarAnuncio(t, conta, {ext_id: "A1", titulo: "Pote 1 L", sku: "POTE 1L", qtd, logistica: "propria"});
    return {p, a};
  });
}

test("cadastro: normaliza código, cria saldo inicial e recusa código repetido", async () => {
  const e = novo(), {p, a} = await montar(e);
  assert.equal(p.sku, "POTE 1L"); assert.equal(p.saldo, 10); assert.equal(p.custo, 12.5); assert.equal(a.produto_id, p.id);
  await assert.rejects(e.tx(t => e.m.salvarProduto(t, {sku: " Pote 1L ", nome: "Outro"})), /já é do produto/);
  const x = await e.tx(t => e.m.salvarProduto(t, {nome: "Organizador de gaveta colmeia"}));
  assert.equal(x.sku, "ORGA-GAVE-COLM");
});

test("erro no meio da transação não deixa rastro", async () => {
  const e = novo(), {p} = await montar(e);
  await assert.rejects(e.tx(async t => { await e.m.movimentar(t, {tipo: "entrada", itens: [{produto_id: p.id, qtd: 5}, {produto_id: "nao-existe", qtd: 1}]}); }), /não encontrado/);
  assert.equal(await saldo(e, p.id), 10);
  assert.equal(e.b.dados.tabelas.movimentos.length, 1);
});

test("venda baixa uma vez só, mesmo com o aviso repetido", async () => {
  const e = novo(), {p} = await montar(e);
  for (let i = 0; i < 5; i++) await e.tx(t => e.m.aplicarPedido(t, conta, ped()));
  assert.equal(await saldo(e, p.id), 8);
});

test("cancelou antes de enviar: volta sozinho; repetir não volta de novo", async () => {
  const e = novo(), {p} = await montar(e);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped()));
  for (let i = 0; i < 3; i++) await e.tx(t => e.m.aplicarPedido(t, conta, ped({cancelado: true, versao: 2})));
  assert.equal(await saldo(e, p.id), 10);
});

test("aviso velho que chega depois do novo é ignorado", async () => {
  const e = novo(), {p} = await montar(e);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped()));
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({cancelado: true, versao: 5})));
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({versao: 3})));
  assert.equal(await saldo(e, p.id), 10);
});

test("cancelou depois de enviar: espera alguém conferir", async () => {
  for (const [voltou, final] of [[true, 10], [false, 8]]) {
    const e = novo(), {p} = await montar(e);
    await e.tx(t => e.m.aplicarPedido(t, conta, ped()));
    await e.tx(t => e.m.aplicarPedido(t, conta, ped({despachado: true, versao: 2})));
    await e.tx(t => e.m.aplicarPedido(t, conta, ped({cancelado: true, versao: 3})));
    assert.equal(await saldo(e, p.id), 8);
    const o = await e.tx(t => t.acha("pedidos", {ext_id: "P1"})); assert.equal(o.devolucao, "conferir");
    await e.tx(t => e.m.resolverDevolucao(t, {pedido_id: o.id, voltou}, "Marcos"));
    assert.equal(await saldo(e, p.id), final);
    await e.tx(t => e.m.aplicarPedido(t, conta, ped({cancelado: true, versao: 4})));
    assert.equal(await saldo(e, p.id), final);
    await assert.rejects(e.tx(t => e.m.resolverDevolucao(t, {pedido_id: o.id, voltou}, "x")), /já foi conferida/);
  }
});

test("venda do Full não mexe no estoque de casa; venda antiga também não", async () => {
  const e = novo(), {p} = await montar(e);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({full: true})));
  const r = await e.tx(t => e.m.aplicarPedido(t, conta, ped({ext_id: "P0", data: "2026-12-30T10:00:00Z"})));
  assert.equal(r.ignorado, true); assert.equal(await saldo(e, p.id), 10);
});

test("kit: disponível pelo componente que acaba primeiro, e venda baixa os componentes", async () => {
  const e = novo();
  const {a, b, k} = await e.tx(async t => {
    const a = await e.m.salvarProduto(t, {sku: "A", nome: "Pote grande", saldo_inicial: 9}), b = await e.m.salvarProduto(t, {sku: "B", nome: "Pote pequeno", saldo_inicial: 5});
    const k = await e.m.salvarProduto(t, {sku: "K", nome: "Kit", tipo: "kit", itens: [{componente_id: a.id, qtd: 2}, {componente_id: b.id, qtd: 1}]});
    await t.cria("contas", conta); await e.m.gravarAnuncio(t, conta, {ext_id: "A1", titulo: "Kit", sku: "k", qtd: 4, logistica: "propria"});
    return {a, b, k};
  });
  const disp = () => e.tx(async t => disponivel(k, new Map((await t.lista("produtos", {})).map(p => [p.id, p])), await t.lista("kit_itens", {}), {reserva_padrao: 0}));
  assert.equal(await disp(), 4);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped()));
  assert.equal(await saldo(e, a.id), 5); assert.equal(await saldo(e, b.id), 3); assert.equal(await disp(), 2);
  // mudar a receita depois não mexe na venda antiga
  await e.tx(t => e.m.salvarProduto(t, {id: k.id, itens: [{componente_id: b.id, qtd: 3}]}));
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({cancelado: true, versao: 2})));
  assert.equal(await saldo(e, a.id), 9); assert.equal(await saldo(e, b.id), 5);
  await assert.rejects(e.tx(t => e.m.movimentar(t, {tipo: "saida", itens: [{produto_id: k.id, qtd: 2}]})), /Só há 5/);
  await assert.rejects(e.tx(t => e.m.salvarProduto(t, {sku: "K2", nome: "Kit de kit", tipo: "kit", itens: [{componente_id: k.id, qtd: 1}]})), /já é um kit/);
});

test("anúncio que leva 3 unidades por venda", async () => {
  const e = novo(), {p, a} = await montar(e, 10);
  await e.tx(t => e.m.ligarAnuncio(t, {id: a.id, produto_id: p.id, fator: 3}));
  assert.equal(qtdDoAnuncio({fator: 3}, 10), 3);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({itens: [{ext_id: "A1", var_id: "", qtd: 2}]})));
  assert.equal(await saldo(e, p.id), 4);
});

test("venda de anúncio sem produto espera e baixa quando for ligado", async () => {
  const e = novo(), {p} = await montar(e);
  const b = await e.tx(t => e.m.gravarAnuncio(t, conta, {ext_id: "B9", titulo: "Sem código", qtd: 3, logistica: "propria"}));
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({ext_id: "P9", itens: [{ext_id: "B9", var_id: "", qtd: 1}]})));
  assert.equal(await saldo(e, p.id), 10);
  await e.tx(t => e.m.ligarAnuncio(t, {id: b.id, produto_id: p.id}));
  await e.tx(t => e.m.reaplicarPendentes(t));
  assert.equal(await saldo(e, p.id), 9);
  await e.tx(t => e.m.reaplicarPendentes(t));
  assert.equal(await saldo(e, p.id), 9);
});

test("contagem desconta o que já foi vendido e ainda está na prateleira", async () => {
  const e = novo(), {p} = await montar(e, 10);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped()));                       // vendeu 2, ainda em casa: saldo 8, prateleira 10
  let r = await e.tx(t => e.m.contar(t, {produto_id: p.id, contado: 10}));
  assert.equal(r.igual, true); assert.equal(await saldo(e, p.id), 8);
  r = await e.tx(t => e.m.contar(t, {produto_id: p.id, contado: 9}));        // sumiu 1
  assert.equal(await saldo(e, p.id), 7);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({despachado: true, versao: 2})));
  r = await e.tx(t => e.m.contar(t, {produto_id: p.id, contado: 7})); assert.equal(r.igual, true);
});

test("custo médio, desfazer e proteção contra saída maior que o saldo", async () => {
  const e = novo(), {p} = await montar(e, 10);
  const [m] = await e.tx(t => e.m.movimentar(t, {tipo: "entrada", itens: [{produto_id: p.id, qtd: 10, custo: "R$ 17,50"}]}, "Marcos"));
  assert.equal((await e.tx(t => t.acha("produtos", {id: p.id}))).custo, 15);
  await e.tx(t => e.m.estornar(t, m.id, "Marcos")); assert.equal(await saldo(e, p.id), 10);
  assert.equal((await e.tx(t => t.acha("produtos", {id: p.id}))).custo, 12.5);
  await assert.rejects(e.tx(t => e.m.estornar(t, m.id)), /já foi desfeito/);
  await assert.rejects(e.tx(t => e.m.movimentar(t, {tipo: "saida", itens: [{produto_id: p.id, qtd: 11}]})), /Só há 10/);
  for (const q of [0, -1, 1.5, "abc", null]) await assert.rejects(e.tx(t => e.m.movimentar(t, {tipo: "entrada", itens: [{produto_id: p.id, qtd: q}]})), /quantidade/i);
});

test("cancelamento de parte do pedido", async () => {
  const e = novo(), {p} = await montar(e, 10);
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({itens: [{ext_id: "A1", var_id: "", qtd: 5}]})));
  await e.tx(t => e.m.aplicarPedido(t, conta, ped({versao: 2, itens: [{ext_id: "A1", var_id: "", qtd: 3}]})));
  assert.equal(await saldo(e, p.id), 7);
});

test("dinheiro e código", () => {
  assert.equal(dinheiro("1.234,5"), 1234.5); assert.equal(dinheiro("12.5"), 12.5); assert.equal(dinheiro(""), null);
  assert.throws(() => dinheiro("abc"), /inválido/); assert.throws(() => dinheiro(-1), /inválido/); assert.equal(normSku("  a  b "), "A B");
});
