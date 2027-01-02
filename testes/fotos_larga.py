# Telas largas, com lojas ligadas e sem loja nenhuma (só vendas fora dos sites). Uso: python3 testes/fotos_larga.py
import pathlib, asyncio, sys
from playwright.async_api import async_playwright
ALVO = "file://" + str(pathlib.Path(__file__).resolve().parent.parent / "saida/teste/index.html")
SEM_LOJA = """() => { const k = Object.keys(localStorage).find(x => x.startsWith('estoque-central-teste')), v = JSON.parse(localStorage.getItem(k)), t = v.banco.tabelas;
  for (const n of Object.keys(t)) if (!['ajustes', 'produtos', 'movimentos', 'kit_itens'].includes(n) && Array.isArray(t[n])) t[n] = [];
  t.movimentos = t.movimentos.filter(m => ['inicial', 'venda', 'entrada', 'saida', 'contagem'].includes(m.tipo)).map(m => m.conta_id || m.pedido_id || m.tipo === 'venda' ? {...m, tipo: 'saida', motivo: 'Venda fora dos sites', conta_id: null, pedido_id: null, por: 'Dados de teste'} : m);
  localStorage.setItem(k, JSON.stringify(v)); return t.movimentos.length; }"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        for nome, w, alt, sem in [("full", 1909, 957, False), ("dele", 1909, 957, True), ("x1500", 1500, 800, False), ("x1536", 1536, 730, False), ("x1499", 1499, 800, False), ("x2560", 2560, 1300, False)]:
            if sys.argv[1:] and nome not in sys.argv[1:]: continue
            c = await b.new_context(viewport={"width": w, "height": alt}, locale="pt-BR", timezone_id="America/Sao_Paulo"); pg = await c.new_page(); pg.set_default_timeout(7000); erros = []; pg.on("pageerror", lambda e: erros.append(str(e)[:300])); pg.on("console", lambda m: erros.append(m.text[:200]) if m.type == "error" else None)
            await pg.goto(ALVO); await pg.wait_for_selector(".abertura", timeout=15000); await pg.wait_for_timeout(600)
            if sem: await pg.evaluate(SEM_LOJA); await pg.reload(); await pg.wait_for_selector(".abertura", timeout=15000)
            await pg.wait_for_timeout(1300)
            async def foto(n):
                await pg.wait_for_timeout(300)
                r = await pg.evaluate("""() => { const w = innerWidth, l = []; for (const x of document.querySelectorAll('body *')) { const r = x.getBoundingClientRect(); if (r.width && r.right > w + 1 && !x.closest('svg, details:not([open])') && getComputedStyle(x).position !== 'fixed') l.push(x.tagName + '.' + (x.className.baseVal ?? x.className) + ' ' + Math.round(r.right)); } const m = document.querySelector('main'), c = [...m.children].map(x => x.getBoundingClientRect()).filter(r => r.width), e = Math.min(...c.map(r => r.left)), d = Math.max(...c.map(r => r.right)), lado = document.querySelector('.lado').getBoundingClientRect().right; return [document.documentElement.scrollWidth, l.slice(0, 3), 'folga esq ' + Math.round(e - lado), 'dir ' + Math.round(document.documentElement.clientWidth - d)]; }""")
                print(nome, n, r[2], r[3], "ESTOURA" if r[0] > w or r[1] else "", r[1]); await pg.screenshot(path=f"/tmp/n_g_{nome}_{n}.png")
            await foto("inicio")
            for aba in ["produtos", "movimentar", "canais", "comprar"]: await pg.click(f'.abas [data-aba="{aba}"]'); await foto(aba)
            print(nome, "erros", erros[:3]); await c.close()
        await b.close()
asyncio.run(main())
