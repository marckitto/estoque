// Do começo ao fim: servidor rodando de verdade (Deno + Postgres), falando com um ML e uma Shopee falsos por HTTP.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import postgres from "postgres";
import {opcoesPostgres} from "../servidor/banco.js";
import {criarFalsoML, criarFalsaShopee} from "./falsos.mjs";

const PG = "postgres://postgres@127.0.0.1:5499/postgres", BASE = "http://127.0.0.1:8787/functions/v1/estoque";
const sql = postgres(PG, {...opcoesPostgres, onnotice() {}});
const dormir = ms => new Promise(r => setTimeout(r, ms));
async function ate(fn, oque, prazo = 6000) { const fim = Date.now() + prazo; let ultimo; while (Date.now() < fim) { try { ultimo = await fn(); if (ultimo) return ultimo; } catch (e) { ultimo = e; } await dormir(40); } assert.fail(`não aconteceu: ${oque} (último: ${ultimo?.message || JSON.stringify(ultimo)})`); }
let deno, saida = "", ml, sh, chave;
const pedir = async (acao, dados = {}, k = chave) => { const r = await fetch(BASE, {method: "POST", headers: {"content-type": "application/json", ...(k ? {"x-aparelho": k} : {}), "x-forwarded-for": "9.9.9.9"}, body: JSON.stringify({acao, dados})}); return {status: r.status, ...(await r.json())}; };
const faz = async (acao, dados) => { const r = await pedir(acao, dados); assert.equal(r.erro, undefined, `${acao}: ${r.erro}`); return r.dados; };
const avisar = canal => async corpo => { const t = Date.now(), r = await fetch(`${BASE}/${canal}/aviso`, {method: "POST", body: JSON.stringify(corpo)}); const texto = await r.text(); assert.ok(r.ok); if (canal === "shopee") assert.equal(texto, ""); tempos.push(Date.now() - t); };
const tempos = [];
const lerConta = id => ate(async () => { const r = await faz("conta_ler", {id}); return !r.ocupada && r; }, "conta livre para ler");

test.before(async () => {
  await sql.unsafe(`truncate estoque.registro, estoque.movimentos, estoque.pedidos, estoque.anuncios, estoque.kit_itens, estoque.contas, estoque.produtos, estoque.aparelhos, estoque.tentativas restart identity cascade;
    update estoque.ajustes set reserva_padrao = 0, dias_compra = 30, codigo_hash = null, abrir_ate = null, endereco_tela = null where id = 1`);
  ml = await criarFalsoML({porta: 8791, redirect: `${BASE}/ml/retorno`, avisar: avisar("ml")});
  sh = await criarFalsaShopee({porta: 8792, redirect: `${BASE}/shopee/retorno`, avisar: avisar("shopee")});
  deno = spawn("node_modules/.bin/deno", ["run", "-A", process.env.FUNCAO || "saida/funcao/index.ts"], {env: {...process.env, SUPABASE_DB_URL: PG, ESTOQUE_BASE: BASE, PORTA: "8787", ML_API: "http://127.0.0.1:8791", ML_LOGIN: "http://127.0.0.1:8791", SHOPEE_API: "http://127.0.0.1:8792", SHOPEE_LOGIN: "http://127.0.0.1:8792", NO_COLOR: "1", DENO_NO_UPDATE_CHECK: "1"}});
  deno.stdout.on("data", d => (saida += d)); deno.stderr.on("data", d => (saida += d));
  await ate(async () => (await fetch(BASE + "/ml/aviso")).ok, "servidor no ar", 60_000);
});
test.after(async () => { deno?.kill(); ml?.fechar(); sh?.fechar(); await sql.end({timeout: 2}); setTimeout(() => process.exit(), 1500).unref(); const erros = saida.split("\n").filter(l => /estoque/.test(l)); if (erros.length) console.log("LOG DO SERVIDOR:\n" + erros.slice(0, 20).join("\n")); });

