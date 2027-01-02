# Prova de esforço do visual: nome enorme, código comprido, saldo e valor altos, número negativo. Uso: python3 testes/fotos_esforco.py
import pathlib, asyncio
from playwright.async_api import async_playwright
RAIZ = pathlib.Path(__file__).resolve().parent.parent; ALVO = "file://" + str(RAIZ / "saida/teste/index.html")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome, w, alt in [("cel", 390, 844), ("estreito", 340, 700), ("tablet", 768, 1024), ("meio", 980, 800), ("meio2", 1120, 800), ("limite", 1279, 800), ("largo", 1280, 800), ("mesa", 1360, 860)]:
            c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=2 if w < 500 else 1, locale="pt-BR", timezone_id="America/Sao_Paulo"); pg = await c.new_page(); pg.set_default_timeout(7000); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:300]))
            async def foto(n):
                await pg.wait_for_timeout(350)
                r = await pg.evaluate("""() => { const w = innerWidth, l = []; for (const x of document.querySelectorAll('body *')) { const r = x.getBoundingClientRect(); if (r.width && r.right > w + 1 && !x.closest('.escolhas, .vitrine, svg, details:not([open])') && getComputedStyle(x).position !== 'fixed') l.push(x.tagName + '.' + (x.className.baseVal ?? x.className) + ' ' + Math.round(r.right)); if (x.scrollWidth > x.clientWidth + 1 && x.clientWidth && getComputedStyle(x).overflowX === 'visible' && !x.closest('svg, .escolhas, details:not([open]), .com-selo, .lig, .mosaico') && getComputedStyle(x).display !== 'inline') l.push('VAZA ' + x.tagName + '.' + x.className + ' ' + x.scrollWidth + '>' + x.clientWidth); } return [document.documentElement.scrollWidth, l.slice(0, 5)]; }""")
                if r[0] > w or r[1]: print(nome, n, r)
                await pg.screenshot(path=f"/tmp/n_z{nome}_{n}.png")
            await pg.goto(ALVO); await pg.wait_for_selector(".abertura", timeout=15000)
            await pg.click('.abas [data-aba="produtos"]')
            for n, sku, saldo, custo in [("Conjunto de potes herméticos de vidro borossilicato com tampa de quatro travas, vedação em silicone e marcador de validade, para geladeira, freezer, micro-ondas e forno, 12 peças", "POTE-VIDRO-BOROSSILICATO-CONJUNTO-12-PECAS-COM-TAMPA-TRAVA", "98765", "129,90"), ("Supercalifragilisticoexpialidocioso" * 3, "X", "3", "1")]:
                await pg.click('[data-a="novo-produto"]'); await pg.fill('[name="nome"]', n); await pg.fill('[name="sku"]', sku); await pg.fill('[name="saldo_inicial"]', saldo); await pg.fill('[name="custo"]', custo); await pg.fill('[name="minimo"]', "120000" if saldo == "98765" else "5"); await pg.fill('[name="local"]', "Galpão 2, corredor B, prateleira 14"); await pg.fill('[name="fornecedor"]', "Distribuidora Importadora de Utilidades Domésticas Ltda"); await pg.click("#folha footer .forte"); await pg.wait_for_timeout(500)
            await foto("produtos"); await pg.click('.item:has-text("borossilicato")'); await foto("folha"); await pg.evaluate("document.querySelector('#folha .rola').scrollTop = 9999"); await foto("folha2"); await pg.click('#folha [data-a="mover-este"][data-tipo="entrada"]'); await foto("mover"); await pg.fill("#q-mov", "super"); await foto("sug")
            for aba in ["inicio", "canais", "comprar"]: await pg.click(f'.abas [data-aba="{aba}"]'); await foto(aba)
            print(nome, "erros", erros[:3]); await c.close()
        await b.close()
asyncio.run(main())
