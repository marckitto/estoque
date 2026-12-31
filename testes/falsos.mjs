// Mercado Livre e Shopee de mentira, por HTTP, cobrando as mesmas exigências da documentação (dez/2026).
import http from "node:http";
import crypto from "node:crypto";

const ler = req => new Promise(r => { let s = ""; req.on("data", d => (s += d)); req.on("end", () => r(s)); });
const escutar = (srv, porta) => new Promise(r => srv.listen(porta, "127.0.0.1", r));

export async function criarFalsoML({porta, app = {id: "1234567890", secret: "segredo-ml-123"}, redirect, avisar}) {
  const e = {usuario: {id: 777, nickname: "LOJA_TESTE", tags: ["normal", "user_product_seller"]}, itens: {}, pedidos: {}, envios: {}, stock: {}, tokens: {}, refresh: {}, codigos: {}, chamadas: [], falhar: 0, limitar: 0, trocas: 0, escopo: "offline_access read write", semSubrecurso: false};
  const novoToken = () => { const t = "APP_USR-" + crypto.randomUUID(), r = "TG-" + crypto.randomUUID(); e.tokens[t] = Date.now() + 6 * 3600e3; e.refresh[r] = true; e.trocas++; return {access_token: t, token_type: "Bearer", expires_in: 21600, scope: e.escopo, user_id: e.usuario.id, refresh_token: r}; };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), corpo = await ler(req), manda = (s, c, h = {}) => { res.writeHead(s, {"content-type": "application/json", ...h}); res.end(c === undefined ? "" : JSON.stringify(c)); };
    e.chamadas.push(`${req.method} ${u.pathname}${u.search}`);
    if (u.pathname === "/authorization") { // login: devolve o code para o endereço cadastrado
      if (u.searchParams.get("client_id") !== app.id || u.searchParams.get("redirect_uri") !== redirect || u.searchParams.get("response_type") !== "code") return manda(400, {error: "invalid_request"});
      const c = "TG-" + crypto.randomUUID(); e.codigos[c] = {desafio: u.searchParams.get("code_challenge")}; res.writeHead(302, {location: `${redirect}?code=${c}&state=${u.searchParams.get("state")}`}); return res.end();
    }
    if (u.pathname === "/oauth/token") {
      const f = new URLSearchParams(corpo);
      if (f.get("client_id") !== app.id || f.get("client_secret") !== app.secret) return manda(400, {error: "invalid_client", message: "invalid client_id or client_secret."});
      if (f.get("grant_type") === "authorization_code") {
        const c = e.codigos[f.get("code")]; delete e.codigos[f.get("code")];
        if (!c || f.get("redirect_uri") !== redirect) return manda(400, {error: "invalid_grant", message: "Error validating grant. Your authorization code or refresh token may be expired or it was already used"});
        if (c.desafio && crypto.createHash("sha256").update(f.get("code_verifier") || "").digest("base64url") !== c.desafio) return manda(400, {error: "invalid_grant", message: "code_verifier"});
        return manda(200, novoToken());
      }
      if (!e.refresh[f.get("refresh_token")]) return manda(400, {error: "invalid_grant", message: "refresh token already used"});
      delete e.refresh[f.get("refresh_token")]; await new Promise(r => setTimeout(r, 30));
      return manda(200, novoToken());
    }
    const token = (req.headers.authorization || "").replace("Bearer ", "");
    if (!e.tokens[token] || e.tokens[token] < Date.now()) return manda(401, {message: "invalid access token", error: "not_found", status: 401});
    if (e.falhar > 0) { e.falhar--; return manda(503, {message: "unavailable"}); }
    if (e.limitar > 0) { e.limitar--; return manda(429, {message: "local_rate_limited"}, {"retry-after": "0"}); }
    let m;
    if (u.pathname === "/users/me") return manda(200, e.usuario);
    if ((m = u.pathname.match(/^\/users\/(\d+)\/items\/search$/))) {
      if (u.searchParams.get("search_type") !== "scan") return manda(400, {message: "use scan"});
      const rolagem = u.searchParams.get("scroll_id"); if (rolagem && u.searchParams.get("limit")) return manda(400, {message: "limit not allowed with scroll_id"});
      const ids = Object.keys(e.itens), de = rolagem ? Number(rolagem.split(":")[1]) : 0, n = 3; // página pequena de propósito
      return manda(200, {results: ids.slice(de, de + n), scroll_id: "s:" + (de + n), paging: {total: ids.length}});
    }
    if (u.pathname === "/items" && u.searchParams.get("ids")) return manda(410, {message: "Gone", error: "ResourceDeprecated"});
    if (u.pathname === "/items/bulk") {
      const campos = (u.searchParams.get("attributes") || "").split(",").filter(Boolean); if (campos.some(c => !c.startsWith("body."))) return manda(400, {message: "attributes need body. prefix"});
      return manda(200, u.searchParams.get("ids").split(",").map(id => { const i = e.itens[id]; if (!i) return {id, status_code: 404, body: {}};
        const b = Object.fromEntries(campos.map(c => [c.slice(5), i[c.slice(5)]])); if (b.variations) b.variations = b.variations.map(({attributes, ...v}) => v); return {id, status_code: 200, body: b}; }));
    }
    if ((m = u.pathname.match(/^\/items\/(\w+)\/variations\/(\d+)$/)) && req.method === "PUT") {
      if (e.semSubrecurso) return manda(405, {message: "not allowed"});
      const v = e.itens[m[1]]?.variations.find(v => String(v.id) === m[2]); if (!v) return manda(404, {message: "not found"}); v.available_quantity = JSON.parse(corpo).available_quantity; return manda(200, v);
    }
    if ((m = u.pathname.match(/^\/items\/(\w+)$/))) {
      const i = e.itens[m[1]]; if (!i) return manda(404, {message: "not found"});
      if (req.method === "GET") return manda(200, u.searchParams.get("include_attributes") === "all" ? i : {...i, variations: (i.variations || []).map(({attributes, ...v}) => v)});
      const b = JSON.parse(corpo);
      if (!/write/.test(e.escopo)) return manda(403, {message: "forbidden"});
      if (i.shipping?.logistic_type === "fulfillment") return manda(400, {message: "Cannot update item", cause: [{code: "item.available_quantity.not_modifiable"}]});
      if (e.usuario.tags.includes("warehouse_management")) return manda(200, i);                                    // responde 200 e não muda nada, como a documentação avisa
      if (b.variations) { i.variations = b.variations.map(x => ({...i.variations.find(v => v.id === x.id), ...x})); return manda(200, i); } // variação que não vier some
      if (i.status === "closed") return manda(400, {message: "status not_modifiable"});
      i.available_quantity = b.available_quantity; i.status = b.available_quantity ? "active" : "paused";
      if (i.user_product_id) for (const o of Object.values(e.itens)) if (o.user_product_id === i.user_product_id) o.available_quantity = b.available_quantity;
      return manda(200, i);
    }
    if ((m = u.pathname.match(/^\/user-products\/(\w+)\/stock(\/type\/seller_warehouse)?$/))) {
      const s = e.stock[m[1]]; if (!s) return manda(404, {message: "not found"});
      if (!m[2]) return manda(200, {locations: s.locations, user_id: e.usuario.id, id: m[1]}, {"x-version": String(s.v)});
      if (!req.headers["x-version"]) return manda(400, {message: "missing x-version"}); if (req.headers["x-version"] !== String(s.v) || s.conflitos-- > 0) { s.v++; return manda(409, {message: "version conflict"}); }
      for (const l of JSON.parse(corpo).locations) Object.assign(s.locations.find(x => x.store_id === l.store_id && x.network_node_id === l.network_node_id), {quantity: l.quantity}); s.v++; return manda(200, {});
    }
    if (u.pathname === "/orders/search") {
      const de = Date.parse(u.searchParams.get("order.date_last_updated.from")), pulo = Number(u.searchParams.get("offset")), lim = Number(u.searchParams.get("limit"));
      if (Number.isNaN(de) || lim > 51) return manda(400, {message: "bad request"});
      const l = Object.values(e.pedidos).filter(o => Date.parse(o.last_updated) >= de); return manda(200, {results: l.slice(pulo, pulo + lim), paging: {total: l.length, offset: pulo, limit: lim}});
    }
    if ((m = u.pathname.match(/^\/orders\/(\d+)$/))) return e.pedidos[m[1]] ? manda(200, e.pedidos[m[1]]) : manda(404, {message: "order not found"});
    if ((m = u.pathname.match(/^\/shipments\/(\d+)$/))) return req.headers["x-format-new"] !== "true" ? manda(400, {message: "x-format-new required"}) : manda(200, e.envios[m[1]]);
    manda(404, {message: "resource not found " + u.pathname});
  });
  await escutar(srv, porta);
  let n = 2000000100;
  return {estado: e, fechar: () => srv.close(), app,
    item(id, x) { e.itens[id] = {id, title: id, price: 50, available_quantity: 5, status: "active", sub_status: [], shipping: {mode: "me2", logistic_type: "xd_drop_off"}, attributes: x.sku ? [{id: "SELLER_SKU", value_name: x.sku}] : [], secure_thumbnail: "https://http2.mlstatic.com/x.jpg", permalink: "https://produto.mercadolivre.com.br/" + id, user_product_id: null, ...x}; },
    async vender(id, qtd, {variacao = null, tipo = "xd_drop_off", mudo = false} = {}) {
      const i = e.itens[id], o = ++n, agora = new Date().toISOString().replace("Z", "+00:00"); if (variacao) i.variations.find(v => v.id === variacao).available_quantity -= qtd; else i.available_quantity -= qtd;
      e.envios[o + 5] = {id: o + 5, status: "ready_to_ship", substatus: "ready_to_print", logistic: {type: tipo, mode: "me2"}};
      e.pedidos[o] = {id: o, status: "paid", date_created: agora, last_updated: agora, tags: ["paid"], shipping: {id: o + 5}, buyer: {id: 1, first_name: "Fulana", last_name: "Secreta"}, order_items: [{item: {id, title: i.title, variation_id: variacao, seller_sku: null}, quantity: qtd}]};
      if (!mudo) await avisar({resource: `/orders/${o}`, user_id: 777, topic: "orders_v2", application_id: 1, attempts: 1, sent: agora}); return o;
    },
    async mudar(o, status, envio, {mudo = false} = {}) { const p = e.pedidos[o]; if (status) p.status = status; if (envio) e.envios[p.shipping.id].status = envio; p.last_updated = new Date(Date.now() + 5).toISOString(); if (!mudo) await avisar({resource: `/orders/${o}`, user_id: 777, topic: "orders_v2"}); },
  };
}

