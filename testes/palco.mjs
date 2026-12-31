// Sobe tudo aqui dentro (servidor de verdade, banco, ML e Shopee de mentira e a página) para testar a tela ligada ao servidor.
import {spawn} from "node:child_process"; import http from "node:http"; import {readFileSync} from "node:fs"; import postgres from "postgres";
import {opcoesPostgres} from "../servidor/banco.js"; import {criarFalsoML, criarFalsaShopee} from "./falsos.mjs";
const PG = "postgres://postgres@127.0.0.1:5499/postgres", BASE = "http://127.0.0.1:8787/functions/v1/estoque", sql = postgres(PG, {...opcoesPostgres, onnotice() {}});
await sql.unsafe(`truncate estoque.registro, estoque.movimentos, estoque.pedidos, estoque.anuncios, estoque.kit_itens, estoque.contas, estoque.produtos, estoque.aparelhos, estoque.tentativas restart identity cascade;
  update estoque.ajustes set reserva_padrao = 0, dias_compra = 30, codigo_hash = null, abrir_ate = now() + interval '1 hour', endereco_tela = 'http://127.0.0.1:8795/' where id = 1`);
const avisar = canal => async corpo => { await fetch(`${BASE}/${canal}/aviso`, {method: "POST", body: JSON.stringify(corpo)}); };
const ml = await criarFalsoML({porta: 8791, redirect: `${BASE}/ml/retorno`, avisar: avisar("ml")}), sh = await criarFalsaShopee({porta: 8792, redirect: `${BASE}/shopee/retorno`, avisar: avisar("shopee")});
ml.item("MLB1", {title: "Pote hermético 1 L", sku: "pote-1l", available_quantity: 3}); ml.item("MLB3", {title: "Garrafa térmica 750 ml inox", available_quantity: 5}); ml.item("MLB9", {title: "Luminária de mesa", available_quantity: 4});
sh.item(501, {sku: "POTE-1L", qtd: 1}); sh.item(503, {sku: "GARRAFA", qtd: 2});
const deno = spawn("node_modules/.bin/deno", ["run", "-A", process.env.FUNCAO || "saida/funcao/index.ts"], {stdio: "inherit", env: {...process.env, SUPABASE_DB_URL: PG, ESTOQUE_BASE: BASE, PORTA: "8787", ML_API: "http://127.0.0.1:8791", ML_LOGIN: "http://127.0.0.1:8791", SHOPEE_API: "http://127.0.0.1:8792", SHOPEE_LOGIN: "http://127.0.0.1:8792", NO_COLOR: "1", DENO_NO_UPDATE_CHECK: "1"}});
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), q = u.searchParams, manda = o => { res.writeHead(200, {"content-type": "application/json"}); res.end(JSON.stringify(o)); };
  try {
    if (u.pathname === "/") { res.writeHead(200, {"content-type": "text/html; charset=utf-8"}); return res.end(readFileSync("saida/local/index.html")); }
    if (u.pathname === "/apps") return manda({ml: ml.app, sh: sh.app});
    if (u.pathname === "/vender") return manda(q.get("site") === "ml" ? await ml.vender(q.get("id"), Number(q.get("qtd"))) : await sh.vender(Number(q.get("id")), Number(q.get("qtd"))));
    if (u.pathname === "/quanto") return manda({ml: ml.estado.itens[q.get("ml")]?.available_quantity, sh: sh.qtd(Number(q.get("sh")))});
    res.writeHead(404); res.end();
  } catch (e) { res.writeHead(500); res.end(String(e)); }
}).listen(8795, "127.0.0.1", () => console.log("palco no ar"));
const sair = () => { deno.kill(); process.exit(); }; process.on("SIGTERM", sair); process.on("SIGINT", sair); setTimeout(sair, 280_000);
