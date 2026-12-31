import {criarTeste} from "../fonte/exemplo.js";
import {disponivel, qtdDoAnuncio, recebeEnvio, incerto} from "../fonte/motor.js";
const t0 = Date.now(), e = await criarTeste({guardar: false}); console.log("montou em", Date.now() - t0, "ms");
const d = await e.pedir("tudo"), porId = new Map(d.produtos.map(p => [p.id, p]));
for (const p of d.produtos) { const disp = disponivel(p, porId, d.kit_itens, d.ajustes), v = d.vendas[p.id] || {d7: 0, d30: 0};
  console.log(p.sku.padEnd(10), String(p.saldo).padStart(4), "disp", String(disp).padStart(3), "min", p.minimo, "7d", v.d7, "30d", v.d30, d.anuncios.filter(a => a.produto_id === p.id).map(a => a.logistica === "full" ? `full ${a.qtd_full}` : `${d.contas.find(c => c.id === a.conta_id).canal} ${a.qtd_site}${recebeEnvio(a) && (qtdDoAnuncio(a, disp) !== a.qtd_site || incerto(a)) ? " !!" : ""}`).join(" | ")); }
console.log("sem produto", d.anuncios.filter(a => !a.produto_id).map(a => a.titulo), "a conferir", d.a_conferir.length, "a enviar", d.a_enviar, "contas", d.contas.map(c => [c.apelido, c.modo, c.erro]));
console.log("serie", d.serie.map(x => `${x.ml || 0}/${x.shopee || 0}/${x.fora || 0}`).join(" ")); console.log("tamanho do retrato", JSON.stringify(d).length);
