# Passeia pela ferramenta como uma pessoa faria, no celular, conferindo os números e tirando fotos.
import pathlib, asyncio, re, sys
from playwright.async_api import async_playwright
ALVO = "file://" + str(pathlib.Path(__file__).resolve().parent.parent / "saida/teste/index.html")
passou, falhou = [], []
def ok(nome, cond, extra=""): (passou if cond else falhou).append(f"{nome} {extra}"); 
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        c = await b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, color_scheme=(sys.argv[1] if len(sys.argv) > 1 else "light"), locale="pt-BR", timezone_id="America/Sao_Paulo", has_touch=True, permissions=["clipboard-read", "clipboard-write"])
        pg = await c.new_page(); erros = []
        pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)))
        foto = lambda n: pg.screenshot(path=f"/tmp/passeio_{n}.png")
        txt = lambda s: pg.inner_text(s)
        async def num(sel): return int(re.sub(r"\D", "", await pg.inner_text(sel)) or 0)
        await pg.goto(ALVO); await pg.wait_for_selector(".pendencias"); await pg.wait_for_timeout(300)
        titulo = await txt("h1"); ok("título do início", "vendidas em" in titulo and "7 dias" in titulo, titulo); ok("lista o que precisa de você", "Precisa de você" in await txt("main"))
        # venda simulada na Shopee
        await pg.click('[data-a="simular"]'); await pg.wait_for_selector("#v-an"); await foto("venda1")
        antes = await pg.evaluate("document.querySelector('#v-an').selectedOptions[0].textContent"); await pg.click('[data-a="vender"]'); await pg.wait_for_timeout(250); await foto("venda2")
        await pg.wait_for_selector('[data-a="cancelar-venda"]', timeout=8000); fluxo = await txt(".fluxo"); await foto("venda3"); nums = re.findall(r"(\d+) → (\d+)", fluxo); ok("venda baixou 1", nums and int(nums[0][0]) - int(nums[0][1]) == 1, fluxo.replace("\n", " | "))
        finais = [int(x) for x in re.findall(r"mostra\n.*?\n(\d+)", fluxo)]; ok("sites iguais ao estoque", len(finais) >= 1 and all(x == int(nums[0][1]) for x in finais), str(finais))
        await pg.click('[data-a="cancelar-venda"]'); await pg.wait_for_function("document.querySelector('.fluxo')?.innerText.includes('cancelou')", timeout=8000); fluxo2 = await txt(".fluxo"); n2 = re.findall(r"(\d+) → (\d+)", fluxo2); ok("cancelamento devolveu", n2 and int(n2[0][1]) == int(nums[0][0]), fluxo2.replace("\n", " | ")); await foto("venda4")
        await pg.click('#folha [data-a="fechar"]')
        # devolução a conferir
        await pg.click('[data-a="devolucoes"]'); await pg.wait_for_timeout(150); await foto("devolucao"); await pg.click('[data-a="voltou"]'); await pg.wait_for_timeout(1400); ok("devolução conferida", "Tudo conferido" in await txt("#folha")); await pg.click('#folha [data-a="fechar"]')
        # ligar anúncio solto
        await pg.click('[data-a="ir-soltos"]'); await pg.wait_for_timeout(200); await pg.click('#soltos [data-a="ligar"]'); await pg.wait_for_timeout(200); await foto("ligar"); sug = await txt(".sugestoes"); ok("sugere a garrafa primeiro", sug.strip().startswith("Garrafa"), sug[:40]); await pg.click(".sugestoes button"); await pg.wait_for_timeout(2500); ok("nenhum solto", await pg.query_selector("#soltos") is None)
        # produto
        await pg.click('.abas [data-aba="produtos"]'); await pg.fill("#q-produtos", "garrafa"); await pg.wait_for_timeout(150); ok("busca", await pg.evaluate("document.querySelectorAll('.item').length") == 1); await pg.click(".item"); await pg.wait_for_timeout(300); await foto("produto"); casa = await num("#folha .n [data-k]"); ok("3 anúncios próprios iguais", (await txt("#folha")).count("igual ao estoque") == 3, str((await txt("#folha")).count("igual ao estoque")))
        await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 700"); await pg.wait_for_timeout(100); await foto("produto2")
        # contar
        await pg.click('#folha [data-a="contar"]'); await pg.wait_for_timeout(200); await foto("contar"); await pg.fill('[name="contado"]', ""); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(150); ok("contagem vazia avisa", "Digite quantas" in await txt("#folha")); separar = re.search(r"mais\s+(\d+)", await txt("#folha .rola")); sep = int(separar.group(1)) if separar else 0
        await pg.fill('[name="contado"]', str(casa + sep - 1)); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(2600); ok("contagem corrigiu", await num("#folha .n [data-k]") == casa - 1, f"{casa} -> {await num('#folha .n [data-k]')} (sep {sep})"); await pg.click('#folha [data-a="fechar"]')
        # novo produto e kit
        await pg.fill("#q-produtos", ""); await pg.click('[data-a="novo-produto"]'); await pg.wait_for_timeout(200); await foto("novo"); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(200); ok("nome obrigatório", "Dê um nome" in await txt("#folha")); await foto("novo_erro")
        await pg.fill('[name="nome"]', 'Teste <b>"aspas"</b> & cia'); await pg.fill('[name="sku"]', "gar-750"); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(200); ok("código repetido", "já é do produto" in await txt("#folha")); await pg.fill('[name="sku"]', "xss-1"); await pg.fill('[name="saldo_inicial"]', "12"); await pg.fill('[name="custo"]', "3,50"); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(500)
        ok("nome aparece como texto", await pg.evaluate("document.querySelector('#quadro b') === null") and '<b>"aspas"</b> & cia' in await txt("#quadro"))
        await pg.click('[data-a="novo-produto"]'); await pg.click('[data-a="tipo-novo"][data-tipo="kit"]'); await pg.fill('[name="nome"]', "Kit presente"); await pg.select_option("#mais-parte", index=1); await pg.select_option("#mais-parte", index=2); await pg.click('#partes [data-d="1"]'); await foto("kit"); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(500); ok("kit criado", "Kit presente" in await txt("#quadro"))
        # movimentar
        await pg.click('.abas [data-aba="movimentar"]'); await foto("mov1"); await pg.fill("#q-mov", "pote"); await pg.wait_for_timeout(150); await foto("mov2"); await pg.click('#sug [data-a="mov-por"]'); await pg.fill("#q-mov", "luminaria"); await pg.click('#sug [data-a="mov-por"]'); await pg.click('.linhas-mov [data-a="passo"][data-d="1"]'); await pg.fill("#mov-motivo", "NF 55"); await foto("mov3"); ok("botão soma", "3 unidades" in await txt('[data-a="mov-confirmar"]'), await txt('[data-a="mov-confirmar"]')); await pg.click('[data-a="mov-confirmar"]'); await pg.wait_for_timeout(2200); ok("entrada lançada", "NF 55" in await txt("main"))
        await pg.click('[data-a="mov-tipo"][data-tipo="saida"]'); await pg.fill("#q-mov", "memoria"); await pg.click('#sug [data-a="mov-por"]'); await pg.click('[data-a="mov-confirmar"]'); await pg.wait_for_timeout(300); ok("saída sem saldo é barrada", "Só há 0" in await txt("#toast"), await txt("#toast")); await foto("mov4")
        await pg.click('[data-a="mov-tipo"][data-tipo="contagem"]'); await pg.wait_for_timeout(150); await foto("mov5"); await pg.fill('.linhas-mov input', "7"); await pg.click('[data-a="mov-confirmar"]'); await pg.wait_for_timeout(2600); ok("contagem em lista", "contou 7" in await txt("main"))
        # comprar, lojas, ajustes
        await pg.click('.abas [data-aba="comprar"]'); await pg.click('[data-a="dias"][data-n="60"]'); await foto("comprar"); await pg.click('[data-a="copiar-compra"]'); await pg.wait_for_timeout(200); ok("lista copiada", "un." in await pg.evaluate("navigator.clipboard.readText()"))
        await pg.click('.abas [data-aba="canais"]'); await pg.click('[data-a="nova-conta"]'); await pg.click('#folha [data-canal="ml"]'); await pg.wait_for_timeout(200); await foto("ligar_ml"); await pg.click('#folha header [data-a="fechar"]'); await pg.click('[data-a="nova-conta"]'); await pg.click('#folha [data-canal="shopee"]'); await pg.wait_for_timeout(200); await foto("ligar_shopee"); await pg.click('#folha header [data-a="fechar"]')
        await pg.click('.painel [data-a="abrir-conta"]'); await pg.click('#folha [data-a="pausar"]'); await pg.wait_for_timeout(500); ok("parou de enviar", "observando" in await txt("main")); await foto("observando"); await pg.click('[data-a="simular"]'); await pg.wait_for_timeout(150); await pg.click('[data-a="vender"]'); await pg.wait_for_selector('[data-a="cancelar-venda"]', timeout=8000); await pg.click('#folha header [data-a="fechar"]'); await pg.click('main [data-a="previa"]'); await pg.wait_for_timeout(300); await foto("previa"); await pg.click('#folha [data-a="ativar"]'); await pg.wait_for_timeout(3000); ok("religou", "observando" not in await txt("main"), await txt("#toast"))
        await pg.click('[data-a="ajustes"]'); await pg.wait_for_timeout(150); await foto("ajustes"); await pg.click('#folha [data-a="colar"]'); await pg.fill("#f-planilha", "código\tnome\tsaldo\tcusto\nPOTE-1L\tPote hermético 1 L\t50\t12,00\nNOVO-9\tCesto organizador\t1.200\t7,5\n\t\t\t\nRUIM\tLinha ruim\tabc\t1"); await pg.click('#folha footer .forte'); await pg.wait_for_timeout(200); await foto("colagem"); await pg.click('[data-a="importar"]'); await pg.wait_for_timeout(2500); t = await txt("#folha"); ok("planilha", "Linha ruim" in t and "número inteiro" in t, t.replace("\n", " | ")[:160]); await foto("importada"); await pg.click('#folha footer .forte'); await pg.click('.abas [data-aba="produtos"]'); await pg.fill("#q-produtos", "cesto"); await pg.wait_for_timeout(150); ok("1.200 virou 1200", "1.200" in await txt("#quadro"))
        # recarregar mantém; recomeçar limpa
        await pg.reload(); await pg.wait_for_selector(".abas"); await pg.wait_for_timeout(400); await pg.click('.abas [data-aba="produtos"]'); ok("recarregou e manteve", "Cesto organizador" in await txt("#quadro")); await pg.click('[data-a="ajustes"]'); await pg.click('[data-a="recomecar"]'); await pg.wait_for_timeout(150); await foto("pergunta"); await pg.click('#folha [data-r="1"]'); await pg.wait_for_timeout(900); await pg.click('.abas [data-aba="produtos"]'); ok("recomeçou", "Cesto organizador" not in await txt("#quadro"))
        ok("sem erro no console", not erros, str(erros[:4])); await b.close()
    print(f"{len(passou)} ok, {len(falhou)} falhas"); [print("FALHOU:", x[:400]) for x in falhou]
asyncio.run(main())
