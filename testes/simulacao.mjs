// Duas lojas vendendo ao mesmo tempo, com aviso perdido, repetido, fora de ordem e site caindo. No fim, tudo tem que bater.
import assert from "node:assert/strict";
import {criarMotor, disponivel, qtdDoAnuncio, recebeEnvio} from "../fonte/motor.js";
import {criarSincronia} from "../fonte/sincronia.js";
import {criarAcoes} from "../fonte/acoes.js";
import {criarLojaTeste} from "../fonte/canal_teste.js";

export async function simular({criarBanco, semente = 1, passos = 220, paralelo = true, atrasoMs = 4}) {
  let s = semente; const sorte = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), um = l => l[Math.floor(sorte() * l.length)], ate = n => 1 + Math.floor(sorte() * n);
  let relogio = Date.parse("2027-02-01T12:00:00Z"); const agora = () => relogio++;
  const espera = () => new Promise(r => setTimeout(r, sorte() * atrasoMs));
  const banco = await criarBanco(), motor = criarMotor({agora});
  const devolverDepois = fn => (sorte() < 0.5 ? fn() : setTimeout(fn, sorte() * 12));
  const lojas = {ml: criarLojaTeste({canal: "ml", nome: "Mercado Livre", estado: {}, agora, espera, devolverDepois}), shopee: criarLojaTeste({canal: "shopee", nome: "Shopee", estado: {}, agora, espera, devolverDepois})};
  const sincronia = criarSincronia({banco, motor, canais: lojas, agora});
  const acoes = criarAcoes({banco, motor, sincronia, canais: lojas, agora, enderecos: {}});
  const quem = {nome: "Teste"};

  const inicial = {}, prod = [];
  for (let i = 0; i < 6; i++) { const q = 5 + ate(25); const {produto} = await acoes.produto_salvar({sku: "P" + i, nome: "Produto " + i, saldo_inicial: q, custo: 10 + i}, quem); prod.push(produto); inicial[produto.id] = q; }
  const kits = [];
  for (let i = 0; i < 2; i++) kits.push((await acoes.produto_salvar({sku: "KIT" + i, nome: "Kit " + i, tipo: "kit", itens: [{componente_id: prod[i].id, qtd: 1 + i}, {componente_id: prod[i + 2].id, qtd: 1}]}, quem)).produto);
  let n = 0;
  for (const [nome, l] of Object.entries(lojas)) for (const p of [...prod, ...kits]) l.estado.anuncios.push({ext_id: nome + (++n), var_id: sorte() < 0.3 ? "v" + n : "", titulo: p.nome, sku: p.sku.toLowerCase(), qtd: 3, status: "ativo", logistica: "propria"});
  lojas.ml.estado.anuncios.push({ext_id: "mlFULL", var_id: "", titulo: "Produto 0 no Full", sku: "P0", qtd: 40, status: "ativo", logistica: "full"});
  const contas = {};
  for (const canal of ["ml", "shopee"]) {
    const c = await acoes.conta_salvar({canal, apelido: canal, app_id: "123456", app_secret: "segredo-longo"}, quem);
    await banco.transacao(t => t.altera("contas", c.id, {access_token: "x", refresh_token: "x", expira: "2030-01-01T00:00:00Z", loja_id: canal + "-1", desde: new Date(relogio).toISOString()}));
    const r = await acoes.conta_ler({id: c.id}); assert.equal(r.erro, undefined); assert.equal(r.observando, true);
    contas[canal] = c;
  }
  // observar não muda nada no site; ligar o envio acerta todos
  assert.ok(lojas.ml.estado.anuncios.filter(a => a.logistica !== "full").every(a => a.qtd === 3));
  const dois = (await banco.transacao(t => t.lista("anuncios", {conta_id: contas.shopee.id}))).find(a => a.sku_site === "p5");
  await acoes.anuncio_ligar({id: dois.id, produto_id: prod[5].id, fator: 2}, quem);
  for (const canal of ["ml", "shopee"]) await acoes.conta_modo({id: contas[canal].id, modo: "ativo"}, quem);

  const manual = {}; const pendentes = new Set(); let recusas = 0, vendas = 0, perdidos = 0, erros = 0;
  const soltar = p => { const q = p.catch(e => { if (!e.publico) { erros++; console.error(e); } }).finally(() => pendentes.delete(q)); pendentes.add(q); return paralelo ? null : q; };
  const avisar = (canal, pedido) => { if (sorte() < 0.25) { perdidos++; return; } const vezes = sorte() < 0.25 ? 2 : 1; const r = []; for (let i = 0; i < vezes; i++) r.push(soltar(sincronia.aviso(canal, {loja: canal + "-1", pedido}))); return Promise.all(r); };
  for (let i = 0; i < passos; i++) {
    const x = sorte(), canal = um(["ml", "shopee"]), loja = lojas[canal];
    if (x < 0.55) { const a = um(loja.estado.anuncios); if (a.qtd > 0) { const p = loja.vender([{ext_id: a.ext_id, var_id: a.var_id, qtd: Math.min(a.qtd, ate(2))}]); vendas++; await avisar(canal, p.ext_id); } else recusas++; }
    else if (x < 0.75 && loja.estado.pedidos.length) { const p = um(loja.estado.pedidos); if (!p.cancelado) { loja.mudarPedido(p.ext_id, sorte() < 0.5 ? {despachado: true} : {cancelado: true}); await avisar(canal, p.ext_id); } }
    else if (x < 0.87) { const p = um(prod), q = ate(6); manual[p.id] = (manual[p.id] || 0) + q; await soltar(acoes.movimentar({tipo: "entrada", itens: [{produto_id: p.id, qtd: q, custo: 10}]}, quem)); }
    else if (x < 0.92) { loja.estado.fora_do_ar = true; setTimeout(() => (loja.estado.fora_do_ar = false), 15); }
    else await soltar(sincronia.rodar(contas[canal].id));
    if (sorte() < 0.3) await espera();
  }
  lojas.ml.estado.fora_do_ar = lojas.shopee.estado.fora_do_ar = false;
  while (pendentes.size) await Promise.all([...pendentes]);
  await new Promise(r => setTimeout(r, 25)); lojas.ml.estado.fora_do_ar = lojas.shopee.estado.fora_do_ar = false;
  for (let i = 0; i < 2; i++) { relogio += 5 * 60_000; await sincronia.rotina(); }
  assert.equal(erros, 0);

  // ---------------- conferência final
  const e = await banco.transacao(async t => ({produtos: await t.lista("produtos", {}), mov: await t.lista("movimentos", {}), kit: await t.lista("kit_itens", {}), an: await t.lista("anuncios", {}), ped: await t.lista("pedidos", {}), contas: await t.lista("contas", {}), aj: await t.acha("ajustes", {id: 1})}));
  const porId = new Map(e.produtos.map(p => [p.id, p])), quer = {};
  for (const p of prod) quer[p.id] = inicial[p.id] + (manual[p.id] || 0);
  for (const canal of ["ml", "shopee"]) for (const p of lojas[canal].estado.pedidos) {
    if (p.full || (p.cancelado && !p.despachado)) continue;
    const visto = e.ped.find(o => o.conta_id === contas[canal].id && o.ext_id === p.ext_id);
    if (p.cancelado && !visto) continue;                                                   // cancelado sem nunca ter sido visto
    for (const i of p.itens) { const a = e.an.find(a => a.conta_id === contas[canal].id && a.ext_id === i.ext_id && a.var_id === i.var_id), pr = porId.get(a.produto_id);
      for (const r of pr.tipo === "kit" ? e.kit.filter(k => k.kit_id === pr.id).map(k => [k.componente_id, k.qtd]) : [[pr.id, 1]]) quer[r[0]] -= r[1] * a.fator * i.qtd; }
  }
  for (const p of prod) {
    assert.equal(e.mov.filter(m => m.produto_id === p.id).reduce((s, m) => s + m.qtd, 0), porId.get(p.id).saldo, "saldo = soma dos movimentos");
    assert.equal(porId.get(p.id).saldo, quer[p.id], `saldo de ${p.sku} bate com o que as lojas venderam`);
  }
  assert.equal(new Set(e.ped.map(p => p.conta_id + p.ext_id)).size, e.ped.length);
  const paradas = e.contas.filter(c => c.freio || c.erro);
  if (!paradas.length) for (const a of e.an.filter(recebeEnvio)) {
    const loja = lojas[a.conta_id === contas.ml.id ? "ml" : "shopee"].estado.anuncios.find(x => x.ext_id === a.ext_id && x.var_id === a.var_id), p = porId.get(a.produto_id);
    assert.equal(loja.qtd, qtdDoAnuncio(a, disponivel(p, porId, e.kit, e.aj)), `anúncio ${a.ext_id} mostra a quantidade certa`);
  }
  return {vendas, recusas, perdidos, negativos: e.produtos.filter(p => p.saldo < 0).length, paradas: paradas.map(c => c.erro || "freio"), movimentos: e.mov.length};
}
