// Loja de mentira: se comporta como o Mercado Livre ou a Shopee, só que dentro da página.
// Baixa o próprio anúncio quando vende, guarda pedidos, aceita cancelamento e recusa mexer no Full.
import {ErroCanal} from "./canal_comum.js";

export function criarLojaTeste({canal, nome, estado, agora = () => Date.now(), espera = async () => {}, devolverDepois = fn => fn()}) {
  const e = estado; e.anuncios ||= []; e.pedidos ||= []; e.seq ||= 1;
  const iso = () => new Date(agora()).toISOString();
  const achar = (ext, v = "") => e.anuncios.find(a => a.ext_id === ext && (a.var_id || "") === (v || ""));
  const copia = x => JSON.parse(JSON.stringify(x));
  const conferir = c => { if (e.fora_do_ar) throw new ErroCanal("temporario", `${nome} não respondeu. O sistema tenta de novo sozinho.`); if (!c.access_token) throw new ErroCanal("reconectar", "Autorize a conta de novo.", {token: true}); };

  return {
    canal, nome, estado: e,
    async linkAutorizacao() { return {url: "#teste"}; },
    async concluir() { return {access_token: "teste", refresh_token: "teste", expira: new Date(agora() + 9e9).toISOString(), loja_id: canal + "-1", nome_loja: nome, pode_escrever: true}; },
    async renovar() { return {access_token: "teste", refresh_token: "teste", expira: new Date(agora() + 9e9).toISOString()}; },
    async anuncios(c) { await espera(); conferir(c); return copia(e.anuncios); },
    async anuncio(c, ext) { await espera(); conferir(c); return copia(e.anuncios.filter(a => a.ext_id === ext)); },
    async varios(c, exts) { await espera(); conferir(c); return copia(e.anuncios.filter(a => exts.includes(a.ext_id))); },
    async mudarQtd(c, a, qtd) {
      await espera(); conferir(c);
      const x = achar(a.ext_id, a.var_id);
      if (!x) throw new ErroCanal("recusado", "Esse anúncio não existe mais.");
      if (x.logistica === "full") throw new ErroCanal("recusado", "Este anúncio está no Full.");
      x.qtd = qtd; if (x.status !== "revisao") x.status = qtd ? "ativo" : "pausado";
      return {qtd};
    },
    async pedidosDesde(c, ms) { await espera(); conferir(c); return copia(e.pedidos.filter(p => p.versao >= ms)); },
    async pedido(c, id) { await espera(); conferir(c); return copia(e.pedidos.find(p => p.ext_id === id) || null); },
    lerAviso(b) { return b?.loja ? {loja: b.loja, pedido: b.pedido || null, anuncio: b.anuncio || null, tudo: !b.pedido && !b.anuncio} : null; },

    // ---------------- o que o comprador faria
    vender(itens, {full = null} = {}) {
      const linhas = itens.map(i => ({a: achar(i.ext_id, i.var_id), qtd: i.qtd}));
      for (const l of linhas) if (!l.a || l.a.qtd < l.qtd) throw new ErroCanal("recusado", `O anúncio só mostra ${l.a?.qtd ?? 0}. O comprador não consegue levar mais que isso.`);
      for (const l of linhas) { l.a.qtd -= l.qtd; if (!l.a.qtd) l.a.status = "pausado"; }
      const p = {ext_id: `${canal === "ml" ? "20000" : "26"}${String(100000 + e.seq++)}`, data: iso(), versao: agora(), cancelado: false, despachado: false, devolvido: false, full: full ?? linhas.every(l => l.a.logistica === "full"),
        itens: linhas.map(l => ({ext_id: l.a.ext_id, var_id: l.a.var_id || "", sku: l.a.sku || null, titulo: l.a.titulo, qtd: l.qtd}))};
      e.pedidos.push(p);
      return copia(p);
    },
    mudarPedido(id, campos) {
      const p = e.pedidos.find(x => x.ext_id === id);
      if (!p) throw new ErroCanal("recusado", "Pedido não encontrado.");
      const cancelando = campos.cancelado && !p.cancelado;
      Object.assign(p, campos, {versao: Math.max(agora(), p.versao + 1)});
      if (cancelando && !p.despachado) devolverDepois(() => { for (const i of p.itens) { const a = achar(i.ext_id, i.var_id); if (a) { a.qtd += i.qtd; if (a.status === "pausado") a.status = "ativo"; } } }); // o site devolve sozinho, às vezes com atraso
      return copia(p);
    },
  };
}
