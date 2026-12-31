// Modo de teste: o sistema inteiro dentro da página, com duas lojas de mentira e produtos de exemplo.
// Usa o mesmo motor, a mesma sincronia e as mesmas ações do servidor. Só as lojas e o banco são de brinquedo.
import {criarMotor} from "./motor.js";
import {criarSincronia} from "./sincronia.js";
import {criarAcoes} from "./acoes.js";
import {criarMemoria} from "./memoria.js";
import {criarLojaTeste} from "./canal_teste.js";

const GAVETA = "estoque-central-teste-5", DIA = 86_400_000;
// "fica" é quanto sobra hoje: o saldo inicial é calculado para a história sempre terminar igual, em qualquer dia do ano.
const PRODUTOS = [
  {sku: "POTE-1L", nome: "Pote hermético 1 L", custo: 11.9, minimo: 10, local: "A1", fica: 44, ean: "7890000000017"},
  {sku: "POTE-500", nome: "Pote hermético 500 ml", custo: 8.4, minimo: 10, local: "A1", fica: 61, ean: "7890000000024"},
  {sku: "GAR-750", nome: "Garrafa térmica 750 ml", custo: 32.5, minimo: 6, local: "A2", fica: 27, ean: "7890000000031"},
  {sku: "ORG-GAV", nome: "Organizador de gaveta com 6 divisórias", custo: 14.2, minimo: 8, local: "B1", fica: 24, ean: "7890000000048"},
  {sku: "QC-FAZ", nome: "Quebra-cabeça de madeira Fazenda, 24 peças", custo: 16.8, minimo: 5, local: "C1", fica: 19, ean: "7890000000055"},
  {sku: "MEM-ANI", nome: "Jogo da memória Animais, madeira", custo: 15.1, minimo: 5, local: "C1", fica: 0, ean: "7890000000062"},
  {sku: "LUM-LED", nome: "Luminária de mesa LED dobrável", custo: 27.9, minimo: 4, local: "B3", fica: 3, ean: "7890000000079"},
  {sku: "ESC-TRIO", nome: "Escova multiuso, jogo com 3", custo: 6.3, minimo: 12, local: "B2", fica: 10, ean: "7890000000086"},
];
// anúncio: [site, código do anúncio, sku, título, peso na sorte das vendas, full]
const ANUNCIOS = [
  ["ml", "MLB4100000001", "POTE-1L", "Pote Hermético 1 Litro Vedação 4 Travas", 5], ["shopee", "22100000001", "POTE-1L", "Pote Hermético 1L Tampa 4 Travas Vedação Total", 7],
  ["ml", "MLB4100000002", "POTE-500", "Pote Hermético 500 ml Marmita Vedada", 4], ["shopee", "22100000002", "POTE-500", "Pote Hermético 500ml Marmita Fitness", 9],
  ["ml", "MLB4100000003", "KIT-POTES", "Kit 4 Potes Herméticos 2 Grandes 2 Médios", 4], ["shopee", "22100000003", "KIT-POTES", "Kit 4 Potes Herméticos Cozinha Organizada", 3],
  ["ml", "MLB4100000004", "GAR-750", "Garrafa Térmica Inox 750 ml", 5], ["ml", "MLB4100000005", "GAR-750", "Garrafa Térmica Inox 750 ml Full", 6, true], ["shopee", "22100000004", "GAR-750", "Garrafa Térmica 750ml Inox Quente e Frio", 4],
  ["ml", "MLB4100000006", "ORG-GAV", "Organizador De Gaveta 6 Divisórias", 4], ["shopee", "22100000005", "ORG-GAV", "Organizador de Gaveta Colmeia 6 Divisórias", 5],
  ["ml", "MLB4100000007", "QC-FAZ", "Quebra-cabeça Madeira Fazenda 24 Peças", 5], ["shopee", "22100000006", "QC-FAZ", "Quebra Cabeça Infantil Madeira Fazendinha", 3],
  ["ml", "MLB4100000008", "MEM-ANI", "Jogo Da Memória Animais Madeira", 3], ["shopee", "22100000007", "MEM-ANI", "Jogo da Memória Bichos em Madeira", 3],
  ["ml", "MLB4100000009", "LUM-LED", "Luminária De Mesa Led Dobrável Usb", 3], ["shopee", "22100000008", "ESC-TRIO", "Kit 3 Escovas de Limpeza Multiuso", 6],
];

