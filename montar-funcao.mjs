// Junta o servidor em dois arquivos, para instalar no Supabase. Uso: node montar-funcao.mjs
import {build} from "esbuild"; import {readFileSync, copyFileSync} from "node:fs"; import {createHash} from "node:crypto";
await build({entryPoints: ["saida/funcao/index.ts"], bundle: true, format: "esm", target: "esnext", charset: "utf8", legalComments: "none", minify: true, external: ["npm:postgres@3.4.7", "./canal_comum.js"], outfile: "saida/pacote/index.ts",
  banner: {js: "// @ts-nocheck\n// Estoque Central, servidor. Arquivo gerado por montar-funcao.mjs: o código para ler e mudar está nas pastas fonte/ e servidor/ do projeto."}});
copyFileSync("saida/funcao/canal_comum.js", "saida/pacote/canal_comum.js");
for (const f of ["index.ts", "canal_comum.js"]) { const t = readFileSync("saida/pacote/" + f); console.log(f, t.length, "bytes", createHash("sha256").update(t).digest("hex")); }
