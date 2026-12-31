# Fotos do computador (com a folha aberta), do tamanho intermediário e do escuro.
import pathlib, asyncio
from playwright.async_api import async_playwright
ALVO = "file://" + str(pathlib.Path(__file__).resolve().parent.parent / "saida/teste/index.html")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome, w, alt, tema in [("mesa", 1280, 860, "light"), ("mesaescura", 1280, 860, "dark"), ("tablet", 740, 1000, "light"), ("estreito", 340, 700, "light"), ("escuro", 390, 844, "dark")]:
            c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=1 if w > 500 else 2, color_scheme=tema, locale="pt-BR", timezone_id="America/Sao_Paulo")
            pg = await c.new_page(); erros = []; pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)))
            await pg.goto(ALVO); await pg.wait_for_selector(".pendencias"); await pg.wait_for_timeout(300)
            async def mede(onde):
                r = await pg.evaluate("""() => { const w = innerWidth, l = []; for (const x of document.querySelectorAll('body *')) { const r = x.getBoundingClientRect(); if (r.width && r.right > w + 1 && !x.closest('.escolhas') && getComputedStyle(x).position !== 'fixed') l.push(x.tagName + '.' + x.className + ' ' + Math.round(r.right)); } return [document.documentElement.scrollWidth, l.slice(0, 4)]; }""")
                if r[0] > w or r[1]: print(nome, onde, "ESTOURA", r)
            await pg.screenshot(path=f"/tmp/g_{nome}_inicio.png", full_page=True); await mede("inicio")
            for aba in ["produtos", "movimentar", "canais", "comprar"]:
                await pg.click(f'.abas [data-aba="{aba}"]'); await pg.wait_for_timeout(150); await mede(aba); await pg.screenshot(path=f"/tmp/g_{nome}_{aba}.png")
            await pg.click('.abas [data-aba="produtos"]'); await pg.click('.item[data-id] >> nth=1'); await pg.wait_for_timeout(300); await mede("folha produto"); await pg.screenshot(path=f"/tmp/g_{nome}_folha.png"); await pg.click('#folha [data-a="editar"]'); await pg.wait_for_timeout(150); await mede("folha editar"); await pg.screenshot(path=f"/tmp/g_{nome}_editar.png"); await pg.click('#folha header [data-a="fechar"]')
            await pg.click('[data-a="simular"]'); await pg.wait_for_timeout(150); await pg.click('[data-a="vender"]'); await pg.wait_for_selector('[data-a="cancelar-venda"]'); await mede("folha venda"); await pg.screenshot(path=f"/tmp/g_{nome}_venda.png")
            print(nome, "erros", erros[:3]); await c.close()
        await b.close()
asyncio.run(main())