test("porta fechada até liberar; código errado conta tentativas; aparelho sem chave não entra", async () => {
  assert.deepEqual((await pedir("situacao")).dados, {tem_codigo: false, pode_criar: false});
  assert.match((await pedir("primeiro_acesso", {codigo: "pote-azul-9912", nome: "Marcos"})).erro, /está fechado/);
  await sql`update estoque.ajustes set abrir_ate = now() + interval '1 day' where id = 1`;
  assert.match((await pedir("primeiro_acesso", {codigo: "curto", nome: "Marcos"})).erro, /8 caracteres/);
  chave = (await pedir("primeiro_acesso", {codigo: "pote-azul-9912", nome: "Marcos"})).dados.chave; assert.match(chave, /^[0-9a-f]{64}$/);
  assert.match((await pedir("primeiro_acesso", {codigo: "outro-codigo-1", nome: "Invasor"})).erro, /já foi criado/);
  assert.equal((await pedir("tudo", {}, null)).status, 401); assert.equal((await pedir("tudo", {}, "0".repeat(64))).status, 401);
  assert.equal((await pedir("constructor")).status, 404); assert.equal((await pedir("__proto__")).status, 404);
  const [a] = await sql`select codigo_hash from estoque.ajustes`; assert.ok(!a.codigo_hash.includes("pote"));
});

test("cadastro e entrada", async () => {
  for (const [sku, nome, q] of [["POTE-1L", "Pote 1 L", 20], ["GARRAFA", "Garrafa 750 ml", 8], ["CAMISA-A", "Camiseta azul", 6], ["CAMISA-V", "Camiseta verde", 4]]) await faz("produto_salvar", {sku, nome, saldo_inicial: q, custo: "10,00"});
  const t = await faz("tudo"); assert.equal(t.produtos.length, 4); assert.equal(t.eu.nome, "Marcos");
  assert.equal((await faz("tudo", {versao: t.versao})).igual, true);
  assert.equal((await pedir("produto_salvar", {sku: "pote-1l", nome: "x"})).campo, "sku");
});

