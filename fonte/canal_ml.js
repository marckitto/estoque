// Ligação com o Mercado Livre, pela API oficial. Regras conferidas em dezembro de 2026:
// - leitura em lote é /items/bulk (o antigo /items?ids= foi desligado em outubro);
// - estoque do Full não pode ser alterado por aplicativo;
// - conta com mais de um depósito usa /user-products/.../stock com o cabeçalho x-version;
// - o refresh token vale uma vez só.
import {ErroCanal, chamar, emParalelo, identificar, partes, soHttps, num} from "./canal_comum.js";

const SITE = "O Mercado Livre";
const SAIU = new Set(["shipped", "delivered", "not_delivered"]);
const SAIU_SUB = new Set(["dropped_off", "picked_up", "in_hub", "in_plp", "authorized_by_carrier"]);
const STATUS = {active: "ativo", paused: "pausado", closed: "fechado", under_review: "revisao", inactive: "revisao", payment_required: "revisao", not_yet_active: "revisao"};
const CAMPOS = ["id", "title", "price", "available_quantity", "status", "sub_status", "shipping", "variations", "attributes", "seller_custom_field", "user_product_id", "secure_thumbnail", "thumbnail", "permalink"];

export function criarML({buscar = fetch, dormir = ms => new Promise(r => setTimeout(r, ms)), agora = () => Date.now(), api = "https://api.mercadolibre.com", login = "https://auth.mercadolivre.com.br"} = {}) {
  const rede = {buscar, dormir};
  const pedir = (caminho, opcoes) => chamar(rede, api + caminho, opcoes, {site: SITE});
  const motivo = c => String(c?.message || c?.error || "").slice(0, 160);

  async function comConta(conta, metodo, caminho, corpo, extras = {}) {
    const r = await pedir(caminho, {method: metodo, headers: {...identificar(conta), accept: "application/json", ...(corpo ? {"Content-Type": "application/json"} : {}), ...extras},
      ...(corpo ? {body: JSON.stringify(corpo)} : {})});
    if (r.status === 401) throw new ErroCanal("reconectar", "O Mercado Livre não reconhece mais a autorização desta conta.", {token: true});
    return r;
  }
  async function ler(conta, caminho, extras) {
    const r = await comConta(conta, "GET", caminho, null, extras);
    if (r.status === 403) throw new ErroCanal("recusado", `O Mercado Livre negou a leitura (${motivo(r.corpo) || 403}). Confira as permissões do aplicativo.`, {status: 403});
    if (r.status === 404) return null;
    if (r.status >= 400) throw new ErroCanal("recusado", `O Mercado Livre recusou a leitura (${motivo(r.corpo) || r.status}).`, {status: r.status});
    return r.corpo;
  }

  // ---------------- autorização
  const formulario = async dados => {
    const r = await pedir("/oauth/token", {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded", accept: "application/json"}, body: new URLSearchParams(dados).toString()});
    if (r.status < 400 && r.corpo?.access_token) return {access_token: r.corpo.access_token, refresh_token: r.corpo.refresh_token || null, expira: new Date(agora() + (r.corpo.expires_in || 21600) * 1000).toISOString(),
      loja_id: r.corpo.user_id ? String(r.corpo.user_id) : null, escopo: r.corpo.scope || ""};
    const m = `${r.corpo?.error || ""} ${motivo(r.corpo)}`;
    if (/invalid_client|unauthorized_client/i.test(m)) throw new ErroCanal("chave", "O Mercado Livre não aceitou o ID ou a chave secreta do aplicativo.");
    if (/redirect/i.test(m)) throw new ErroCanal("recusado", "O endereço de retorno cadastrado no aplicativo é diferente do que a ferramenta usa. Copie de novo e salve lá.");
    if (/invalid_grant|expired|used/i.test(m)) throw new ErroCanal("reconectar", "A autorização do Mercado Livre venceu ou já foi usada. Autorize de novo.");
    throw new ErroCanal("recusado", `O Mercado Livre recusou a autorização (${motivo(r.corpo) || r.status}).`);
  };
  const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

  async function linkAutorizacao(conta, {retorno, estado}) {
    const p = new URLSearchParams({response_type: "code", client_id: conta.app_id, redirect_uri: retorno, state: estado});
    let verificador = null;
    if (conta.pkce) {
      verificador = b64url(crypto.getRandomValues(new Uint8Array(32)));
      p.set("code_challenge", b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verificador)))); p.set("code_challenge_method", "S256");
    }
    return {url: `${login}/authorization?${p}`, verificador};
  }

  async function concluir(conta, {code, retorno}) {
    const t = await formulario({grant_type: "authorization_code", client_id: conta.app_id, client_secret: conta.app_secret, code, redirect_uri: retorno, ...(conta.verificador ? {code_verifier: conta.verificador} : {})});
    if (!t.refresh_token) throw new ErroCanal("recusado", "O Mercado Livre não mandou a renovação automática. No aplicativo, marque o acesso offline (offline_access) e autorize de novo.");
    const eu = await ler({...conta, ...t}, "/users/me");
    return {...t, loja_id: String(eu?.id || t.loja_id), nome_loja: eu?.nickname || null, multi_deposito: (eu?.tags || []).includes("warehouse_management"),
      pode_escrever: !t.escopo || /\bwrite\b/.test(t.escopo)};
  }
  const renovar = conta => formulario({grant_type: "refresh_token", client_id: conta.app_id, client_secret: conta.app_secret, refresh_token: conta.refresh_token});

  // ---------------- anúncios
  const atributo = (lista, id) => (lista || []).find(a => a.id === id)?.value_name || null;
  function traduzir(i, conta) {
    const full = i.shipping?.logistic_type === "fulfillment";
    const base = {ext_id: i.id, titulo: i.title, foto: soHttps(i.secure_thumbnail || i.thumbnail), link: soHttps(i.permalink), status: STATUS[i.status] || "revisao", logistica: full ? "full" : "propria"};
    const porUp = conta.multi_deposito && !full;
    if (i.variations?.length) return i.variations.map(v => ({...base, var_id: String(v.id), variacao: (v.attribute_combinations || []).map(c => c.value_name).filter(Boolean).join(" · ") || null,
      sku: atributo(v.attributes, "SELLER_SKU") || v.seller_custom_field || atributo(i.attributes, "SELLER_SKU") || i.seller_custom_field || null, ean: atributo(v.attributes, "GTIN"),
      preco: num(v.price ?? i.price), qtd: num(v.available_quantity), grupo: v.user_product_id || null, extra: porUp ? {deposito: true} : null}));
    return [{...base, var_id: "", variacao: null, sku: atributo(i.attributes, "SELLER_SKU") || i.seller_custom_field || null, ean: atributo(i.attributes, "GTIN"), preco: num(i.price), qtd: num(i.available_quantity),
      grupo: i.user_product_id || null, extra: porUp ? {deposito: true} : null}];
  }

  const lerUm = async (conta, id) => { const i = await ler(conta, `/items/${encodeURIComponent(id)}?include_attributes=all`); return i?.id ? traduzir(i, conta) : []; };

  async function lerLote(conta, ids) {
    const campos = CAMPOS.map(c => "body." + c).join(",");
    const lotes = await emParalelo(partes(ids, 20), 3, async l => {
      const r = await ler(conta, `/items/bulk?ids=${l.join(",")}&attributes=${campos}`);
      return Array.isArray(r) ? r.map(x => ((x.status_code ?? x.code) === 200 ? x.body : null)).filter(i => i?.id) : null;
    });
    const itens = lotes.flatMap(l => l || []), lidos = new Set(itens.map(i => i.id));
    // O lote não traz o código (SKU) de cada variação: esses, e os que o lote não devolveu, são lidos um a um.
    const umAUm = [...itens.filter(i => i.variations?.length).map(i => i.id), ...ids.filter(id => !lidos.has(id))];
    const sozinhos = (await emParalelo(umAUm, 4, id => lerUm(conta, id))).flat();
    return [...itens.filter(i => !i.variations?.length).flatMap(i => traduzir(i, conta)), ...sozinhos];
  }

  async function anuncios(conta) {
    const ids = new Set(); let rolagem = "";
    for (let pagina = 0; pagina < 200; pagina++) {
      const r = await ler(conta, `/users/${conta.loja_id}/items/search?search_type=scan&${rolagem ? `scroll_id=${encodeURIComponent(rolagem)}` : "limit=100"}`);
      if (!r?.results?.length) break;
      r.results.forEach(x => ids.add(x)); rolagem = r.scroll_id || "";
      if (!rolagem) break;
    }
    return (await lerLote(conta, [...ids])).filter(a => a.status !== "fechado");
  }
  const anuncio = lerUm;

  // ---------------- mudar a quantidade
  async function mudarQtd(conta, a, qtd) {
    if (a.logistica === "full") throw new ErroCanal("recusado", "Este anúncio está no Full: quem controla essa quantidade é o Mercado Livre.");
    if (a.extra?.deposito && a.grupo) return porDeposito(conta, a, qtd);
    let r;
    if (a.var_id) {
      r = await comConta(conta, "PUT", `/items/${a.ext_id}/variations/${a.var_id}`, {available_quantity: qtd});
      if (r.status === 404 || r.status === 405) r = await variacaoPeloAnuncio(conta, a, qtd);
    } else r = await comConta(conta, "PUT", `/items/${a.ext_id}`, {available_quantity: qtd});
    if (r.status >= 400) throw recusa(r);
    return {qtd};
  }
  // Caminho antigo: a lista precisa levar TODAS as variações, senão o ML apaga as que faltarem. Por isso relê antes.
  async function variacaoPeloAnuncio(conta, a, qtd) {
    const i = await ler(conta, `/items/${a.ext_id}`), vs = i?.variations || [];
    if (!vs.some(v => String(v.id) === a.var_id)) throw new ErroCanal("recusado", "Essa variação não existe mais no anúncio. Leia os anúncios de novo.");
    if (vs.some(v => !Number.isInteger(v.available_quantity))) throw new ErroCanal("temporario", "O Mercado Livre não informou a quantidade de todas as variações. Nada foi mudado.");
    return comConta(conta, "PUT", `/items/${a.ext_id}`, {variations: vs.map(v => ({id: v.id, available_quantity: String(v.id) === a.var_id ? qtd : v.available_quantity}))});
  }
  async function porDeposito(conta, a, qtd) {
    for (let n = 0; n < 3; n++) {
      const r = await comConta(conta, "GET", `/user-products/${a.grupo}/stock`);
      if (r.status >= 400) throw recusa(r);
      const meus = (r.corpo?.locations || []).filter(l => l.type === "seller_warehouse"), versao = r.cabecalhos.get("x-version");
      if (meus.length !== 1) throw new ErroCanal("recusado", meus.length ? "Esta conta usa mais de um depósito no Mercado Livre, e a ferramenta ainda não sabe qual atualizar." : "O Mercado Livre não informou o depósito deste anúncio.");
      const w = await comConta(conta, "PUT", `/user-products/${a.grupo}/stock/type/seller_warehouse`, {locations: [{store_id: meus[0].store_id, network_node_id: meus[0].network_node_id, quantity: qtd}]}, {"x-version": versao || ""});
      if (w.status === 409) { await dormir(300 * (n + 1)); continue; } // alguém mudou no meio do caminho: relê e tenta de novo
      if (w.status >= 400) throw recusa(w);
      return {qtd};
    }
    throw new ErroCanal("temporario", "O estoque estava mudando no Mercado Livre. O sistema tenta de novo sozinho.");
  }
  function recusa(r) {
    const m = motivo(r.corpo), causa = JSON.stringify(r.corpo?.cause || "").toLowerCase();
    if (r.status === 403) return new ErroCanal("recusado", "O aplicativo não tem permissão para alterar anúncios. Marque a permissão de escrita e autorize de novo.", {status: 403});
    if (/closed|not_modifiable|status/.test(causa + m.toLowerCase())) return new ErroCanal("recusado", "O Mercado Livre não deixa mudar este anúncio na situação em que ele está.", {status: r.status});
    return new ErroCanal("recusado", `O Mercado Livre recusou a quantidade (${m || r.status}).`, {status: r.status});
  }

  // ---------------- pedidos (não guarda nome, endereço nem documento do comprador)
  async function completar(conta, o) {
    let envio = null;
    if (o.shipping?.id) envio = await ler(conta, `/shipments/${o.shipping.id}`, {"x-format-new": "true"});
    const tipo = envio?.logistic?.type || envio?.logistic_type || null;
    return {ext_id: String(o.id), data: new Date(o.date_created).toISOString(), versao: Date.parse(o.last_updated || o.date_last_updated || o.date_created) || null,
      cancelado: o.status === "cancelled" || o.status === "invalid", despachado: SAIU.has(envio?.status) || SAIU_SUB.has(envio?.substatus) || (o.tags || []).includes("delivered"), devolvido: false,
      full: tipo === "fulfillment", itens: (o.order_items || []).map(x => ({ext_id: x.item.id, var_id: x.item.variation_id ? String(x.item.variation_id) : "", sku: x.item.seller_sku || x.item.seller_custom_field || null, titulo: x.item.title, qtd: x.quantity}))};
  }
  async function pedidosDesde(conta, desdeMs) {
    const achados = [], de = new Date(desdeMs).toISOString().replace("Z", "-00:00");
    for (let pulo = 0; pulo < 5000; pulo += 50) {
      const r = await ler(conta, `/orders/search?seller=${conta.loja_id}&order.date_last_updated.from=${encodeURIComponent(de)}&sort=date_asc&limit=50&offset=${pulo}`);
      achados.push(...(r?.results || []));
      if (!r?.results?.length || achados.length >= (r.paging?.total ?? 0)) break;
    }
    return emParalelo(achados, 4, o => completar(conta, o));
  }
  async function pedido(conta, id) { const o = await ler(conta, `/orders/${encodeURIComponent(id)}`); return o ? completar(conta, o) : null; }

  /** Aviso do ML: só diz o que mudou. Os dados vêm sempre de uma leitura nova. */
  function lerAviso(corpo) {
    const loja = corpo?.user_id ? String(corpo.user_id) : null, m = String(corpo?.resource || "").match(/^\/(orders|items|shipments|user-products)\/([\w-]+)/);
    if (!loja || !m) return null;
    return {loja, pedido: m[1] === "orders" ? m[2] : null, anuncio: m[1] === "items" ? m[2] : null, tudo: m[1] === "shipments" || m[1] === "user-products"};
  }

  return {canal: "ml", nome: "Mercado Livre", linkAutorizacao, concluir, renovar, anuncios, anuncio, varios: lerLote, mudarQtd, pedidosDesde, pedido, lerAviso};
}
