# Estoque Central

Um estoque só para quem vende no Mercado Livre e na Shopee. Vendeu em um site, a quantidade baixa aqui e nos anúncios do outro.

A página é o `index.html`. O servidor é a função `estoque` no Supabase, com tabelas próprias no esquema `estoque`.

## Como funciona

- O número que vale é o daqui. Cada mudança vira um movimento (venda, entrada, saída, contagem) e nenhum movimento é apagado.
- Os sites avisam cada venda. De 5 em 5 minutos uma conferência pega o que algum aviso perdido deixou para trás.
- Loja nova começa **só observando**: lê anúncios e vendas, sem mudar nada. O envio só liga depois que você vê o que mudaria.
- Se muitos anúncios fossem a zero de uma vez, o envio para e espera confirmação.
- Mercadoria no Full aparece, mas quem controla é o Mercado Livre.
- Nenhum dado de comprador é guardado.

## Pastas

| Pasta | O que tem |
| --- | --- |
| `fonte/` | regras do estoque (`motor.js`), ligações com os sites (`canal_*.js`), sincronia, ações e a tela |
| `servidor/` | entrada da função, banco e tabelas |
| `testes/` | testes das regras, do banco e do caminho inteiro com sites de mentira |

## Mudar e conferir

```
npm install
node montar.mjs            # junta a página em index.html
testes/rodar.sh            # testa as regras, o banco e o caminho inteiro
node montar-funcao.mjs     # junta o servidor
```

Os testes de banco pedem um Postgres local na porta 5499.

## Letra e ícones

Letra [Archivo](https://github.com/Omnibus-Type/Archivo), licença SIL OFL 1.1 (`fonte/letra/OFL.txt`), só com os sinais que a página usa. Ícones [Lucide](https://lucide.dev), licença ISC (`fonte/licenca-dos-icones.txt`). Os desenhos dos produtos são próprios (`fonte/figuras.js`) e dão lugar à foto do anúncio quando ela existe.

## Chaves

Nenhuma chave fica neste repositório. As do Mercado Livre e da Shopee são digitadas na ferramenta e guardadas só no banco.
