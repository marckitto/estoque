// Conversa entre o estoque e os sites: lê pedidos, dá baixa e leva a quantidade certa para cada anúncio.
//
// Três regras que seguram tudo:
// 1. aviso do site é só um cutucão. O dado que vale é sempre lido de novo na API;
// 2. antes de enviar quantidade, os pedidos são lidos. Assim o sistema não "devolve" ao site uma unidade recém-vendida;
// 3. depois de enviar, confere se o saldo mudou no meio do caminho. Se mudou, envia de novo.
import {Erro, disponivel, qtdDoAnuncio, recebeEnvio, incerto} from "./motor.js";
import {ErroCanal, emParalelo} from "./canal_comum.js";

const MIN = 60_000, HORA = 60 * MIN;
const DA_CONTA = new Set(["reconectar", "chave", "ip"]);      // só a pessoa resolve: para a conta inteira
const SO_GENTE = new Set(["reconectar", "chave"]);                  // só a pessoa resolve: até lá, ninguém insiste com o site
const PASSA = new Set(["limite", "temporario"]);              // passa sozinho: a rotina tenta de novo

export function criarSincronia({banco, motor, canais, agora = () => Date.now()}) {
  const iso = (ms = agora()) => new Date(ms).toISOString();
  const lerConta = id => banco.transacao(t => t.acha("contas", {id}));
  const mudarConta = (id, campos) => banco.transacao(t => t.altera("contas", id, campos));
  const anotar = (t, linha) => t.cria("registro", {conta_id: null, anuncio_id: null, produto_id: null, de: null, para: null, texto: null, ...linha, em: iso()});

  // ---------------- acesso à conta
  const renovando = new Map();
  async function garantirAcesso(id, recusado = null) {
    const vale = c => c.access_token && c.access_token !== recusado && Date.parse(c.expira) - agora() > 10 * MIN;
    const c = await lerConta(id);
    if (!c) throw new Erro("Conta não encontrada.");
    if (!c.refresh_token) throw new ErroCanal("reconectar", "Esta conta ainda não foi autorizada.");
    if (vale(c)) return c;
    // A renovação só pode ser usada uma vez. Dois processos renovando juntos derrubariam a conta: por isso a trava no banco.
    // Dentro do mesmo processo, todo mundo espera a mesma renovação: se cada um segurasse uma conexão, faltaria conexão para renovar.
    if (!renovando.has(id)) renovando.set(id, banco.trava("acesso:" + id, async () => {
      const d = await lerConta(id);
      if (vale(d)) return d;
      const novo = await canais[d.canal].renovar(d);
      return mudarConta(id, {access_token: novo.access_token, refresh_token: novo.refresh_token || d.refresh_token, expira: novo.expira});
    }).finally(() => renovando.delete(id)));
    const n = await renovando.get(id);
    return vale(n) ? n : garantirAcesso(id, recusado);
  }
  async function comAcesso(id, fn) {
    const c = await garantirAcesso(id);
    try { return await fn(c, canais[c.canal]); }
    catch (e) { if (!(e instanceof ErroCanal && e.token)) throw e; const n = await garantirAcesso(id, c.access_token); return fn(n, canais[n.canal]); }
  }
  /** Guarda o problema na conta, para a tela mostrar, e diz se dá para continuar. */
  async function anotarErro(id, e) {
    if (!(e instanceof ErroCanal) && !e.publico) console.error("estoque:", e);
    await banco.transacao(async t => {
      const c = await t.acha("contas", {id});
      if (!c) return;
      const texto = e.publico ? e.message : "Algo deu errado do nosso lado. O sistema tenta de novo sozinho.";
      if (c.erro !== texto) await anotar(t, {tipo: "erro", conta_id: id, texto});
      await t.altera("contas", id, {erro: texto, erro_tipo: e.tipo || "interno", erro_em: iso()});
    });
  }

  // ---------------- anúncios
  async function lerAnuncios(id) {
    const lista = await comAcesso(id, (c, canal) => canal.anuncios(c));
    return banco.transacao(async t => {
      const conta = await t.acha("contas", {id}), vistos = new Set();
      for (const a of lista) vistos.add((await motor.gravarAnuncio(t, conta, a)).id);
      for (const a of await t.lista("anuncios", {conta_id: id})) if (!vistos.has(a.id) && a.status !== "fechado") await t.altera("anuncios", a.id, {status: "fechado", visto: iso()});
      const ligados = await motor.ligarPorSku(t, id);
      await t.altera("contas", id, {anuncios_em: iso()});
      return {lidos: lista.length, ligados, mexeu: await motor.reaplicarPendentes(t)};
    });
  }
  /** Venda de um anúncio que ainda não está na lista (criado há pouco): busca antes de dar baixa. */
  async function conhecer(conta, ped, jaTentou) {
    for (const extId of new Set(ped.itens.map(i => i.ext_id))) {
      if (jaTentou.has(extId)) continue;
      jaTentou.add(extId);
      if (await banco.transacao(t => t.acha("anuncios", {conta_id: conta.id, ext_id: extId}))) continue;
      try {
        const lista = await comAcesso(conta.id, (c, canal) => canal.anuncio(c, extId));
        await banco.transacao(async t => { for (const a of lista) await motor.gravarAnuncio(t, conta, a); });
      } catch (e) { if (DA_CONTA.has(e.tipo) || PASSA.has(e.tipo)) throw e; /* anúncio apagado: o pedido fica esperando ligação */ }
    }
  }

  /** Relê, alguns minutos depois, os anúncios que venderam ou tiveram cancelamento: o site pode ter mexido na quantidade com atraso. */
  async function conferir(id) {
    const vencidos = await banco.transacao(t => t.lista("anuncios", {conta_id: id, conferir_em: {ate: iso()}}));
    if (!vencidos.length) return [];
    const lista = await comAcesso(id, (c, canal) => canal.varios(c, [...new Set(vencidos.map(a => a.ext_id))]));
    await banco.transacao(async t => {
      const conta = await t.acha("contas", {id});
      for (const a of lista) await motor.gravarAnuncio(t, conta, a);
      for (const v of vencidos) if (!lista.some(a => a.ext_id === v.ext_id)) await t.altera("anuncios", v.id, {conferir_em: null});
    });
    return vencidos;
  }

  // ---------------- pedidos
  async function receber(conta, pedidos) {
    const mexeu = new Set(), jaTentou = new Set();
    for (const ped of [...pedidos].sort((a, b) => (a.versao || 0) - (b.versao || 0))) {
      if (conta.desde && Date.parse(ped.data) < Date.parse(conta.desde) && !(await banco.transacao(t => t.acha("pedidos", {conta_id: conta.id, ext_id: ped.ext_id})))) continue;
      await conhecer(conta, ped, jaTentou);
      const r = await banco.transacao(t => motor.aplicarPedido(t, conta, ped));
      r.produtos.forEach(p => mexeu.add(p));
    }
    return mexeu;
  }
  async function lerPedidos(id) {
    const inicio = agora(), conta = await lerConta(id);
    const desde = Math.max(Date.parse(conta.lido_ate || conta.desde) - 20 * MIN, Date.parse(conta.desde) - 20 * MIN);
    const mexeu = await receber(conta, await comAcesso(id, (c, canal) => canal.pedidosDesde(c, desde)));
    await mudarConta(id, {lido_ate: iso(inicio), erro: null, erro_tipo: null, erro_em: null});
    return mexeu;
  }

  // ---------------- envio
  async function alvoDe(t, anuncioId) {
    const a = await t.acha("anuncios", {id: anuncioId});
    if (!a || !recebeEnvio(a)) return null;
    const kitItens = await t.lista("kit_itens", {}), aj = await t.acha("ajustes", {id: 1}), p = await t.acha("produtos", {id: a.produto_id});
    const porId = new Map([[p.id, p]]);
    for (const k of kitItens) if (k.kit_id === p.id) porId.set(k.componente_id, await t.acha("produtos", {id: k.componente_id}));
    return {a, p, para: qtdDoAnuncio(a, disponivel(p, porId, kitItens, aj))};
  }

  async function enviarUm(contaId, anuncioId) {
    for (let volta = 0; volta < 4; volta++) {
      const x = await banco.transacao(t => alvoDe(t, anuncioId));
      if (!x || (x.para === x.a.qtd_site && !incerto(x.a))) return volta > 0;
      try {
        await comAcesso(contaId, (c, canal) => canal.mudarQtd(c, x.a, x.para));
      } catch (e) {
        if (!(e instanceof ErroCanal) || DA_CONTA.has(e.tipo) || PASSA.has(e.tipo)) throw e;
        await banco.transacao(async t => {
          const n = (x.a.falhas || 0) + 1;
          await t.altera("anuncios", anuncioId, {erro: e.message, falhas: n, qtd_alvo: x.para, tentar_em: iso(agora() + Math.min(24, 2 ** (n - 1)) * HORA)});
          if (x.a.erro !== e.message) await anotar(t, {tipo: "erro", conta_id: contaId, anuncio_id: anuncioId, produto_id: x.p.id, de: x.a.qtd_site, para: x.para, texto: e.message});
        });
        return false;
      }
      await banco.transacao(async t => {
        // `acertada` guarda até onde este envio valeu. Se outra venda passou enquanto ele ia, o contador já andou e a volta seguinte envia de novo.
        const mesma = {qtd_site: x.para, acertada: x.a.mexidas || 0, enviado_em: iso(), erro: null, falhas: 0, qtd_alvo: null, tentar_em: null};
        // No ML, anúncios do mesmo produto dividem o estoque: mudou um, o site muda os outros.
        const irmaos = x.a.grupo ? await t.lista("anuncios", {conta_id: contaId, grupo: x.a.grupo}) : [];
        await t.altera("anuncios", anuncioId, mesma);
        for (const i of irmaos) if (i.id !== anuncioId && i.logistica !== "full") await t.altera("anuncios", i.id, {qtd_site: x.para});
        if (x.a.qtd_site !== x.para) await anotar(t, {tipo: "envio", conta_id: contaId, anuncio_id: anuncioId, produto_id: x.p.id, de: x.a.qtd_site, para: x.para});
      });
    }
    return true;
  }

  /** Leva as quantidades para uma conta. Em modo "observar" só calcula. */
  async function enviar(contaId, {produtos = null, liberar = false} = {}) {
    const conta = await lerConta(contaId);
    if (!conta?.refresh_token) return {parada: "desligada"};
    if (DA_CONTA.has(conta.erro_tipo)) return {parada: "erro"};
    const {plano, comEstoque} = await banco.transacao(async t => ({
      plano: (await motor.planejar(t, contaId, produtos)).filter(x => liberar || !x.anuncio.tentar_em || x.anuncio.qtd_alvo !== x.para || Date.parse(x.anuncio.tentar_em) <= agora()),
      comEstoque: (await t.lista("anuncios", {conta_id: contaId})).filter(a => recebeEnvio(a) && a.qtd_site > 0).length}));
    if (conta.modo !== "ativo") return {observando: true, plano};
    // Freio: muitos anúncios indo a zero de uma vez costuma ser engano (planilha errada, contagem errada), e zerar pausa o anúncio.
    const zerando = plano.filter(x => x.de > 0 && x.para === 0).length;
    if (!liberar && (conta.freio || (zerando >= 5 && zerando > comEstoque * 0.3))) {
      if (!conta.freio) await banco.transacao(async t => { await t.altera("contas", contaId, {freio: zerando}); await anotar(t, {tipo: "freio", conta_id: contaId, texto: `${zerando} anúncios iriam a zero de uma vez. O envio parou até você confirmar.`}); });
      return {parada: "freio", zerando};
    }
    if (conta.freio && liberar) await mudarConta(contaId, {freio: null});
    const vistos = new Set(), unicos = plano.filter(x => { const g = x.anuncio.grupo || x.anuncio.id; if (vistos.has(g)) return false; vistos.add(g); return true; });
    let enviados = 0;
    try { await emParalelo(unicos, 3, async x => { if (await enviarUm(contaId, x.anuncio.id)) enviados++; }); }
    catch (e) { await anotarErro(contaId, e); return {parada: "erro", enviados}; }
    return {enviados};
  }
  async function enviarTodas(produtos = null) {
    const contas = (await banco.transacao(t => t.lista("contas", {modo: "ativo"}))).filter(c => c.refresh_token);
    const lista = produtos ? [...produtos] : null;
    if (lista && !lista.length) return [];
    return Promise.all(contas.map(c => enviar(c.id, {produtos: lista})));
  }

  // ---------------- voltas completas
  async function rodar(id, {anuncios = false} = {}) {
    const minha = await banco.transacao(async t => {
      const c = await t.acha("contas", {id});
      if (!c?.refresh_token || (c.ocupada_ate && Date.parse(c.ocupada_ate) > agora())) return null;
      return t.altera("contas", id, {ocupada_ate: iso(agora() + 2 * MIN)});
    });
    if (!minha) return {ocupada: true};
    let resumo = {};
    const mexeu = new Set();
    try {
      if (anuncios || !minha.anuncios_em || agora() - Date.parse(minha.anuncios_em) > 6 * HORA) { resumo = await lerAnuncios(id); resumo.mexeu.forEach(p => mexeu.add(p)); }
      (await lerPedidos(id)).forEach(p => mexeu.add(p));
      await conferir(id);
    } catch (e) { await anotarErro(id, e); return {erro: e.publico ? e.message : "Algo deu errado do nosso lado."}; }
    finally { await mudarConta(id, {ocupada_ate: null}); }
    const outras = mexeu.size ? enviarTodas(mexeu) : null;
    const r = await enviar(id);
    await outras;
    return {...resumo, mexeu: mexeu.size, ...r};
  }

  async function aviso(nomeCanal, corpo) {
    const canal = canais[nomeCanal], a = canal?.lerAviso(corpo);
    if (!a) return {ignorado: true};
    for (const conta of (await banco.transacao(t => t.lista("contas", {canal: nomeCanal, loja_id: a.loja}))).filter(c => c.refresh_token && !SO_GENTE.has(c.erro_tipo))) {
      try {
        if (a.pedido) {
          const ped = await comAcesso(conta.id, (c, k) => k.pedido(c, a.pedido));
          if (ped) await enviarTodas(await receber(conta, [ped]));
        } else if (a.anuncio) {
          const lista = await comAcesso(conta.id, (c, k) => k.anuncio(c, a.anuncio));
          const produtos = await banco.transacao(async t => { const s = new Set(); for (const x of lista) { const g = await motor.gravarAnuncio(t, conta, x); if (g.produto_id) s.add(g.produto_id); } return s; });
          if (produtos.size) await enviar(conta.id, {produtos: [...produtos]});
        } else if (a.tudo && !(conta.lido_ate && agora() - Date.parse(conta.lido_ate) < 20_000)) await rodar(conta.id);
      } catch (e) { await anotarErro(conta.id, e); }
    }
    return {ok: true};
  }

  /** Conferência de tempos em tempos: pega o que algum aviso perdido deixou para trás. */
  async function rotina() {
    const contas = (await banco.transacao(t => t.lista("contas", {}))).filter(c => c.refresh_token && !SO_GENTE.has(c.erro_tipo));
    for (const c of contas) await rodar(c.id);
    await banco.transacao(async t => { await t.apaga("registro", {em: {antes: iso(agora() - 60 * 24 * HORA)}}); await t.apaga("tentativas", {em: {antes: iso(agora() - 24 * HORA)}}); });
    return {contas: contas.length};
  }

  // ---------------- ligar e desligar conta
  async function concluirAutorizacao(canalNome, estado, params, retorno, urlAvisos) {
    const conta = estado && estado.length > 20 ? await banco.transacao(t => t.acha("contas", {canal: canalNome, estado})) : null;
    if (!conta) throw new Erro("Este link de autorização já foi usado ou não é daqui. Volte à ferramenta e toque em autorizar de novo.");
    if (Date.parse(conta.estado_ate) < agora()) throw new Erro("O link de autorização passou do prazo. Volte à ferramenta e toque em autorizar de novo.");
    const canal = canais[canalNome], r = await canal.concluir(conta, {...params, retorno});
    const outra = (await banco.transacao(t => t.lista("contas", {canal: canalNome, loja_id: r.loja_id}))).find(c => c.id !== conta.id && c.refresh_token);
    if (outra) throw new Erro(`Essa loja já está ligada como "${outra.apelido}".`);
    if (conta.loja_id && conta.loja_id !== r.loja_id) throw new Erro("Você entrou com outra loja. Saia do site, entre com a loja certa e autorize de novo.");
    await mudarConta(conta.id, {access_token: r.access_token, refresh_token: r.refresh_token, expira: r.expira, loja_id: r.loja_id, nome_loja: r.nome_loja, multi_deposito: !!r.multi_deposito, pode_escrever: r.pode_escrever !== false,
      vence: r.vence || null, estado: null, estado_ate: null, verificador: null, desde: conta.desde || iso(Math.floor(agora() / 1000) * 1000), // a Shopee conta em segundos cheios
       erro: null, erro_tipo: null, erro_em: null});
    if (canal.ligarAvisos && urlAvisos) { try { await canal.ligarAvisos({...conta, ...r}, urlAvisos); } catch (e) { await banco.transacao(t => anotar(t, {tipo: "erro", conta_id: conta.id, texto: "Não consegui ligar os avisos automáticos da Shopee. A conferência de 5 em 5 minutos continua valendo."})); } }
    return {conta_id: conta.id, nome_loja: r.nome_loja, apelido: conta.apelido};
  }

  return {rodar, rotina, aviso, enviar, enviarTodas, lerAnuncios, lerPedidos, receber, garantirAcesso, concluirAutorizacao, anotarErro};
}
