# Fotos das folhas, dos formulários, dos vazios e da tela de entrada. Uso: python3 testes/fotos_folhas.py [cel|mesa|escuro|estreito ...]
import pathlib, sys, asyncio, json
from playwright.async_api import async_playwright
RAIZ = pathlib.Path(__file__).resolve().parent.parent
ALVO = "file://" + str(RAIZ / "saida/teste/index.html"); SITE = (RAIZ / "index.html").read_text(encoding="utf-8")
T = {"cel": (390, 844, "light", 2), "mesa": (1360, 860, "light", 1), "escuro": (390, 844, "dark", 2), "estreito": (340, 700, "light", 2)}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome in (sys.argv[1:] or list(T)):
            w, alt, tema, esc = T[nome]; c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=esc, color_scheme=tema, locale="pt-BR", timezone_id="America/Sao_Paulo"); pg = await c.new_page(); pg.set_default_timeout(6000); erros = []
            pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)[:300]))
            async def foto(n, folha=False):
                await pg.wait_for_timeout(330)
                r = await pg.evaluate("""() => { const w = innerWidth, l = []; for (const x of document.querySelectorAll('body *')) { const r = x.getBoundingClientRect(); if (r.width && r.right > w + 1 && !x.closest('.escolhas, .vitrine, svg, details:not([open])') && getComputedStyle(x).position !== 'fixed') l.push(x.tagName + '.' + (x.className.baseVal ?? x.className) + ' ' + Math.round(r.right)); } return [document.documentElement.scrollWidth, l.slice(0, 3)]; }""")
                if r[0] > w or r[1]: print(nome, n, "ESTOURA", r)
                await pg.screenshot(path=f"/tmp/n_{nome}_{n}.png")
            fecha = lambda: pg.click('#folha header [data-a="fechar"]')
            async def aba(k): await pg.click(f'.abas [data-aba="{k}"]'); await pg.wait_for_timeout(120)
            await pg.goto(ALVO); await pg.wait_for_selector(".abertura", timeout=15000)
            passos = []
            async def passo(t, f):
                try: await f()
                except Exception as e: print(nome, "FALHOU", t, str(e).split("\n")[0][:200]); await pg.evaluate("document.querySelector('#folha')?.close?.()")
            async def mov():
                await aba("movimentar"); await pg.click('[data-a="mov-tipo"][data-tipo="entrada"]'); await pg.fill("#q-mov", "pote"); await foto("m_busca"); await pg.click('.sugestoes button >> nth=0'); await pg.fill("#q-mov", "lumin"); await pg.click('.sugestoes button >> nth=0'); await foto("m_entrada")
                await pg.click('[data-a="mov-tipo"][data-tipo="saida"]'); await foto("m_saida"); await pg.click('[data-a="mov-tipo"][data-tipo="contagem"]'); await foto("m_contagem")
            await passo("movimentar", mov)
            async def lojas():
                await aba("canais"); await pg.evaluate("window.scrollTo(0, 9999)"); await foto("l_soltos"); await pg.click('#soltos [data-a="ligar"] >> nth=0'); await foto("l_ligar"); await fecha()
                await pg.click('[data-a="abrir-conta"] >> nth=0'); await foto("l_conta"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 9999"); await foto("l_conta2"); await fecha()
                await pg.click('[data-a="nova-conta"]'); await foto("l_escolher"); await pg.click('#folha [data-canal="ml"]'); await foto("l_passos"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 9999"); await foto("l_passos2"); await fecha()
            await passo("lojas", lojas)
            async def prods():
                await aba("produtos"); await pg.click('[data-a="novo-produto"]'); await foto("p_novo"); await pg.click('#folha [data-a="tipo-novo"] >> nth=1'); await foto("p_kitnovo"); await fecha()
                await pg.click('[data-a="colar"]'); await foto("p_colar"); await pg.fill("#folha textarea", "sku;nome;saldo;custo\nABA-1;Abajur de cristal;12;39,90\nGAR-750;Garrafa térmica 750 ml;30;33\nXIC-2;Xícara de porcelana, par;8;21,5"); await pg.click('#folha footer .forte'); await foto("p_previa"); await fecha()
                await pg.click('.item:has-text("Kit 4 potes")'); await foto("p_kit"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 9999"); await foto("p_kit2"); await pg.click('#folha [data-a="editar"]'); await foto("p_kitedita"); await fecha()
                await pg.click('.item:has-text("Garrafa")'); await pg.click('#folha [data-a="contar"]'); await foto("p_contar"); await fecha()
                await pg.fill("#q-produtos", "zzz"); await foto("p_nada"); await pg.fill("#q-produtos", "")
            await passo("produtos", prods)
            async def outros():
                await aba("inicio"); await pg.click('.pendencias [data-a="devolucoes"]'); await foto("o_devolucoes"); await fecha(); await pg.click('[data-a="ajustes"]:visible'); await foto("o_ajustes"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 9999"); await foto("o_ajustes2"); await fecha()
                await pg.click(".tabela summary"); await foto("o_tabela"); await pg.click(".tabela summary"); await pg.hover('.alvo >> nth=20') if w > 900 else await pg.tap('.alvo >> nth=20') if False else await pg.click('.alvo >> nth=20'); await foto("o_balao")
                await aba("comprar"); await pg.evaluate("window.scrollTo(0, 9999)"); await foto("o_comprar2")
            await passo("outros", outros)
            await c.close()
            # entrada e vazios, com o servidor de faz de conta
            for caso, sit in [("entrar", {"tem_codigo": True, "pode_criar": False}), ("criar", {"tem_codigo": False, "pode_criar": True}), ("falta", {"tem_codigo": False, "pode_criar": False})]:
                c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=esc, color_scheme=tema, locale="pt-BR", timezone_id="America/Sao_Paulo"); pg = await c.new_page(); pg.set_default_timeout(6000); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)[:300]))
                async def rota(r):
                    if r.request.method == "POST": return await r.fulfill(status=200, content_type="application/json", headers={"access-control-allow-origin": "*"}, body=json.dumps({"dados": sit}))
                    if r.request.method == "OPTIONS": return await r.fulfill(status=204, headers={"access-control-allow-origin": "*", "access-control-allow-headers": "*"})
                    if r.request.url.startswith("http://loja.teste/"): return await r.fulfill(status=200, content_type="text/html; charset=utf-8", body=SITE)
                    await r.abort()
                await pg.route("**/*", rota); await pg.goto("http://loja.teste/"); await pg.wait_for_selector(".porta"); await pg.wait_for_timeout(300); await pg.screenshot(path=f"/tmp/n_{nome}_e_{caso}.png"); await c.close()
            print(nome, "erros", erros[:5])
        await b.close()
asyncio.run(main())
