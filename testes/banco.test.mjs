import test from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import {criarBanco, opcoesPostgres} from "../servidor/banco.js";
import {criarMotor} from "../fonte/motor.js";
import {simular} from "./simulacao.mjs";

const sql = postgres(process.env.PG || "postgres://postgres@127.0.0.1:5499/postgres", {...opcoesPostgres, onnotice() {}});
const limpar = async () => {
  await sql.unsafe(`truncate estoque.registro, estoque.movimentos, estoque.pedidos, estoque.anuncios, estoque.kit_itens, estoque.contas, estoque.produtos restart identity cascade;
    update estoque.ajustes set reserva_padrao = 0, dias_compra = 30 where id = 1`);
  return criarBanco(sql);
};

test("tipos: data vira texto ISO, dinheiro vira número, nulo continua nulo", async () => {
  const b = await limpar(), m = criarMotor();
  const p = await b.transacao(t => m.salvarProduto(t, {sku: "x", nome: "X", custo: "1.234,56", saldo_inicial: 3}, "Marcos"));
  assert.equal(p.custo, 1234.56); assert.equal(p.saldo, 3); assert.match(p.criado, /^\d{4}-\d\d-\d\dT.*Z$/); assert.equal(p.reserva, null);
  const [mv] = await b.transacao(t => t.lista("movimentos", {produto_id: p.id}));
  assert.equal(typeof mv.id, "number"); assert.equal(mv.saldo_depois, 3);
});

test("a transação que falha não deixa nada, nem muda a versão", async () => {
  const b = await limpar(), m = criarMotor(), v = async () => (await b.transacao(t => t.acha("ajustes", {id: 1}))).versao, antes = await v();
  await assert.rejects(b.transacao(async t => {
    await m.salvarProduto(t, {sku: "a", nome: "A", saldo_inicial: 5});
    await m.movimentar(t, {tipo: "saida", itens: [{produto_id: "x' or 1=1 --", qtd: 1}]});
  }), /não encontrado/);
  assert.equal((await b.transacao(t => t.lista("produtos", {}))).length, 0); assert.equal(await v(), antes);
  await b.transacao(t => m.salvarProduto(t, {sku: "a", nome: "A"})); assert.equal(await v(), antes + 1);
});

test("o banco recusa apagar ou editar movimento, e saldo que não acompanha", async () => {
  const b = await limpar(), m = criarMotor(), p = await b.transacao(t => m.salvarProduto(t, {sku: "a", nome: "A", saldo_inicial: 5}));
  await assert.rejects(sql`delete from estoque.movimentos where produto_id = ${p.id}`, /não pode ser alterado/);
  await assert.rejects(sql`update estoque.movimentos set qtd = 9 where produto_id = ${p.id}`, /não pode ser alterado/);
  await assert.rejects(sql`insert into estoque.movimentos (produto_id, tipo, qtd, saldo_depois) values (${p.id}, 'entrada', 1, 99)`, /não acompanhou/);
});

test("quem usa a API pública não enxerga nada", async () => {
  for (const papel of ["anon", "authenticated"]) for (const tabela of ["contas", "produtos", "ajustes"])
    await assert.rejects(sql.begin(async s => { await s.unsafe(`set local role ${papel}`); await s.unsafe(`select * from estoque.${tabela}`); }), /permission denied/);
});

test("40 avisos ao mesmo tempo de 20 vendas do mesmo produto", async () => {
  const b = await limpar(), m = criarMotor();
  const {p, c} = await b.transacao(async t => {
    const p = await m.salvarProduto(t, {sku: "a", nome: "A", saldo_inicial: 50});
    const c = await t.cria("contas", {canal: "ml", apelido: "x", app_id: "1", app_secret: "x", desde: "2020-01-01T00:00:00Z"});
    await m.gravarAnuncio(t, c, {ext_id: "A1", titulo: "A", sku: "a", qtd: 50});
    return {p, c};
  });
  await Promise.all(Array.from({length: 40}, (_, i) => b.transacao(t => m.aplicarPedido(t, c, {ext_id: "P" + (i % 20), data: "2027-01-01T00:00:00Z", versao: 1, itens: [{ext_id: "A1", var_id: "", qtd: 2}]}))));
  assert.equal((await b.transacao(t => t.acha("produtos", {id: p.id}))).saldo, 10);
});

for (let i = 1; i <= 8; i++) test(`simulação no banco de verdade ${i}`, async () => {
  console.log("sim", i, JSON.stringify(await simular({criarBanco: limpar, semente: i * 104729, passos: 110})));
});
test.after(() => sql.end());
