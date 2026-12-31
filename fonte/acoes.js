// Tudo o que a tela pode pedir. O mesmo conjunto atende o servidor e o modo de teste.
import {Erro, TIPOS, inteiro, normSku, dinheiro} from "./motor.js";

const DIA = 86_400_000;
const FUSO = "America/Sao_Paulo";
const diaDe = ms => new Intl.DateTimeFormat("en-CA", {timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit"}).format(new Date(ms));
const semSegredo = c => ({id: c.id, canal: c.canal, apelido: c.apelido, app_id: c.app_id, loja_id: c.loja_id, nome_loja: c.nome_loja, modo: c.modo, ligada: !!c.refresh_token, erro: c.erro, erro_tipo: c.erro_tipo, erro_em: c.erro_em,
  desde: c.desde, lido_ate: c.lido_ate, anuncios_em: c.anuncios_em, freio: c.freio, vence: c.vence, chave_em: c.chave_em, pode_escrever: c.pode_escrever, pkce: !!c.pkce, criado: c.criado});

/**
 * depois(fn): roda algo que não precisa segurar a resposta (enviar para os sites). O servidor usa o segundo plano; o teste espera.
 * enderecos: {retornoML, avisoML, retornoShopee, avisoShopee} para mostrar no passo a passo de ligar conta.
 */
export function criarAcoes({banco, motor, sincronia, canais, enderecos = {}, agora = () => Date.now(), depois = fn => fn()}) {
  const iso = (ms = agora()) => new Date(ms).toISOString();
  const tx = fn => banco.transacao(fn);
  const levar = produtos => { const l = [...new Set(produtos)]; if (l.length) return depois(() => sincronia.enviarTodas(l)); };

  // ---------------- retrato completo para a tela
  async function tudo({versao} = {}, quem = {}) {
    return tx(async t => {
      const aj = await t.acha("ajustes", {id: 1});
      if (versao && Number(versao) === aj.versao) return {igual: true, versao: aj.versao, agora: iso()};
      const inicio = iso(agora() - 30 * DIA);
      const [produtos, kitItens, contas, anuncios, movimentos, registro, pedidos30, vivos] = [await t.lista("produtos", {}, {ordem: "nome"}), await t.lista("kit_itens", {}), await t.lista("contas", {}, {ordem: "criado"}),
        await t.lista("anuncios", {}), await t.lista("movimentos", {}, {ordem: "id", desc: true, limite: 80}), await t.lista("registro", {}, {ordem: "id", desc: true, limite: 80}), await t.lista("pedidos", {data: {desde: inicio}}), await t.lista("pedidos", {em_casa: true})];
      const semVinculo = await t.lista("pedidos", {sem_vinculo: true}), aConferir = await t.lista("pedidos", {devolucao: "conferir"});
      const fora = await t.lista("movimentos", {tipo: "saida", em: {desde: inicio}});
      const canalDe = new Map(contas.map(c => [c.id, c.canal]));
      const vendas = {}, dias = {}, hoje = agora();
      const soma = (id, q, quando, canal) => {
        const v = vendas[id] ||= {d7: 0, d30: 0, primeira: quando}; v.d30 += q; if (hoje - Date.parse(quando) <= 7 * DIA) v.d7 += q; if (quando < v.primeira) v.primeira = quando;
        const d = dias[diaDe(Date.parse(quando))] ||= {}; d[canal] = (d[canal] || 0) + q;
      };
      const kits = new Set(kitItens.map(k => k.kit_id));
      for (const p of pedidos30) if (!p.cancelado) for (const i of p.itens) {
        for (const [id, q] of Object.entries(i.consumo || {})) soma(id, q * i.qtd, p.data, canalDe.get(p.conta_id) || "fora");
        if (kits.has(i.produto_id)) { const v = vendas[i.produto_id] ||= {d7: 0, d30: 0, primeira: p.data, kit: true}; v.d30 += i.qtd; if (hoje - Date.parse(p.data) <= 7 * DIA) v.d7 += i.qtd; } // o kit conta as vendas dele, mas não entra no gráfico: lá já estão os componentes
      }
      const desfeitos = new Set((await t.lista("movimentos", {tipo: "estorno", em: {desde: inicio}})).map(m => m.estorno_de));
      for (const m of fora) if (!desfeitos.has(m.id) && /^venda/i.test(m.motivo || "")) soma(m.produto_id, -m.qtd, m.em, "fora");
      const separar = {};
      for (const p of vivos) for (const [id, q] of Object.entries(p.aplicado)) separar[id] = (separar[id] || 0) + q;
      const serie = []; for (let n = 29; n >= 0; n--) { const d = diaDe(hoje - n * DIA); serie.push({dia: d, ...(dias[d] || {})}); }
      const enxuto = p => ({id: p.id, conta_id: p.conta_id, ext_id: p.ext_id, data: p.data, cancelado: p.cancelado, itens: p.itens.map(i => ({ext_id: i.ext_id, var_id: i.var_id, titulo: i.titulo, qtd: i.qtd, produto_id: i.produto_id, ligado: !!i.consumo})), aplicado: p.aplicado});
      return {versao: aj.versao, agora: iso(), eu: {nome: quem.nome || null}, ajustes: {reserva_padrao: aj.reserva_padrao, dias_compra: aj.dias_compra}, produtos, kit_itens: kitItens, contas: contas.map(semSegredo), anuncios, movimentos, registro,
        sem_vinculo: semVinculo.map(enxuto), a_conferir: aConferir.map(enxuto), a_enviar: vivos.length, separar, vendas, serie, enderecos};
    });
  }

  const acoes = {
    tudo,

    async produto_salvar(d, q) {
      const r = await tx(async t => { const p = await motor.salvarProduto(t, d, q.nome); const n = await motor.ligarPorSku(t); return {p, n}; });
      await levar([r.p.id]);
      return {produto: r.p, ligados: r.n};
    },
    async produto_arquivar({id, ativo}) { return tx(t => motor.arquivarProduto(t, id, !!ativo)); },

    /** Linhas copiadas de uma planilha, já separadas pela tela. Código igual atualiza; código novo cadastra. */
    async produtos_colar({linhas, saldo = "contagem"}, q) {
      if (!Array.isArray(linhas) || !linhas.length) throw new Erro("Não achei nenhuma linha para importar.");
      if (linhas.length > 2000) throw new Erro("São muitas linhas. Cole até 2.000 por vez.");
      const r = {novos: 0, atualizados: 0, saldos: 0, erros: []}, mexeu = [];
      for (const [n, l] of linhas.entries()) {
        try {
          await tx(async t => {
            const sku = normSku(l.sku), antes = sku ? await t.acha("produtos", {sku}) : null, q2 = l.saldo === "" || l.saldo === undefined || l.saldo === null ? null : inteiro(l.saldo);
            if (q2 !== null && !(q2 >= 0)) throw new Erro("o saldo precisa ser um número inteiro");
            const campos = {sku, nome: l.nome || antes?.nome}; for (const k of ["ean", "custo", "minimo", "local", "fornecedor"]) if (l[k] !== undefined && l[k] !== "") campos[k] = l[k];
            const p = await motor.salvarProduto(t, antes ? {...campos, id: antes.id} : {...campos, saldo_inicial: q2 ?? 0}, q.nome);
            if (antes && q2 !== null && saldo === "contagem" && p.tipo === "simples") { const c = await motor.contar(t, {produto_id: p.id, contado: q2, descontar: true}, q.nome); if (!c.igual) r.saldos++; }
            antes ? r.atualizados++ : r.novos++; mexeu.push(p.id);
          });
        } catch (e) { if (!e.publico) throw e; if (r.erros.length < 50) r.erros.push({linha: n + 1, nome: l.nome || l.sku || "", motivo: e.message}); }
      }
      await tx(t => motor.ligarPorSku(t));
      await levar(mexeu);
      return r;
    },

    async movimentar(d, q) { const f = await tx(t => motor.movimentar(t, d, q.nome)); await levar(f.map(m => m.produto_id)); return {feitos: f}; },
    async contar(d, q) { const r = await tx(t => motor.contar(t, d, q.nome)); if (!r.igual) await levar([d.produto_id]); return r; },
    async estornar({movimento_id}, q) { const m = await tx(t => motor.estornar(t, movimento_id, q.nome)); await levar([m.produto_id]); return m; },
    async historico({produto_id, antes}) {
      return tx(async t => {
        const componentes = (await t.lista("kit_itens", {kit_id: produto_id})).map(k => k.componente_id);
        return {movimentos: await t.lista("movimentos", {produto_id: componentes.length ? componentes : produto_id, ...(antes ? {id: {menor: Number(antes)}} : {})}, {ordem: "id", desc: true, limite: 40})};
      });
    },

    // ---------------- anúncios
    async anuncio_ligar(d) {
      const r = await tx(async t => { const a = await motor.ligarAnuncio(t, d); return {a, mexeu: await motor.reaplicarPendentes(t)}; });
      await levar([r.a.produto_id, ...r.mexeu]);
      return {anuncio: r.a, vendas_baixadas: r.mexeu.length};
    },
    async anuncio_soltar({id}) { return tx(async t => { if (!(await t.acha("anuncios", {id}))) throw new Erro("Anúncio não encontrado."); return t.altera("anuncios", id, {produto_id: null, fator: 1, erro: null, falhas: 0, qtd_alvo: null, tentar_em: null}); }); },
    async anuncio_ignorar({id, ignorar}) { return tx(async t => { const a = await t.altera("anuncios", id, {ignorar: !!ignorar, ...(ignorar ? {produto_id: null} : {})}); await motor.reaplicarPendentes(t); return a; }); },
    async anuncio_virar_produto(d, q) {
      const r = await tx(async t => { const c = await motor.anuncioViraProduto(t, d, q.nome); return {c, mexeu: await motor.reaplicarPendentes(t)}; });
      await levar([...r.c.map(p => p.id), ...r.mexeu]);
      return {criados: r.c.length};
    },
    async anuncio_tentar({id}) { const a = await tx(t => t.altera("anuncios", id, {tentar_em: null, falhas: 0})); if (a) await sincronia.enviar(a.conta_id, {produtos: [a.produto_id]}); return {ok: true}; },

    // ---------------- contas dos sites
    async conta_salvar({id, canal, apelido, app_id, app_secret, pkce}) {
      const nome = String(apelido || "").trim().slice(0, 40), app = String(app_id || "").trim(), chave = String(app_secret || "").trim();
      return tx(async t => {
        const antes = id ? await t.acha("contas", {id}) : null;
        if (id && !antes) throw new Erro("Conta não encontrada.");
        if (!antes && !canais[canal]) throw new Erro("Escolha o site.");
        if (!nome) throw new Erro("Dê um nome para esta conta.", {campo: "apelido"});
        if (!/^\d{4,25}$/.test(app)) throw new Erro("O ID do aplicativo tem só números.", {campo: "app_id"});
        if (!chave && !antes) throw new Erro("Cole a chave secreta do aplicativo.", {campo: "app_secret"});
        if (chave && (chave.length < 8 || chave.length > 300 || /\s/.test(chave))) throw new Erro("A chave secreta parece incompleta. Copie de novo.", {campo: "app_secret"});
        const linha = {apelido: nome, app_id: app, pkce: !!pkce, ...(chave ? {app_secret: chave, chave_em: iso(), ...(antes?.erro_tipo === "chave" ? {erro: null, erro_tipo: null, erro_em: null} : {})} : {})};
        return semSegredo(antes ? await t.altera("contas", id, linha) : await t.cria("contas", {...linha, canal, modo: "observar", criado: iso()}));
      });
    },
    async conta_autorizar({id}) {
      const c = await tx(t => t.acha("contas", {id}));
      if (!c) throw new Erro("Conta não encontrada.");
      const estado = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
      const {url, verificador = null} = await canais[c.canal].linkAutorizacao(c, {retorno: c.canal === "ml" ? enderecos.retornoML : enderecos.retornoShopee, estado});
      await tx(t => t.altera("contas", id, {estado, estado_ate: iso(agora() + 20 * 60_000), verificador}));
      return {url};
    },
    async conta_ler({id}) { return sincronia.rodar(id, {anuncios: true}); },
    async conta_previa({id}) { return tx(async t => ({plano: (await motor.planejar(t, id)).map(x => ({anuncio_id: x.anuncio.id, titulo: x.anuncio.titulo, variacao: x.anuncio.variacao, nome: x.nome, de: x.de, para: x.para}))})); },
    async conta_modo({id, modo}) {
      const c = await tx(async t => {
        const c = await t.acha("contas", {id});
        if (!c) throw new Erro("Conta não encontrada.");
        if (modo === "ativo" && !c.refresh_token) throw new Erro("Autorize a conta antes de ligar o envio.");
        if (modo === "ativo" && c.pode_escrever === false) throw new Erro("O aplicativo só tem permissão de leitura. Marque a permissão de escrita no site e autorize de novo.");
        return t.altera("contas", id, {modo: modo === "ativo" ? "ativo" : "observar", freio: null});
      });
      return c.modo === "ativo" ? sincronia.enviar(id, {liberar: true}) : {ok: true}; // quem ligou acabou de ver a prévia
    },
    async conta_liberar({id}) { return sincronia.enviar(id, {liberar: true}); },
    async conta_desligar({id}) { return tx(async t => semSegredo(await t.altera("contas", id, {access_token: null, refresh_token: null, expira: null, modo: "observar", freio: null, erro: null, erro_tipo: null, erro_em: null}))); },
    async conta_apagar({id}) {
      return tx(async t => {
        if ((await t.lista("pedidos", {conta_id: id}, {limite: 1})).length) throw new Erro("Esta conta já tem vendas registradas. Desligue em vez de apagar, para não perder o histórico.");
        await t.apaga("registro", {conta_id: id}); await t.apaga("anuncios", {conta_id: id}); await t.apaga("contas", {id}); return {ok: true};
      });
    },

    async devolucao_resolver(d, q) { const m = await tx(t => motor.resolverDevolucao(t, d, q.nome)); await levar(m); return {ok: true}; },

    async ajustes_salvar({reserva_padrao, dias_compra}) {
      const r = inteiro(reserva_padrao), d = inteiro(dias_compra);
      if (!(r >= 0) || r > 1000) throw new Erro("A reserva precisa ser um número inteiro.", {campo: "reserva_padrao"});
      if (!(d >= 1) || d > 365) throw new Erro("Escolha de 1 a 365 dias.", {campo: "dias_compra"});
      await tx(t => t.altera("ajustes", 1, {reserva_padrao: r, dias_compra: d}));
      await depois(() => sincronia.enviarTodas());
      return {ok: true};
    },

    /** Cópia de segurança: tudo, menos as chaves e os acessos. */
    async copia() {
      return tx(async t => {
        const s = {feito: iso(), versao: 1};
        for (const n of ["produtos", "kit_itens", "movimentos", "anuncios", "pedidos"]) s[n] = await t.lista(n, {});
        s.contas = (await t.lista("contas", {})).map(semSegredo);
        return s;
      });
    },
  };
  return acoes;
}
export {TIPOS, dinheiro};