let contaML, contaSH;
test("ligar o Mercado Livre: autoriza, lê os anúncios e casa pelo código", async () => {
  ml.item("MLB1", {title: "Pote hermético 1 L", sku: "pote-1l", available_quantity: 3, user_product_id: "MLBU1"});
  ml.item("MLB2", {title: "Pote hermético 1 L premium", sku: "POTE-1L", available_quantity: 3, user_product_id: "MLBU1"});
  ml.item("MLB3", {title: "Garrafa", available_quantity: 5});                                                       // sem código
  ml.item("MLB4", {title: "Camiseta", available_quantity: 9, variations: [{id: 11, available_quantity: 5, price: 40, attribute_combinations: [{name: "Cor", value_name: "Azul"}], attributes: [{id: "SELLER_SKU", value_name: "CAMISA-A"}]}, {id: 12, available_quantity: 4, price: 40, attribute_combinations: [{name: "Cor", value_name: "Verde"}], attributes: [{id: "SELLER_SKU", value_name: "camisa-v"}]}]});
  ml.item("MLB5", {title: "Garrafa no Full", sku: "GARRAFA", available_quantity: 30, shipping: {logistic_type: "fulfillment"}});
  assert.match((await pedir("conta_salvar", {canal: "ml", apelido: "ML", app_id: "abc", app_secret: "x"})).erro, /só números/);
  contaML = (await faz("conta_salvar", {canal: "ml", apelido: "Mercado Livre", app_id: ml.app.id, app_secret: "errada-123"})).id;
  let {url} = await faz("conta_autorizar", {id: contaML, tela: "https://exemplo.github.io/estoque/#canais"});
  let r = await fetch(url, {redirect: "manual"}); r = await fetch(r.headers.get("location"), {redirect: "manual"});
  assert.match(decodeURIComponent(r.headers.get("location")), /^https:\/\/exemplo\.github\.io\/estoque\/#erro=.*chave secreta/);
  await faz("conta_salvar", {id: contaML, apelido: "Mercado Livre", app_id: ml.app.id, app_secret: ml.app.secret});
  ({url} = await faz("conta_autorizar", {id: contaML})); r = await fetch(url, {redirect: "manual"}); const volta = r.headers.get("location");
  r = await fetch(volta, {redirect: "manual"}); assert.equal(r.status, 302); assert.match(r.headers.get("location"), /#autorizada=LOJA_TESTE/);
  r = await fetch(volta, {redirect: "manual"}); assert.match(decodeURIComponent(r.headers.get("location")), /já foi usado/);
  const t = await ate(async () => { const t = await faz("tudo"); return t.contas[0].lido_ate && t.anuncios.length === 6 && t; }, "anúncios lidos");
  const c = t.contas[0]; assert.equal(c.nome_loja, "LOJA_TESTE"); assert.equal(c.modo, "observar"); assert.ok(!JSON.stringify(t).includes(ml.app.secret)); assert.ok(!/APP_USR|TG-/.test(JSON.stringify(t)));
  const nome = a => t.produtos.find(p => p.id === a.produto_id)?.sku, de = (x, v = "") => t.anuncios.find(a => a.ext_id === x && a.var_id === v);
  assert.equal(nome(de("MLB1")), "POTE-1L"); assert.equal(nome(de("MLB4", "11")), "CAMISA-A"); assert.equal(de("MLB4", "12").variacao, "Verde"); assert.equal(de("MLB3").produto_id, null); assert.equal(de("MLB5").logistica, "full"); assert.equal(de("MLB5").qtd_full, 30);
  assert.equal(ml.estado.itens.MLB1.available_quantity, 3, "em observação não muda nada");
});

test("ligar a Shopee e mandar as quantidades para os dois", async () => {
  sh.item(501, {sku: "POTE-1L", qtd: 1}); sh.item(502, {modelos: [{id: 91, nome: "Azul", sku: "CAMISA-A", qtd: 0}, {id: 92, nome: "Verde", sku: "CAMISA-V", qtd: 0}]}); sh.item(503, {sku: "GARRAFA", qtd: 2});
  contaSH = (await faz("conta_salvar", {canal: "shopee", apelido: "Shopee", app_id: sh.app.id, app_secret: sh.app.secret})).id;
  const {url} = await faz("conta_autorizar", {id: contaSH}); let r = await fetch(url, {redirect: "manual"}); r = await fetch(r.headers.get("location"), {redirect: "manual"}); assert.match(r.headers.get("location"), /#autorizada=Loja%20Teste/);
  await ate(async () => { const t = await faz("tudo"); return t.contas[1].lido_ate && t.anuncios.filter(a => a.conta_id === contaSH && a.produto_id).length === 4; }, "Shopee lida");
  assert.equal(sh.estado.avisos.callback_url, `${BASE}/shopee/aviso`); assert.ok(sh.estado.avisos.set_push_config_on.includes(3));
  const {plano} = await faz("conta_previa", {id: contaML}); assert.deepEqual(plano.map(p => `${p.titulo}: ${p.de} para ${p.para}`).sort(), ["Camiseta: 5 para 6", "Pote hermético 1 L premium: 3 para 20", "Pote hermético 1 L: 3 para 20"]);
  await faz("conta_modo", {id: contaML, modo: "ativo"}); await faz("conta_modo", {id: contaSH, modo: "ativo"});
  assert.equal(ml.estado.itens.MLB1.available_quantity, 20); assert.equal(ml.estado.itens.MLB2.available_quantity, 20); assert.deepEqual(ml.estado.itens.MLB4.variations.map(v => v.available_quantity), [6, 4]);
  assert.deepEqual([sh.qtd(501), sh.qtd(502, 91), sh.qtd(502, 92), sh.qtd(503)], [20, 6, 4, 8]);
});

test("vendeu no ML, baixou na Shopee; vendeu na Shopee, baixou no ML", async () => {
  await ml.vender("MLB1", 2); await ate(() => sh.qtd(501) === 18 && ml.estado.itens.MLB2.available_quantity === 18, "18 nos dois");
  const sn = await sh.vender(501, 3); await ate(() => ml.estado.itens.MLB1.available_quantity === 15 && sh.qtd(501) === 15, "15 nos dois");
  await sh.mudar(sn, {order_status: "CANCELLED"}); await ate(() => ml.estado.itens.MLB1.available_quantity === 18 && sh.qtd(501) === 18, "cancelou, voltou para 18");
  await ml.vender("MLB4", 1, {variacao: 12}); await ate(() => sh.qtd(502, 92) === 3, "variação verde 3");
  assert.equal(ml.estado.itens.MLB4.variations.length, 2);
  const antes = (await faz("tudo")).produtos.find(p => p.sku === "GARRAFA").saldo; await ml.vender("MLB5", 4, {tipo: "fulfillment"}); await dormir(300);
  const t = await faz("tudo"), g = t.produtos.find(p => p.sku === "GARRAFA"); assert.equal(g.saldo, antes); assert.equal(t.vendas[g.id].d30, 4); assert.equal(sh.qtd(503), 8);
  assert.ok(Math.max(...tempos) < 500, `resposta ao aviso em até 500 ms (pior: ${Math.max(...tempos)} ms)`);
});

test("cancelou depois de enviado: pergunta antes de devolver", async () => {
  const o = await ml.vender("MLB1", 1); await ate(() => sh.qtd(501) === 17, "17"); await ml.mudar(o, null, "shipped"); await dormir(150); await ml.mudar(o, "cancelled");
  const t = await ate(async () => { const t = await faz("tudo"); return t.a_conferir.length === 1 && t; }, "devolução a conferir"); assert.equal(sh.qtd(501), 17);
  await faz("devolucao_resolver", {pedido_id: t.a_conferir[0].id, voltou: true}); await ate(() => sh.qtd(501) === 18 && ml.estado.itens.MLB1.available_quantity === 18, "voltou para 18");
});

test("venda de anúncio sem produto espera; ligar baixa e acerta os outros", async () => {
  await ml.vender("MLB3", 1); const t = await ate(async () => { const t = await faz("tudo"); return t.sem_vinculo.length === 1 && t; }, "venda sem produto"); assert.equal(sh.qtd(503), 8);
  await faz("anuncio_ligar", {id: t.anuncios.find(a => a.ext_id === "MLB3").id, produto_id: t.produtos.find(p => p.sku === "GARRAFA").id});
  await ate(() => sh.qtd(503) === 7 && ml.estado.itens.MLB3.available_quantity === 7, "garrafa 7 nos dois"); assert.equal((await faz("tudo")).sem_vinculo.length, 0);
});

test("aviso perdido é recuperado pela conferência periódica, que exige o segredo", async () => {
  await sh.vender(501, 2, {mudo: true}); await dormir(200); assert.equal(ml.estado.itens.MLB1.available_quantity, 18);
  assert.equal((await fetch(BASE + "/rotina", {method: "POST"})).status, 403);
  const [{segredo_rotina}] = await sql`select segredo_rotina from estoque.ajustes`; assert.equal((await fetch(BASE + "/rotina", {method: "POST", headers: {"x-segredo": segredo_rotina}})).status, 200);
  await ate(() => ml.estado.itens.MLB1.available_quantity === 16, "16 no ML");
});

test("acesso vencido renova uma vez só, mesmo com vários avisos juntos", async () => {
  await sql`update estoque.contas set expira = now() - interval '1 minute' where id = ${contaML}`; for (const k of Object.keys(ml.estado.tokens)) ml.estado.tokens[k] = 0; const antes = ml.estado.trocas;
  await Promise.all([ml.vender("MLB1", 1), ml.vender("MLB1", 1), ml.vender("MLB2", 1), sh.vender(501, 1)]); await ate(() => ml.estado.itens.MLB1.available_quantity === 12 && sh.qtd(501) === 12, "12 nos dois");
  assert.equal(ml.estado.trocas - antes, 1); assert.equal((await faz("tudo")).contas[0].erro, null);
});

test("rajada de avisos com o acesso vencido não prende as conexões do banco", async () => {
  await sql`update estoque.contas set expira = now() - interval '1 minute' where id = ${contaML}`; for (const k of Object.keys(ml.estado.tokens)) ml.estado.tokens[k] = 0; const antes = ml.estado.trocas;
  const [{ext_id}] = await sql`select ext_id from estoque.pedidos where conta_id = ${contaML} order by data desc limit 1`;
  await Promise.all(Array.from({length: 16}, () => avisar("ml")({resource: `/orders/${ext_id}`, user_id: 777, topic: "orders_v2", attempts: 1})));
  await ate(() => ml.estado.trocas - antes === 1, "renovou uma vez"); const r = await Promise.race([faz("tudo"), dormir(4000)]); assert.ok(r, "o servidor continua respondendo"); assert.equal(r.contas[0].erro, null);
});

test("site caindo e pedindo calma: tenta de novo e chega lá", async () => {
  ml.estado.falhar = 2; ml.estado.limitar = 1; await faz("movimentar", {tipo: "entrada", itens: [{produto_id: (await faz("tudo")).produtos.find(p => p.sku === "POTE-1L").id, qtd: 3, custo: "12"}], motivo: "NF 123"});
  await ate(() => ml.estado.itens.MLB1.available_quantity === 15 && sh.qtd(501) === 15, "15 nos dois", 15_000);
});

test("promoção da Shopee segura quantidade menor: o erro aparece no anúncio e o resto segue", async () => {
  sh.estado.reservado[501] = 14; const p = (await faz("tudo")).produtos.find(p => p.sku === "POTE-1L"); await faz("movimentar", {tipo: "saida", motivo: "Venda fora dos sites", itens: [{produto_id: p.id, qtd: 5}]});
  await ate(() => ml.estado.itens.MLB1.available_quantity === 10, "ML em 10"); const a = await ate(async () => (await faz("tudo")).anuncios.find(a => a.ext_id === "501" && a.erro), "erro no anúncio"); assert.match(a.erro, /promoção/); assert.equal(sh.qtd(501), 15);
  sh.estado.reservado = {}; await faz("anuncio_tentar", {id: a.id}); assert.equal(sh.qtd(501), 10); assert.equal((await faz("tudo")).anuncios.find(x => x.id === a.id).erro, null);
});

test("freio: muitos anúncios indo a zero de uma vez param até confirmar", async () => {
  for (let i = 0; i < 6; i++) { await faz("produto_salvar", {sku: "F" + i, nome: "Freio " + i, saldo_inicial: 5}); sh.item(600 + i, {sku: "F" + i, qtd: 5}); } await faz("conta_ler", {id: contaSH});
  const t = await faz("tudo"); await faz("movimentar", {tipo: "saida", itens: t.produtos.filter(p => /^F\d/.test(p.sku)).map(p => ({produto_id: p.id, qtd: 5}))});
  await ate(async () => (await faz("tudo")).contas[1].freio === 6, "freio puxado"); assert.equal(sh.qtd(600), 5); await faz("conta_liberar", {id: contaSH}); assert.equal(sh.qtd(600), 0); assert.equal((await faz("tudo")).contas[1].freio, null);
});

test("autorização derrubada e chave vencida viram recado claro e não insistem", async () => {
  for (const k of Object.keys(ml.estado.tokens)) delete ml.estado.tokens[k]; ml.estado.refresh = {}; await sql`update estoque.contas set expira = now() - interval '1 minute' where id = ${contaML}`;
  const r = await lerConta(contaML); assert.match(r.erro, /Autorize de novo/); assert.equal((await faz("tudo")).contas[0].erro_tipo, "reconectar");
  for (let q = -1; q !== ml.estado.chamadas.length;) { q = ml.estado.chamadas.length; await dormir(400); } // deixa terminar o que já estava no ar
  const n = ml.estado.chamadas.length, [{segredo_rotina}] = await sql`select segredo_rotina from estoque.ajustes`; await fetch(BASE + "/rotina", {method: "POST", headers: {"x-segredo": segredo_rotina}}); await avisar("ml")({resource: "/orders/1", user_id: 777, topic: "orders_v2"}); await dormir(300); assert.deepEqual(ml.estado.chamadas.slice(n), [], "não fica batendo na porta");
  sh.estado.chaveVencida = true; assert.match((await faz("conta_ler", {id: contaSH})).erro, /180 dias/); sh.estado.chaveVencida = false; await faz("conta_salvar", {id: contaSH, apelido: "Shopee", app_id: sh.app.id, app_secret: sh.app.secret}); assert.equal((await faz("tudo")).contas[1].erro, null);
  sh.estado.ip = true; assert.match((await faz("conta_ler", {id: contaSH})).erro, /dados do comprador/); sh.estado.ip = false; assert.equal((await faz("conta_ler", {id: contaSH})).erro, undefined);
  const {url} = await faz("conta_autorizar", {id: contaML}); let v = await fetch(url, {redirect: "manual"}); await fetch(v.headers.get("location"), {redirect: "manual"}); await ate(async () => { const c = (await faz("tudo")).contas[0]; return !c.erro && c.ligada; }, "ML de volta");
});

test("conta com depósito no ML e variação sem endereço próprio", async () => {
  ml.estado.usuario.tags.push("warehouse_management"); ml.estado.stock.MLBU1 = {v: 7, conflitos: 1, locations: [{type: "seller_warehouse", store_id: "55", network_node_id: "BRP1", quantity: 1}]}; await sql`update estoque.contas set multi_deposito = true where id = ${contaML}`; await lerConta(contaML);
  const p = (await faz("tudo")).produtos.find(p => p.sku === "POTE-1L"); await faz("contar", {produto_id: p.id, contado: 11, descontar: false}); await ate(() => ml.estado.stock.MLBU1.locations[0].quantity === 11, "depósito com 11");
  ml.estado.usuario.tags.pop(); await sql`update estoque.contas set multi_deposito = false where id = ${contaML}`; ml.estado.semSubrecurso = true; await lerConta(contaML); const c = (await faz("tudo")).produtos.find(p => p.sku === "CAMISA-A"); await faz("contar", {produto_id: c.id, contado: 2, descontar: false});
  await ate(() => ml.estado.itens.MLB4.variations.find(v => v.id === 11)?.available_quantity === 2, "variação pelo caminho antigo"); assert.equal(ml.estado.itens.MLB4.variations.length, 2, "a outra variação continua lá");
});

test("nada do comprador fica guardado; cópia de segurança não leva chaves", async () => {
  const tudo = JSON.stringify(await sql`select * from estoque.pedidos`); assert.ok(!/Fulana|Secreta/.test(tudo)); const c = JSON.stringify(await faz("copia")); assert.ok(!c.includes(ml.app.secret) && !c.includes(sh.app.secret) && !/APP_USR|refresh_token/.test(c));
  const [x] = await sql`select count(*)::int as n from estoque.produtos p where p.saldo <> (select coalesce(sum(qtd), 0) from estoque.movimentos m where m.produto_id = p.id)`; assert.equal(x.n, 0);
});

test("trocar o código derruba os outros aparelhos; tentativas demais travam", async () => {
  const outra = (await pedir("entrar", {codigo: "pote-azul-9912", nome: "Ajudante"}, null)).dados.chave; assert.equal((await pedir("tudo", {}, outra)).status, 200);
  await faz("codigo_trocar", {atual: "pote-azul-9912", novo: "garrafa-verde-77"}); assert.equal((await pedir("tudo", {}, outra)).status, 401); assert.equal((await pedir("tudo")).status, 200);
  for (let i = 0; i < 8; i++) assert.match((await pedir("entrar", {codigo: "chute-" + i + "-errado", nome: "Robô"}, null)).erro, /Código errado/);
  const r = await pedir("entrar", {codigo: "garrafa-verde-77", nome: "Robô"}, null); assert.equal(r.status, 429); assert.match(r.erro, /15 minutos/);
});
