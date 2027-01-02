# A página ligada ao servidor: criar o código, entrar, ligar as lojas, vender, ver o número mudar sozinho.
import asyncio, json, re, urllib.request
from playwright.async_api import async_playwright
P = "http://127.0.0.1:8795"
passou, falhou = [], []
def ok(nome, cond, extra=""): (passou if cond else falhou).append(f"{nome} | {extra}")
def pega(c): return json.loads(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(P + c, timeout=20).read())
async def main():
    apps = pega("/apps")
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--no-proxy-server"])
        ctx = lambda: b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, locale="pt-BR", timezone_id="America/Sao_Paulo", has_touch=True)
        c = await ctx(); pg = await c.new_page(); pg.set_default_timeout(9000); erros = []
        pg.on("console", lambda m: erros.append(m.text) if m.type == "error" else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)))
        txt = lambda s: pg.inner_text(s); foto = lambda n: pg.screenshot(path=f"/tmp/serv_{n}.png")
        await pg.goto(P + "/"); await pg.wait_for_selector("#entrada"); await foto("criar"); ok("oferece criar o código", "Crie o código" in await txt(".porta h2"))
        await pg.fill("#f-nome", "Marcos"); await pg.fill("#f-codigo", "curto"); await pg.click("#entrada .forte"); await pg.wait_for_selector("#erro-entrada:not([hidden])"); ok("código curto", "8 caracteres" in await txt("#erro-entrada"))
        await pg.fill("#f-codigo", "pote-azul-9912"); await pg.click("#entrada .forte"); await pg.wait_for_selector(".vazio"); await foto("vazio"); ok("começo vazio", "Comece pelos produtos" in await txt("main"), await txt("main"))
        await pg.click('.vazio [data-a="colar"]'); await pg.fill("#f-planilha", "codigo;nome;quantidade;custo\nPOTE-1L;Pote hermético 1 L;20;11,90\nGARRAFA;Garrafa térmica 750 ml;8;32,50"); await pg.click('#folha footer .forte'); await pg.click('[data-a="importar"]'); await pg.wait_for_function("document.querySelector('#folha').innerText.includes('Produtos novos')"); ok("importou 2", re.search(r"Produtos novos\s*2", await txt("#folha")) is not None, await txt("#folha")); await pg.click('#folha footer .forte')
        # ligar o Mercado Livre, primeiro com a chave errada
        await pg.click('.abas [data-aba="canais"]'); await pg.click('.escolher [data-canal="ml"]'); await foto("passo_ml"); ok("mostra o endereço de retorno", "/estoque/ml/retorno" in await txt("#folha"))
        await pg.fill("#f-app_id", apps["ml"]["id"]); await pg.fill("#f-app_secret", "errada-1234567890"); await pg.click('#folha footer .forte'); await pg.wait_for_url(re.compile("8795")); await pg.wait_for_selector("#toast.vivo"); ok("chave errada explicada", "chave secreta" in await txt("#toast"), await txt("#toast")); await foto("chave_errada"); ok("endereço limpo", await pg.evaluate("location.hash") == "#canais", await pg.evaluate("location.hash"))
        await pg.click('main [data-a="abrir-conta"]'); await pg.fill("#f-app_secret", apps["ml"]["secret"]); await pg.click('#folha footer .forte'); await pg.wait_for_function("document.querySelector('#toast')?.innerText.includes('está ligada')", timeout=12000); ok("ML ligado", True); await pg.wait_for_function("document.querySelector('main').innerText.includes('observando') && document.querySelector('main').innerText.includes('Anúncios sem produto')", timeout=12000); await foto("ml_ligado")
        # Shopee
        await pg.click('[data-a="nova-conta"]'); await pg.click('#folha [data-canal="shopee"]'); await pg.fill("#f-app_id", str(apps["sh"]["id"])); await pg.fill("#f-app_secret", apps["sh"]["secret"]); await pg.click('#folha footer .forte'); await pg.wait_for_function("document.querySelector('#toast')?.innerText.includes('está ligada')", timeout=12000); await pg.wait_for_function("document.querySelectorAll('.painel.info').length === 2", timeout=12000); ok("Shopee ligada", True)
        # ligar o anúncio sem código e criar produto do outro
        await pg.click('#soltos li:has-text("Garrafa") [data-a="ligar"]'); await pg.click('.sugestoes button:has-text("Garrafa")'); await pg.wait_for_function("!document.querySelector('#soltos')?.innerText.includes('Garrafa')")
        await pg.click('#soltos li:has-text("Lumin") [data-a="ligar"]'); await pg.click('[data-a="virar-um"]'); await pg.wait_for_function("!document.querySelector('#soltos')"); ok("anúncios ligados", True)
        # nada muda até ligar o envio
        q = pega("/quanto?ml=MLB1&sh=501"); ok("observando não muda", q == {"ml": 3, "sh": 1}, q)
        for i in range(2):
            await pg.click('main [data-a="previa"]'); await pg.wait_for_selector('[data-a="ativar"]'); 
            if i == 0: await foto("previa")
            await pg.click('[data-a="ativar"]'); await pg.wait_for_function(f"document.querySelectorAll('.painel.ok').length === {i + 1}", timeout=12000)
        await pg.wait_for_timeout(1500); q = pega("/quanto?ml=MLB1&sh=501"); ok("20 nos dois sites", q == {"ml": 20, "sh": 20}, q)
        # venda no ML aparece sozinha na tela
        await pg.click('.abas [data-aba="produtos"]'); await pg.wait_for_timeout(300); pega("/vender?site=ml&id=MLB1&qtd=2"); await pg.wait_for_function("document.querySelector('#quadro').innerText.includes('18')", timeout=22000); q = pega("/quanto?ml=MLB1&sh=501"); ok("venda baixou nos dois", q == {"ml": 18, "sh": 18}, q); await foto("vendeu")
        # dois aparelhos ao mesmo tempo, código errado e troca de código
        c2 = await ctx(); p2 = await c2.new_page(); p2.set_default_timeout(9000); await p2.goto(P + "/"); await p2.wait_for_selector("#entrada"); ok("segundo aparelho só entra", (await p2.inner_text(".porta h2")) == "Entrar"); await p2.fill("#f-nome", "Ajudante"); await p2.fill("#f-codigo", "errado-errado"); await p2.click("#entrada .forte"); await p2.wait_for_selector("#erro-entrada:not([hidden])"); ok("código errado", "Código errado" in await p2.inner_text("#erro-entrada")); await p2.fill("#f-codigo", "pote-azul-9912"); await p2.click("#entrada .forte"); await p2.wait_for_selector(".abas")
        await p2.click('.abas [data-aba="produtos"]'); await p2.click('.item:has-text("Pote")'); await p2.click('#folha [data-a="mover-este"][data-tipo="saida"]'); await p2.click('[data-a="mov-confirmar"]'); await p2.wait_for_function("document.querySelector('#toast')?.innerText.includes('Saída')"); await pg.wait_for_function("document.querySelector('#quadro').innerText.includes('17')", timeout=22000); ok("um aparelho vê o que o outro fez", True)
        await pg.click('.abas [data-aba="inicio"]'); t = await txt("main"); ok("diz quem fez", "por Ajudante" in t, t[-500:]); await foto("inicio")
        await pg.click('[data-a="ajustes"]'); await pg.wait_for_function("document.querySelector('#folha').innerText.includes('Ajudante')"); await foto("ajustes"); await pg.click('[data-a="trocar-codigo"]'); await pg.fill("#f-atual", "pote-azul-9912"); await pg.fill("#f-novo", "garrafa-verde-77"); await pg.click('#folha footer .forte'); await pg.wait_for_function("document.querySelector('#toast')?.innerText.includes('Código trocado')")
        await p2.click('.abas [data-aba="movimentar"]'); await p2.wait_for_selector("#entrada", timeout=25000); ok("o outro aparelho saiu", "precisa entrar de novo" in await p2.inner_text("main")); await p2.screenshot(path="/tmp/serv_saiu.png")
        await pg.reload(); await pg.wait_for_selector(".numeros"); ok("continua dentro ao recarregar", True)
        # modo de teste ao lado do de verdade
        await p2.click("#so-testar"); await p2.wait_for_selector(".pendencias"); ok("dá para testar sem entrar", "Modo de teste" in await p2.inner_text("body")); await p2.click('[data-a="sair-teste"]'); await p2.wait_for_selector("#entrada")
        await pg.click('[data-a="ajustes"]'); await pg.click('[data-a="sair"]'); await pg.wait_for_selector("#entrada"); ok("saiu", True)
        await c.set_offline(True); await pg.fill("#f-nome", "Marcos"); await pg.fill("#f-codigo", "garrafa-verde-77"); await pg.click("#entrada .forte"); await pg.wait_for_selector("#erro-entrada:not([hidden])"); ok("sem internet explica", "Sem conexão" in await txt("#erro-entrada"), await txt("#erro-entrada"))
        serios = [e for e in erros if "Failed to load resource" not in e]; ok("sem erro no console", not serios, serios[:4]); await b.close()
async def tudo():
    try: await main()
    except Exception as e: falhou.append("PAROU: " + str(e)[:700])
    print(f"{len(passou)} ok, {len(falhou)} falhas"); [print("FALHOU:", x[:700]) for x in falhou]; print("passou:", "; ".join(x.split(" | ")[0] for x in passou))
asyncio.run(tudo())
