import pathlib, sys, asyncio
from playwright.async_api import async_playwright
ALVO = sys.argv[1] if len(sys.argv) > 1 else str(pathlib.Path(__file__).resolve().parent.parent / "saida/teste/index.html")
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome, w, alt, tema, escala in [("cel", 390, 844, "light", 2), ("mesa", 1280, 860, "light", 1), ("escuro", 390, 844, "dark", 2)]:
            c = await b.new_context(viewport={"width": w, "height": alt}, device_scale_factor=escala, color_scheme=tema, locale="pt-BR", timezone_id="America/Sao_Paulo", has_touch=w < 500)
            pg = await c.new_page(); erros = []
            pg.on("console", lambda m: erros.append(m.text) if m.type in ("error", "warning") else None); pg.on("pageerror", lambda e: erros.append("PAGEERROR " + str(e)))
            await pg.goto("file://" + ALVO); await pg.wait_for_selector(".abas, .entrada-tela", timeout=15000); await pg.wait_for_timeout(500)
            for aba in ["inicio", "produtos", "movimentar", "canais", "comprar"]:
                await pg.click(f'.abas [data-aba="{aba}"]'); await pg.wait_for_timeout(200)
                larg = await pg.evaluate("document.documentElement.scrollWidth"); 
                if larg > w: print(nome, aba, "ESTOURA", larg)
                await pg.screenshot(path=f"/tmp/estoque_{nome}_{aba}.png", full_page=(aba in ("inicio",)))
            print(nome, "erros:", erros[:5])
            await c.close()
        await b.close()
asyncio.run(main())
