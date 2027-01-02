# Fotos das telas no celular, no computador e no escuro. Uso: python3 testes/fotos.py [cel|mesa|escuro|tablet|estreito ...]
import pathlib, sys, asyncio
from playwright.async_api import async_playwright
ALVO = "file://" + str(pathlib.Path(__file__).resolve().parent.parent / "saida/teste/index.html")
T = {"cel": (390, 844, "light", 2), "mesa": (1360, 860, "light", 1), "escuro": (390, 844, "dark", 2), "mesaescura": (1360, 860, "dark", 1), "tablet": (768, 1024, "light", 1), "estreito": (340, 700, "light", 2)}
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome in (sys.argv[1:] or list(T)):
            w, alt, tema, esc = T[nome]; c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=esc, color_scheme=tema, locale="pt-BR", timezone_id="America/Sao_Paulo"); pg = await c.new_page(); erros = []
            pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)[:300]))
            await pg.goto(ALVO); await pg.wait_for_selector(".abertura", timeout=15000); await pg.wait_for_timeout(1400)
            async def foto(n, cheia=False):
                r = await pg.evaluate("""() => { const w = innerWidth, l = []; for (const x of document.querySelectorAll('body *')) { const r = x.getBoundingClientRect(); if (r.width && r.right > w + 1 && !x.closest('.escolhas, .vitrine, svg, details:not([open])') && getComputedStyle(x).position !== 'fixed') l.push(x.tagName + '.' + (x.className.baseVal ?? x.className) + ' ' + Math.round(r.right)); } return [document.documentElement.scrollWidth, l.slice(0, 3)]; }""")
                if r[0] > w or r[1]: print(nome, n, "ESTOURA", r)
                if cheia and w < 980: await pg.add_style_tag(content=".abas{position:absolute!important;display:none!important}")
                await pg.screenshot(path=f"/tmp/n_{nome}_{n}.png", full_page=cheia)
            await foto("inicio")
            for aba in ["produtos", "movimentar", "canais", "comprar"]: await pg.click(f'.abas [data-aba="{aba}"]'); await pg.wait_for_timeout(200); await foto(aba)
            await pg.click('.abas [data-aba="produtos"]'); await pg.click('.item[data-id] >> nth=1'); await pg.wait_for_timeout(500); await foto("folha"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 520"); await pg.wait_for_timeout(100); await foto("folha2"); await pg.click('#folha [data-a="editar"]'); await pg.wait_for_timeout(300); await foto("editar"); await pg.click('#folha header [data-a="fechar"]')
            await pg.click('[data-a="simular"]'); await pg.wait_for_timeout(350); await foto("venda1"); await pg.click('[data-a="vender"]'); await pg.wait_for_selector('[data-a="cancelar-venda"]'); await pg.wait_for_timeout(200); await foto("venda2"); await pg.click('#folha header [data-a="fechar"]')
            await pg.click('.abas [data-aba="inicio"]'); await pg.wait_for_timeout(200); await foto("inicio_todo", True)
            print(nome, "erros", erros[:4]); await c.close()
        await b.close()
asyncio.run(main())
