// Porta de entrada do servidor: quem pode entrar, retorno das autorizações, avisos dos sites e a conferência periódica.
import {Erro, criarMotor} from "./motor.js";
import {criarSincronia} from "./sincronia.js";
import {criarAcoes} from "./acoes.js";
import {criarML} from "./canal_ml.js";
import {criarShopee} from "./canal_shopee.js";

const CORS = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, GET, OPTIONS", "Access-Control-Allow-Headers": "content-type, x-aparelho, authorization, apikey", "Access-Control-Max-Age": "86400"};
const MIN = 60_000;
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const deHex = s => new Uint8Array(s.match(/../g).map(x => parseInt(x, 16)));
const sorteio = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const resumo = async s => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function embaralhar(codigo, sal, voltas = 120_000) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(codigo), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({name: "PBKDF2", hash: "SHA-256", salt: deHex(sal), iterations: voltas}, k, 256));
}
const guardarCodigo = async c => { const sal = sorteio(16); return `v1$${sal}$${await embaralhar(c, sal)}`; };
const iguais = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
async function codigoConfere(c, guardado) { const [, sal, h] = String(guardado).split("$"); return iguais(await embaralhar(c, sal), h); }
const limparCodigo = c => String(c ?? "").normalize("NFC").trim();

export function criarServidor({banco, base, env = {}, depois = p => p, agora = () => Date.now(), buscar = fetch}) {
  const iso = (ms = agora()) => new Date(ms).toISOString();
  const canais = {ml: criarML({buscar, agora, ...(env.ML_API ? {api: env.ML_API} : {}), ...(env.ML_LOGIN ? {login: env.ML_LOGIN} : {})}),
    shopee: criarShopee({buscar, agora, ...(env.SHOPEE_API ? {api: env.SHOPEE_API} : {}), ...(env.SHOPEE_LOGIN ? {login: env.SHOPEE_LOGIN} : {})})};
  const enderecos = {retornoML: `${base}/ml/retorno`, avisoML: `${base}/ml/aviso`, retornoShopee: `${base}/shopee/retorno`, avisoShopee: `${base}/shopee/aviso`, dominio: new URL(base).host};
  const motor = criarMotor({agora}), sincronia = criarSincronia({banco, motor, canais, agora});
  const solto = fn => { depois(Promise.resolve().then(fn).catch(e => console.error("estoque, em segundo plano:", e?.stack || e))); };
  const acoes = criarAcoes({banco, motor, sincronia, canais, enderecos, agora, depois: fn => { solto(fn); }});

  const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), {status, headers: {...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"}});

  // ---------------- quem pode entrar
  async function freioDeTentativas(origem) {
    const desde = iso(agora() - 15 * MIN), todas = await banco.transacao(t => t.lista("tentativas", {em: {desde}}));
    if (todas.filter(x => x.origem === origem).length >= 8 || todas.length >= 80) throw new Erro("Muitas tentativas com código errado. Espere 15 minutos.", {status: 429});
  }
  async function novoAparelho(t, nome) { const chave = sorteio(32); await t.cria("aparelhos", {nome, chave_hash: await resumo(chave)}); return chave; }
  const nomeValido = n => { const x = String(n ?? "").trim().slice(0, 40); if (x.length < 2) throw new Erro("Escreva seu nome, para saber quem fez cada movimento.", {campo: "nome"}); return x; };
  const codigoValido = c => { const x = limparCodigo(c); if (x.length < 8) throw new Erro("O código precisa ter pelo menos 8 caracteres.", {campo: "codigo"}); if (x.length > 100) throw new Erro("Código muito longo.", {campo: "codigo"}); return x; };

  const portaria = {
    async situacao() { const a = await banco.transacao(t => t.acha("ajustes", {id: 1})); return {tem_codigo: !!a.codigo_hash, pode_criar: !a.codigo_hash && !!a.abrir_ate && Date.parse(a.abrir_ate) > agora()}; },
    async primeiro_acesso(d) {
      const nome = nomeValido(d.nome), hash = await guardarCodigo(codigoValido(d.codigo));
      return banco.transacao(async t => {
        const a = await t.acha("ajustes", {id: 1});
        if (a.codigo_hash) throw new Erro("O código da equipe já foi criado. Entre com ele.");
        if (!a.abrir_ate || Date.parse(a.abrir_ate) < agora()) throw new Erro("O primeiro acesso está fechado.");
        await t.altera("ajustes", 1, {codigo_hash: hash, abrir_ate: null});
        return {chave: await novoAparelho(t, nome), nome};
      });
    },
    async entrar(d, _q, origem) {
      await freioDeTentativas(origem);
      const nome = nomeValido(d.nome), a = await banco.transacao(t => t.acha("ajustes", {id: 1}));
      if (!a.codigo_hash) throw new Erro("O código da equipe ainda não foi criado.");
      if (!(await codigoConfere(limparCodigo(d.codigo), a.codigo_hash))) { await banco.transacao(t => t.cria("tentativas", {origem, em: iso()})); throw new Erro("Código errado.", {campo: "codigo"}); }
      return {chave: await banco.transacao(t => novoAparelho(t, nome)), nome};
    },
  };
  const daEquipe = {
    async sair(_d, q) { await banco.transacao(t => t.apaga("aparelhos", {id: q.id})); return {ok: true}; },
    async aparelhos(_d, q) { return {eu: q.id, lista: (await banco.transacao(t => t.lista("aparelhos", {}, {ordem: "criado"}))).map(a => ({id: a.id, nome: a.nome, criado: a.criado, visto: a.visto}))}; },
    async aparelho_tirar({id}) { await banco.transacao(t => t.apaga("aparelhos", {id})); return {ok: true}; },
    async codigo_trocar({atual, novo}, q, origem) {
      await freioDeTentativas(origem);
      const a = await banco.transacao(t => t.acha("ajustes", {id: 1}));
      if (!(await codigoConfere(limparCodigo(atual), a.codigo_hash))) { await banco.transacao(t => t.cria("tentativas", {origem, em: iso()})); throw new Erro("O código atual está errado.", {campo: "atual"}); }
      const hash = await guardarCodigo(codigoValido(novo));
      await banco.transacao(async t => { await t.altera("ajustes", 1, {codigo_hash: hash}); for (const x of await t.lista("aparelhos", {})) if (x.id !== q.id) await t.apaga("aparelhos", {id: x.id}); });
      return {ok: true};
    },
  };
  async function reconhecer(chave) {
    if (!/^[0-9a-f]{64}$/.test(chave || "")) return null;
    const h = await resumo(chave);
    return banco.transacao(async t => {
      const a = await t.acha("aparelhos", {chave_hash: h});
      if (a && agora() - Date.parse(a.visto) > 10 * MIN) await t.altera("aparelhos", a.id, {visto: iso()});
      return a;
    });
  }

  async function pedidoDaTela(req, origem) {
    const texto = await req.text();
    if (texto.length > 2_000_000) return json({erro: "Isso é grande demais para enviar de uma vez."}, 413);
    let b; try { b = JSON.parse(texto); } catch { return json({erro: "Pedido inválido."}, 400); }
    const nome = String(b?.acao || ""), dados = b?.dados && typeof b.dados === "object" ? b.dados : {};
    try {
      if (Object.hasOwn(portaria, nome)) return json({ok: true, dados: await portaria[nome](dados, null, origem)});
      const quem = await reconhecer(req.headers.get("x-aparelho"));
      if (!quem) return json({erro: "Este aparelho precisa entrar de novo.", entrar: true}, 401);
      if (nome === "conta_autorizar" && /^https:\/\/[^\s]{4,200}$/.test(dados.tela || "")) await banco.transacao(t => t.altera("ajustes", 1, {endereco_tela: dados.tela.split("#")[0]}));
      const fn = Object.hasOwn(daEquipe, nome) ? daEquipe[nome] : Object.hasOwn(acoes, nome) ? acoes[nome] : null;
      if (!fn) return json({erro: "Ação desconhecida."}, 404);
      return json({ok: true, dados: (await fn(dados, quem, origem)) ?? null});
    } catch (e) {
      if (e?.publico) return json({erro: e.message, campo: e.campo, tipo: e.tipo}, e.status || 400);
      console.error("estoque:", nome, e?.stack || e);
      return json({erro: "Algo deu errado do nosso lado. Tente de novo."}, 500);
    }
  }

  // ---------------- volta da autorização do ML e da Shopee
  async function retorno(canal, url) {
    const a = await banco.transacao(t => t.acha("ajustes", {id: 1}));
    const voltar = (chave, texto) => a.endereco_tela ? new Response(null, {status: 302, headers: {Location: `${a.endereco_tela}#${chave}=${encodeURIComponent(texto)}`, "Cache-Control": "no-store"}})
      : new Response(texto, {status: chave === "erro" ? 400 : 200, headers: {"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store"}});
    const p = url.searchParams, code = p.get("code"), estado = p.get("state");
    if (!code) return voltar("erro", p.get("error") === "access_denied" ? "Você não autorizou o aplicativo." : "O site não mandou a autorização. Tente de novo.");
    try {
      const r = await sincronia.concluirAutorizacao(canal, estado, {code, shop_id: p.get("shop_id")}, canal === "ml" ? enderecos.retornoML : enderecos.retornoShopee, canal === "shopee" ? enderecos.avisoShopee : null);
      solto(() => sincronia.rodar(r.conta_id, {anuncios: true}));
      return voltar("autorizada", `${r.nome_loja || r.apelido} está ligada. Os anúncios estão sendo lidos.`);
    } catch (e) {
      if (!e?.publico) console.error("estoque, retorno:", e?.stack || e);
      return voltar("erro", e?.publico ? e.message : "Algo deu errado do nosso lado. Tente autorizar de novo.");
    }
  }

  // ---------------- avisos: responde na hora e trata depois
  let janela = 0, quantos = 0;
  async function aviso(canal, req) {
    let corpo = null; try { const t = await req.text(); if (t.length < 20_000) corpo = JSON.parse(t); } catch { /* aviso sem corpo útil: a conferência periódica cobre */ }
    if (agora() - janela > MIN) { janela = agora(); quantos = 0; }
    if (corpo && ++quantos <= 240) solto(() => sincronia.aviso(canal, corpo));
    return new Response(null, {status: canal === "ml" ? 200 : 204}); // a Shopee só aceita resposta sem corpo
  }

  return async function tratar(req) {
    const url = new URL(req.url), caminho = url.pathname.replace(/^.*?\/estoque(?=\/|$)/, "").replace(/\/+$/, "") || "/";
    if (req.method === "OPTIONS") return new Response(null, {status: 204, headers: CORS});
    const origem = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "desconhecida";
    if (req.method === "POST" && caminho === "/") return pedidoDaTela(req, origem);
    if (caminho === "/ml/retorno" && req.method === "GET") return retorno("ml", url);
    if (caminho === "/shopee/retorno" && req.method === "GET") return retorno("shopee", url);
    if (caminho === "/ml/aviso" || caminho === "/shopee/aviso") return req.method === "POST" ? aviso(caminho.split("/")[1], req) : new Response(null, {status: 200});
    if (caminho === "/rotina" && req.method === "POST") {
      const a = await banco.transacao(t => t.acha("ajustes", {id: 1}));
      if (!iguais(req.headers.get("x-segredo") || "", a.segredo_rotina)) return json({erro: "não"}, 403);
      solto(() => sincronia.rotina());
      return json({ok: true});
    }
    return json({erro: "Endereço desconhecido."}, 404);
  };
}