export async function criarFalsaShopee({porta, app = {id: "2001234", secret: "shpk5a4b3c2d1e0f"}, redirect, avisar}) {
  const e = {loja: 998877, itens: {}, modelos: {}, pedidos: {}, tokens: {}, refresh: {}, codigos: {}, chamadas: [], avisos: null, reservado: {}, chaveVencida: false, ip: false};
  const novo = () => { const t = crypto.randomBytes(16).toString("hex"), r = crypto.randomBytes(16).toString("hex"); e.tokens[t] = Date.now() + 4 * 3600e3; e.refresh[r] = true; return {access_token: t, refresh_token: r, expire_in: 14400, request_id: "x", error: "", message: "", shop_id_list: [e.loja]}; };
  const srv = http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://x"), corpo = await ler(req), q = u.searchParams, manda = c => { res.writeHead(200, {"content-type": "application/json"}); res.end(JSON.stringify(c)); }, erro = (error, message) => manda({error, message, request_id: "x"}), ok = response => manda({error: "", message: "", request_id: "x", response});
    e.chamadas.push(`${req.method} ${u.pathname}`);
    if (u.pathname === "/auth") {
      if (q.get("partner_id") !== app.id || q.get("auth_type") !== "seller" || q.get("response_type") !== "code" || q.get("redirect_uri") !== redirect) { res.writeHead(400); return res.end("ruim"); }
      const c = crypto.randomBytes(16).toString("hex"); e.codigos[c] = true; res.writeHead(302, {location: `${redirect}?code=${c}&shop_id=${e.loja}&state=${q.get("state")}`}); return res.end();
    }
    if (e.ip) return erro("source_ip_undeclared", "Request Source IP (1.2.3.4) is undeclared. Please declare all your IP addresses");
    if (e.chaveVencida) return erro("error_partner_key_expired", "Your API partner key has expired");
    if (q.get("partner_id") !== app.id) return erro("invalid_partner_id", "Invalid partner_id, please have a check.");
    if (Math.abs(Number(q.get("timestamp")) - Date.now() / 1000) > 300) return erro("error_param", "Timestamp is expired.");
    const deLoja = !["/api/v2/auth/token/get", "/api/v2/auth/access_token/get", "/api/v2/push/set_app_push_config"].includes(u.pathname);
    const base = app.id + u.pathname + q.get("timestamp") + (deLoja ? q.get("access_token") + q.get("shop_id") : "");
    if (crypto.createHmac("sha256", app.secret).update(base).digest("hex") !== q.get("sign")) return erro("error_sign", "Wrong sign.");
    const b = corpo ? JSON.parse(corpo) : {};
    if (u.pathname === "/api/v2/auth/token/get") { if (!e.codigos[b.code] || b.shop_id !== e.loja || typeof b.partner_id !== "number") return erro("invalid_code", "The code is expired or used or invalid"); delete e.codigos[b.code]; return manda(novo()); }
    if (u.pathname === "/api/v2/auth/access_token/get") { if (!e.refresh[b.refresh_token]) return erro("error_shop_refresh_token", "Your refresh token is error ,please check refresh token or shopid."); delete e.refresh[b.refresh_token]; return manda(novo()); }
    if (u.pathname === "/api/v2/push/set_app_push_config") { e.avisos = b; return manda({error: "", message: "", response: {result: "success"}}); }
    if (!e.tokens[q.get("access_token")] || e.tokens[q.get("access_token")] < Date.now()) return erro("invalid_acceess_token", "Invalid access_token, please have a check.");
    if (u.pathname === "/api/v2/shop/get_shop_info") return manda({error: "", message: "", shop_name: "Loja Teste", region: "BR", expire_time: Math.floor(Date.now() / 1000) + 365 * 86400});
    if (u.pathname === "/api/v2/product/get_item_list") {
      const st = q.getAll("item_status"), l = Object.values(e.itens).filter(i => st.includes(i.item_status)), de = Number(q.get("offset")), n = 2; if (!st.length) return erro("error_param_item_status", "Item status error.");
      return ok({item: l.slice(de, de + n).map(i => ({item_id: i.item_id, item_status: i.item_status})), total_count: l.length, has_next_page: de + n < l.length, next_offset: de + n});
    }
    if (u.pathname === "/api/v2/product/get_item_base_info") return ok({item_list: q.get("item_id_list").split(",").map(id => e.itens[id]).filter(Boolean)});
    if (u.pathname === "/api/v2/product/get_model_list") return ok(e.modelos[q.get("item_id")]);
    if (u.pathname === "/api/v2/product/update_stock") {
      const s = b.stock_list[0], alvo = s.model_id ? e.modelos[b.item_id].model.find(m => m.model_id === s.model_id) : e.itens[b.item_id], nova = s.seller_stock[0].stock;
      if (!alvo) return erro("error_item_not_found", "Product not found"); if (nova < (e.reservado[b.item_id] || 0)) return erro("error.param", "Can not update item with stock less than reserved stock");
      alvo.stock_info_v2.seller_stock[0].stock = nova; return ok({failure_list: [], success_list: [{model_id: s.model_id, stock: nova}]});
    }
    if (u.pathname === "/api/v2/order/get_order_list") {
      const de = Number(q.get("time_from")), ate = Number(q.get("time_to")); if (ate - de > 15 * 86400) return erro("order.order_list_invalid_time", "Start time must be earlier than end time and diff in 15days.");
      const l = Object.values(e.pedidos).filter(o => o.update_time >= de && o.update_time <= ate), c = Number(q.get("cursor") || 0), n = 2; return ok({more: c + n < l.length, next_cursor: c + n < l.length ? String(c + n) : "", order_list: l.slice(c, c + n).map(o => ({order_sn: o.order_sn}))});
    }
    if (u.pathname === "/api/v2/order/get_order_detail") { if (/buyer|recipient|cpf|invoice/.test(q.get("response_optional_fields"))) throw new Error("pediu dado do comprador"); return ok({order_list: q.get("order_sn_list").split(",").map(s => e.pedidos[s]).filter(Boolean)}); }
    erro("error_param", "Permission denied. " + u.pathname);
  });
  await escutar(srv, porta);
  let n = 100;
  const estoque = q => ({summary_info: {total_reserved_stock: 0, total_available_stock: q}, seller_stock: [{location_id: "", stock: q, if_saleable: true}], shopee_stock: []});
  return {estado: e, fechar: () => srv.close(), app,
    item(id, x) { e.itens[id] = {item_id: id, item_name: "Item " + id, item_sku: x.sku || "", item_status: "NORMAL", has_model: !!x.modelos, price_info: [{current_price: 60}], image: {image_url_list: ["https://cf.shopee.com.br/x.jpg"]}, stock_info_v2: estoque(x.qtd ?? 0)};
      if (x.modelos) e.modelos[id] = {tier_variation: [{name: "Cor", option_list: x.modelos.map(m => ({option: m.nome}))}], model: x.modelos.map((m, i) => ({model_id: m.id, tier_index: [i], model_sku: m.sku, price_info: [{current_price: 60}], stock_info_v2: estoque(m.qtd)}))}; },
    qtd(id, modelo) { return (modelo ? e.modelos[id].model.find(m => m.model_id === modelo) : e.itens[id]).stock_info_v2.seller_stock[0].stock; },
    async vender(id, qtd, {modelo = 0, status = "READY_TO_SHIP", fbs = false, mudo = false} = {}) {
      const alvo = modelo ? e.modelos[id].model.find(m => m.model_id === modelo) : e.itens[id], sn = "270101TESTE" + ++n, t = Math.floor(Date.now() / 1000); alvo.stock_info_v2.seller_stock[0].stock -= qtd;
      e.pedidos[sn] = {order_sn: sn, order_status: status, create_time: t, update_time: t, fulfillment_flag: fbs ? "fulfilled_by_shopee" : "fulfilled_by_local_seller", item_list: [{item_id: id, item_name: e.itens[id].item_name, item_sku: e.itens[id].item_sku, model_id: modelo, model_sku: "", model_name: "", model_quantity_purchased: qtd}]};
      if (!mudo) await avisar({data: {ordersn: sn, status, update_time: t}, shop_id: e.loja, code: 3, timestamp: t}); return sn;
    },
    async mudar(sn, campos) { Object.assign(e.pedidos[sn], campos, {update_time: Math.max(e.pedidos[sn].update_time + 1, Math.floor(Date.now() / 1000))}); await avisar({data: {ordersn: sn, status: campos.order_status}, shop_id: e.loja, code: 3, timestamp: 1}); },
  };
}
