import {simular} from "./simulacao.mjs"; import {criarMemoria} from "../fonte/memoria.js";
for (const i of process.argv.slice(2).map(Number)) try { console.log(i, JSON.stringify(await simular({criarBanco: () => criarMemoria(), semente: i * 7919, paralelo: i % 4 !== 0}))); } catch (e) { console.log(i, "FALHOU", e.message.split("\n")[0], e.expected, e.actual); }
