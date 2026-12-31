// Ligação com a Shopee, pela Open Platform (API v2). Regras conferidas em dezembro de 2026:
// - toda chamada vai assinada (HMAC-SHA256) com a chave do aplicativo, e a assinatura vale 5 minutos;
// - a loja autoriza em open.shopee.com.br/auth;
// - o acesso dura 4 horas, a renovação 30 dias e serve uma vez só; a chave do aplicativo vence em 180 dias;
// - se o aplicativo NÃO pedir dados do comprador, a Shopee não exige endereço de internet fixo. A ferramenta não pede;
// - a Shopee não aceita quantidade menor que a reservada para uma promoção em andamento.
import {ErroCanal, chamar, emParalelo, partes, soHttps, num} from "./canal_comum.js";

const SITE = "A Shopee";
const STATUS = {NORMAL: "ativo", UNLIST: "pausado", REVIEWING: "revisao", BANNED: "revisao", SELLER_DELETE: "fechado", SHOPEE_DELETE: "fechado"};
const SAIU = new Set(["SHIPPED", "TO_CONFIRM_RECEIVE", "COMPLETED", "TO_RETURN"]);
const QUINZE_DIAS = 15 * 86400 - 60;

export async function assinar(chave, texto) {
  const e = new TextEncoder(), k = await crypto.subtle.importKey("raw", e.encode(chave), {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, e.encode(texto)))].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function criarShopee({buscar = fetch, dormir = ms => new Promise(r => setTimeout(r, ms)), agora = () => Date.now(), api = "https://openplatform.shopee.com.br", login = "https://open.shopee.com.br"} = {}) {
  const rede = {buscar, dormir}, segundos = () => Math.floor(agora() / 1000);

  function traduzErro(c, status) {
    const cod = String(c?.error || ""), msg = String(c?.message || "").slice(0, 200), t = `${cod} ${msg}`.toLowerCase();
    if (/source_ip_undeclared/.test(t)) return new ErroCanal("ip", "A Shopee só está aceitando endereço de internet cadastrado. No aplicativo, em Declaração de dados pessoais, marque que ele não precisa de dados do comprador.", {codigo: cod});
    if (/partner_key_expired/.test(t)) return new ErroCanal("chave", "A chave do aplicativo da Shopee venceu (ela dura 180 dias). Gere outra no painel e cole aqui.", {codigo: cod});
    if (/no_linked|no_link|partner_id or shop/.test(t)) return new ErroCanal("reconectar", "A loja não está mais ligada ao aplicativo na Shopee. Autorize de novo.", {codigo: cod});
    if (/error_sign|wrong sign|partner_id/.test(t)) return new ErroCanal("chave", "A Shopee não aceitou o ID ou a chave do aplicativo.", {codigo: cod});
    if (/access.?token|acceess/.test(t)) return new ErroCanal("reconectar", "A Shopee não reconhece mais a autorização desta loja.", {token: true, codigo: cod});
    if (/refresh_token|shop_access_expired|has expired/.test(t)) return new ErroCanal("reconectar", "A autorização da loja na Shopee venceu. Autorize de novo.", {codigo: cod});
    if (/kyc/.test(t)) return new ErroCanal("recusado", "A loja ainda não terminou o cadastro no Seller Center da Shopee.", {codigo: cod});
    if (/banned/.test(t)) return new ErroCanal("recusado", "A Shopee bloqueou esta loja. Veja o aviso no Seller Center.", {codigo: cod});
    if (/rate_limit|error_limit/.test(t)) return new ErroCanal("limite", "A Shopee pediu para ir mais devagar. O sistema continua daqui a pouco.", {codigo: cod});
    if (/error_inner|error_server|error_network|system_busy/.test(t)) return new ErroCanal("temporario", "A Shopee está com problema agora. O sistema tenta de novo sozinho.", {codigo: cod});
    if (/reserved? stock/.test(t)) return new ErroCanal("recusado", "A Shopee reservou unidades para uma promoção e não aceita quantidade menor que essa reserva.", {codigo: cod});
    if (/fbs|warehouse shop|b2c/.test(t)) return new ErroCanal("recusado", "Este anúncio usa o estoque que está no armazém da Shopee.", {codigo: cod});
    if (/location/.test(t)) return new ErroCanal("recusado", "Esta loja usa mais de um depósito na Shopee, e a ferramenta ainda não sabe qual atualizar.", {codigo: cod});
    if (/holiday/.test(t)) return new ErroCanal("recusado", "A loja está em modo férias na Shopee.", {codigo: cod});
    return new ErroCanal("recusado", `A Shopee recusou (${msg || cod || status}).`, {codigo: cod});
  }

  /** Chamada comum da loja. `consulta` aceita listas (viram parâmetros repetidos). */
  async function loja(conta, metodo, caminho, {consulta = {}, corpo} = {}) {
    const ts = segundos(), p = new URLSearchParams({partner_id: conta.app_id, timestamp: ts, access_token: conta.access_token, shop_id: conta.loja_id,
      sign: await assinar(conta.app_secret, `${conta.app_id}${caminho}${ts}${conta.access_token}${conta.loja_id}`)});
    for (const [k, v] of Object.entries(consulta)) for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined && x !== null) p.append(k, x);
    const r = await chamar(rede, `${api}${caminho}?${p}`, {method: metodo, headers: {accept: "application/json", ...(corpo ? {"Content-Type": "application/json"} : {})}, ...(corpo ? {body: JSON.stringify(corpo)} : {})}, {site: SITE});
    if (r.corpo?.error || r.status >= 400) throw traduzErro(r.corpo, r.status);
    return r.corpo?.response ?? r.corpo;
  }
  async function aplicativo(conta, caminho, corpo) {
    const ts = segundos(), p = new URLSearchParams({partner_id: conta.app_id, timestamp: ts, sign: await assinar(conta.app_secret, `${conta.app_id}${caminho}${ts}`)});
    const r = await chamar(rede, `${api}${caminho}?${p}`, {method: "POST", headers: {"Content-Type": "application/json", accept: "application/json"}, body: JSON.stringify(corpo)}, {site: SITE});
    if (r.corpo?.error || r.status >= 400) throw traduzErro(r.corpo, r.status);
    return r.corpo;
  }

  // ---------------- autorização
  // Endereço novo de autorização (o antigo, assinado, em /shop/auth_partner, já é recusado para algumas lojas).
  async function linkAutorizacao(conta, {retorno, estado}) {
    return {url: `${login}/auth?${new URLSearchParams({partner_id: conta.app_id, auth_type: "seller", redirect_uri: retorno, response_type: "code", state: estado})}`};
  }
  const guardar = r => ({access_token: r.access_token, refresh_token: r.refresh_token, expira: new Date(agora() + (r.expire_in || 14400) * 1000).toISOString()});
  async function concluir(conta, {code, shop_id}) {
    if (!shop_id) throw new ErroCanal("recusado", "A Shopee não disse qual é a loja. Entre com a conta da loja, e não com a conta principal, e autorize de novo.");
    const t = guardar(await aplicativo(conta, "/api/v2/auth/token/get", {code, partner_id: Number(conta.app_id), shop_id: Number(shop_id)}));
    const c = {...conta, ...t, loja_id: String(shop_id)};
    const i = await loja(c, "GET", "/api/v2/shop/get_shop_info");
    return {...t, loja_id: String(shop_id), nome_loja: i?.shop_name || null, vence: i?.expire_time ? new Date(i.expire_time * 1000).toISOString() : null, multi_deposito: false, pode_escrever: true};
  }
  const renovar = async conta => guardar(await aplicativo(conta, "/api/v2/auth/access_token/get", {refresh_token: conta.refresh_token, partner_id: Number(conta.app_id), shop_id: Number(conta.loja_id)}));

  /** Pede à Shopee para avisar cada mudança de pedido. 3 = pedido, 2 = loja desligou o aplicativo, 12 = autorização vencendo. */
  const ligarAvisos = (conta, url) => aplicativo(conta, "/api/v2/push/set_app_push_config", {callback_url: url, set_push_config_on: [2, 3, 12]});

  // ---------------- anúncios
  function deposito(info) {
    const meu = info?.seller_stock || [], shopee = info?.shopee_stock || [];
    const id = meu.length === 1 && meu[0].location_id && meu[0].location_id !== "-" ? String(meu[0].location_id) : null;
    return {qtd: meu.reduce((s, x) => s + (Number(x.stock) || 0), 0), full: shopee.reduce((s, x) => s + (Number(x.stock) || 0), 0), temMeu: meu.length > 0, id};
  }
  async function traduzir(conta, i) {
    const base = {ext_id: String(i.item_id), titulo: i.item_name, foto: soHttps(i.image?.image_url_list?.[0]), link: `https://shopee.com.br/product/${conta.loja_id}/${i.item_id}`, status: STATUS[i.item_status] || "revisao"};
    const linha = (var_id, variacao, sku, ean, preco, info, daShopee) => {
      const d = deposito(info), full = !!daShopee;
      return {...base, var_id, variacao, sku: sku || null, ean: ean || null, preco: num(preco), logistica: full ? "full" : "propria", qtd: full ? d.full : d.qtd, extra: d.id ? {local: d.id} : null};
    };
    if (!i.has_model) return [linha("", null, i.item_sku, i.gtin_code, i.price_info?.[0]?.current_price, i.stock_info_v2, i.is_fulfillment_by_shopee)];
    const m = await loja(conta, "GET", "/api/v2/product/get_model_list", {consulta: {item_id: i.item_id}}), eixos = m?.tier_variation || [];
    return (m?.model || []).map(v => linha(String(v.model_id), (v.tier_index || []).map((n, e) => eixos[e]?.option_list?.[n]?.option).filter(Boolean).join(" · ") || null,
      v.model_sku || i.item_sku, v.gtin_code, v.price_info?.[0]?.current_price, v.stock_info_v2, v.is_fulfillment_by_shopee));
  }
  async function detalhar(conta, ids) {
    const lotes = await emParalelo(partes(ids, 50), 2, l => loja(conta, "GET", "/api/v2/product/get_item_base_info", {consulta: {item_id_list: l.join(",")}}));
    return (await emParalelo(lotes.flatMap(l => l?.item_list || []), 4, i => traduzir(conta, i))).flat();
  }
  async function anuncios(conta) {
    const ids = [];
    for (let offset = 0, n = 0; n < 200; n++) {
      const r = await loja(conta, "GET", "/api/v2/product/get_item_list", {consulta: {offset, page_size: 100, item_status: ["NORMAL", "UNLIST"]}});
      ids.push(...(r?.item || []).map(x => x.item_id));
      if (!r?.has_next_page) break;
      offset = r.next_offset;
    }
    return detalhar(conta, ids);
  }
  const anuncio = (conta, extId) => detalhar(conta, [extId]);

  async function mudarQtd(conta, a, qtd) {
    if (a.logistica === "full") throw new ErroCanal("recusado", "Este anúncio usa o estoque que está no armazém da Shopee.");
    const r = await loja(conta, "POST", "/api/v2/product/update_stock", {corpo: {item_id: Number(a.ext_id), stock_list: [{model_id: Number(a.var_id || 0), seller_stock: [{...(a.extra?.local ? {location_id: a.extra.local} : {}), stock: qtd}]}]}});
    const falha = r?.failure_list?.[0];
    if (falha) throw traduzErro({error: "falha", message: falha.failed_reason}, 200);
    return {qtd};
  }

  // ---------------- pedidos (não pede nenhum dado do comprador)
  const traduzPedido = o => ({ext_id: String(o.order_sn), data: new Date(o.create_time * 1000).toISOString(), versao: o.update_time ? o.update_time * 1000 : null,
    cancelado: o.order_status === "CANCELLED", despachado: SAIU.has(o.order_status) || o.pickup_done_time > 0, devolvido: o.order_status === "TO_RETURN", full: o.fulfillment_flag === "fulfilled_by_shopee",
    itens: (o.item_list || []).map(x => ({ext_id: String(x.item_id), var_id: x.model_id ? String(x.model_id) : "", sku: x.model_sku || x.item_sku || null, titulo: x.item_name + (x.model_name ? ` (${x.model_name})` : ""),
      qtd: Math.max(0, (x.model_quantity_purchased || 0) - (x.cancelled_qty || 0))}))});
  async function detalharPedidos(conta, numeros) {
    const lotes = await emParalelo(partes(numeros, 50), 2, l => loja(conta, "GET", "/api/v2/order/get_order_detail", {consulta: {order_sn_list: l.join(","), request_order_status_pending: true, response_optional_fields: "item_list,fulfillment_flag,pickup_done_time"}}));
    return lotes.flatMap(l => l?.order_list || []).map(juntarIguais);
  }
  // A mesma variação pode vir em duas linhas (promoção "leve 3"): soma para o motor ver uma só.
  function juntarIguais(o) {
    const p = traduzPedido(o), m = new Map();
    for (const i of p.itens) { const k = i.ext_id + "/" + i.var_id; if (m.has(k)) m.get(k).qtd += i.qtd; else m.set(k, i); }
    return {...p, itens: [...m.values()]};
  }
  async function pedidosDesde(conta, desdeMs) {
    const fim = segundos(), numeros = new Set();
    for (let de = Math.floor(desdeMs / 1000); de < fim; de += QUINZE_DIAS) {
      for (let cursor = "", n = 0; n < 100; n++) {
        const r = await loja(conta, "GET", "/api/v2/order/get_order_list", {consulta: {time_range_field: "update_time", time_from: de, time_to: Math.min(fim, de + QUINZE_DIAS), page_size: 100, cursor, request_order_status_pending: true}});
        (r?.order_list || []).forEach(o => numeros.add(o.order_sn));
        if (!r?.more) break;
        cursor = r.next_cursor;
      }
    }
    return detalharPedidos(conta, [...numeros]);
  }
  const pedido = async (conta, id) => (await detalharPedidos(conta, [id]))[0] || null;

  /** Aviso da Shopee: só diz o que mudou. Os dados vêm sempre de uma leitura nova. */
  function lerAviso(corpo) {
    const loja = corpo?.shop_id ? String(corpo.shop_id) : null;
    if (!loja) return null;
    if (corpo.code === 3) return {loja, pedido: corpo.data?.ordersn || corpo.data?.order_sn || null, tudo: !(corpo.data?.ordersn || corpo.data?.order_sn)};
    return corpo.code === 2 || corpo.code === 12 ? {loja, tudo: true} : null;
  }

  return {canal: "shopee", nome: "Shopee", linkAutorizacao, concluir, renovar, ligarAvisos, anuncios, anuncio, varios: detalhar, mudarQtd, pedidosDesde, pedido, lerAviso};
}
