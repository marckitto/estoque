import test from "node:test";
import {simular} from "./simulacao.mjs";
import {criarMemoria} from "../fonte/memoria.js";
const resumo = {rodadas: 0, vendas: 0, perdidos: 0, negativos: 0, paradas: 0};
for (let i = 1; i <= 40; i++) test(`simulação ${i}`, async () => {
  const r = await simular({criarBanco: () => criarMemoria(), semente: i * 7919, paralelo: i % 4 !== 0});
  resumo.rodadas++; resumo.vendas += r.vendas; resumo.perdidos += r.perdidos; resumo.negativos += r.negativos; resumo.paradas += r.paradas.length;
});
test.after(() => console.log("RESUMO", JSON.stringify(resumo)));
