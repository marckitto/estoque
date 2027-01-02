// Junta fonte/ em uma página só. Uso: node montar.mjs
import {build} from "esbuild";
import {readFileSync, writeFileSync, mkdirSync} from "node:fs";
const SERVIDOR = process.env.SERVIDOR || "https://xswovkooymcarbmhjrhr.supabase.co/functions/v1/estoque";
const versao = process.env.VERSAO || new Intl.DateTimeFormat("sv-SE", {timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short"}).format(new Date()).replace(/[-: ]/g, "").slice(2);
const css = readFileSync("fonte/tela.css", "utf8").replace("__LETRA__", readFileSync("fonte/letra/archivo-estoque.woff2").toString("base64")), pagina = readFileSync("fonte/pagina.html", "utf8");
const cabecaSite = '<link rel="manifest" href="manifest.webmanifest">\n<link rel="icon" href="icone.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="icone-192.png">';
async function montar(soTeste, cabeca) {
  const r = await build({entryPoints: ["fonte/tela.js"], bundle: true, write: false, format: "iife", target: "es2022", charset: "utf8", legalComments: "none",
    define: {__SERVIDOR__: JSON.stringify(SERVIDOR), __SO_TESTE__: String(soTeste), __VERSAO__: JSON.stringify(versao)}});
  const js = r.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
  return pagina.replace("<!--CABECA-->", () => cabeca).replace("/*CSS*/", () => css).replace("/*JS*/", () => js);
}
const SITE = process.env.SAIDA || "."; mkdirSync(SITE, {recursive: true}); mkdirSync("saida/teste", {recursive: true});
const teste = await montar(true, "");
writeFileSync(SITE + "/index.html", await montar(false, cabecaSite)); writeFileSync("saida/teste/index.html", teste);
console.log("versão", versao, "| página", Math.round(teste.length / 1024), "KB");