export async function criarTeste({guardar = true} = {}) {
  let relogio = null, lento = false;
  const agora = () => relogio ?? Date.now();
  const espera = () => (lento ? new Promise(r => setTimeout(r, 420 + Math.random() * 380)) : Promise.resolve());
  const ler = () => { try { return JSON.parse(localStorage.getItem(GAVETA)); } catch { return null; } };
  const salvo = guardar ? ler() : null;
  const banco = criarMemoria(salvo?.banco || null), estados = salvo?.lojas || {ml: {}, shopee: {}};
  const lojas = {ml: criarLojaTeste({canal: "ml", nome: "Mercado Livre", estado: estados.ml, agora, espera}), shopee: criarLojaTeste({canal: "shopee", nome: "Shopee", estado: estados.shopee, agora, espera})};
  const motor = criarMotor({agora}), sincronia = criarSincronia({banco, motor, canais: lojas, agora});
  const acoes = criarAcoes({banco, motor, sincronia, canais: lojas, agora, depois: fn => fn(), enderecos: {}});
  const gravar = () => { if (guardar) try { localStorage.setItem(GAVETA, JSON.stringify({banco: banco.dados, lojas: estados})); } catch { /* sem espaço ou bloqueado: o teste continua, só não fica guardado */ } };
  const quem = {nome: "Você"};
  if (!salvo) { await povoar(); gravar(); }
  lento = true;

  async function povoar() {
    let s = 20270; const sorte = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296), hoje = Date.now(), HORA = 3_600_000;
    // A agenda dos 30 dias vem primeiro. O horário é sempre o de Brasília, das 8h às 22h, e anda para a frente.
    const pesos = ANUNCIOS.flatMap(a => Array(a[4]).fill(a)), dia0 = Date.parse(new Intl.DateTimeFormat("en-CA", {timeZone: "America/Sao_Paulo"}).format(new Date(hoje)) + "T00:00:00-03:00"), inicioDoDia = d => dia0 - (30 - d) * DIA;
    const vendas = []; for (let d = 0; d <= 30; d++) {
      const dia = inicioDoDia(d), semana = new Date(dia + 12 * HORA).getUTCDay(), n = Math.round(2 + sorte() * 4 + (semana === 0 || semana === 1 ? 2 : 0) + d / 15);
      vendas.push(Array.from({length: n}, () => { const [site, ext, sku, , , full] = pesos[Math.floor(sorte() * pesos.length)]; return {t: Math.floor(dia + (8 + sorte() * 14) * HORA), site, ext, sku, full, qtd: sorte() < .86 ? 1 : 2}; }).filter(v => v.t < hoje - 25 * 60_000).sort((a, b) => a.t - b.t));
    }
    const sai = (sku, de, ate) => vendas.slice(de, ate).flat().filter(v => !v.full).reduce((t, v) => t + (v.sku === sku ? v.qtd : v.sku === "KIT-POTES" && sku.startsWith("POTE") ? 2 * v.qtd : 0), 0);
    const compras = {12: {"POTE-1L": 48, "POTE-500": 60, "GAR-750": 24}, 21: {"ORG-GAV": 24, "QC-FAZ": 20, "ESC-TRIO": 12}}, comeco = {}, avulsas = {"POTE-500": 1, "ORG-GAV": 2, "QC-FAZ": 1};
    for (const p of PRODUTOS) {
      const dia = Object.keys(compras).find(d => compras[d][p.sku]), total = p.fica + sai(p.sku, 0, 31) + (avulsas[p.sku] || 0), antes = dia ? sai(p.sku, 0, Number(dia)) + 3 : 0;
      comeco[p.sku] = dia ? Math.max(antes, total - compras[dia][p.sku]) : total; if (dia) compras[dia][p.sku] = total - comeco[p.sku];
    }
    relogio = hoje - 34 * DIA;
    const id = {};
    for (const p of PRODUTOS) id[p.sku] = (await acoes.produto_salvar({...p, saldo_inicial: comeco[p.sku]}, quem)).produto.id;
    id["KIT-POTES"] = (await acoes.produto_salvar({sku: "KIT-POTES", nome: "Kit 4 potes herméticos", tipo: "kit", minimo: 3, itens: [{componente_id: id["POTE-1L"], qtd: 2}, {componente_id: id["POTE-500"], qtd: 2}]}, quem)).produto.id;
    for (const [site, ext, sku, titulo, , full] of ANUNCIOS) estados[site].anuncios.push({ext_id: ext, var_id: "", titulo, sku, qtd: full ? 60 : 500, status: "ativo", logistica: full ? "full" : "propria", preco: Math.round((PRODUTOS.find(p => p.sku === sku)?.custo || 38) * 2.6) + .9});
    estados.shopee.anuncios.push({ext_id: "22100000009", var_id: "", titulo: "Garrafa Térmica 750ml Promoção Volta às Aulas", sku: null, qtd: 5, status: "ativo", logistica: "propria", preco: 79.9});
    const conta = {};
    for (const [canal, apelido] of [["ml", "Mercado Livre"], ["shopee", "Shopee"]]) {
      conta[canal] = (await acoes.conta_salvar({canal, apelido, app_id: "123456789", app_secret: "chave-de-teste"}, quem)).id;
      await banco.transacao(t => t.altera("contas", conta[canal], {access_token: "teste", refresh_token: "teste", expira: new Date(hoje + 3650 * DIA).toISOString(), loja_id: canal + "-1", nome_loja: "Loja de exemplo", desde: new Date(relogio).toISOString(), modo: "ativo", chave_em: new Date(hoje).toISOString()}));
      await sincronia.lerAnuncios(conta[canal]);
    }
    await sincronia.enviarTodas();
    const passar = async (site, ped, campos) => { lojas[site].mudarPedido(ped.ext_id, campos); await sincronia.aviso(site, {loja: site + "-1", pedido: ped.ext_id}); };
    const vender = async (site, ext, qtd) => { const p = lojas[site].vender([{ext_id: ext, qtd}]); await sincronia.aviso(site, {loja: site + "-1", pedido: p.ext_id}); return p; };
    for (let d = 0; d <= 30; d++) {
      const dia = inicioDoDia(d);
      if (compras[d]) { relogio = dia + 7.5 * HORA; await acoes.movimentar({tipo: "entrada", motivo: `Compra: NF ${4100 + d}`, itens: Object.entries(compras[d]).filter(x => x[1] > 0).map(([sku, qtd]) => ({produto_id: id[sku], qtd, custo: PRODUTOS.find(p => p.sku === sku).custo}))}, quem); }
      for (const v of vendas[d]) { relogio = v.t; const p = await vender(v.site, v.ext, v.qtd); if (d < 29) { relogio += 60_000; await passar(v.site, p, {despachado: true}); } }
      if (d === 28) { relogio = dia + 22.3 * HORA; await acoes.movimentar({tipo: "perda", motivo: "Tampa quebrada na embalagem", itens: [{produto_id: id["POTE-500"], qtd: 1}]}, quem); }
      if (d === 29) { relogio = dia + 22.4 * HORA; const volta = await vender("ml", "MLB4100000007", 1); relogio += 60_000; await passar("ml", volta, {despachado: true}); relogio += 60_000; await passar("ml", volta, {cancelado: true});
        relogio = dia + 22.6 * HORA; await acoes.movimentar({tipo: "saida", motivo: "Venda fora dos sites", itens: [{produto_id: id["ORG-GAV"], qtd: 2}]}, quem); }
    }
    relogio = null; for (const c of Object.values(conta)) await sincronia.rodar(c);
  }

  /** A mesma porta que o servidor oferece. */
  async function pedir(acao, dados = {}) {
    if (!Object.hasOwn(acoes, acao)) throw Object.assign(new Error("Isso só funciona no sistema de verdade, não no teste."), {publico: true});
    const r = await acoes[acao](dados, quem);
    if (acao !== "tudo") gravar();
    return JSON.parse(JSON.stringify(r ?? null));
  }
  const siteDe = async contaId => (await banco.transacao(t => t.acha("contas", {id: contaId}))).canal;
  return {
    teste: true, pedir,
    async vender(anuncio, qtd, aoVender) { const site = await siteDe(anuncio.conta_id), p = lojas[site].vender([{ext_id: anuncio.ext_id, var_id: anuncio.var_id, qtd}]); aoVender?.(); await espera(); await sincronia.aviso(site, {loja: site + "-1", pedido: p.ext_id}); gravar(); return {site, pedido: p.ext_id}; },
    async cancelar({site, pedido}, despachado) { if (despachado) { lojas[site].mudarPedido(pedido, {despachado: true}); await sincronia.aviso(site, {loja: site + "-1", pedido}); } lojas[site].mudarPedido(pedido, {cancelado: true}); await sincronia.aviso(site, {loja: site + "-1", pedido}); gravar(); },
    qtdNoSite(site, ext, v = "") { return lojas[site].estado.anuncios.find(a => a.ext_id === ext && (a.var_id || "") === v)?.qtd; },
    recomecar() { try { localStorage.removeItem(GAVETA); } catch { /* nada guardado */ } },
  };
}
