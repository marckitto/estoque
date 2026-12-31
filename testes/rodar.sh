#!/bin/bash
# Junta a função e roda os testes. Uso: testes/rodar.sh [motor|simulacao|banco|inteiro]
cd "$(dirname "$0")/.." || exit 1
cp fonte/{motor,sincronia,acoes,canal_comum,canal_ml,canal_shopee}.js servidor/{banco,servidor}.js servidor/index.ts saida/funcao/
node montar-funcao.mjs > /tmp/estoque_pacote.log 2>&1 || cat /tmp/estoque_pacote.log
for t in ${1:-motor simulacao banco inteiro}; do
  timeout 170 node --test --test-timeout=90000 "testes/$t.test.mjs" > "/tmp/estoque_$t.log" 2>&1
  echo "== $t: $(grep -cE '^ok' /tmp/estoque_$t.log) ok, $(grep -cE '^not ok' /tmp/estoque_$t.log) falhas"
  grep -E "^not ok|^  error:|RESUMO|LOG DO|em segundo plano" "/tmp/estoque_$t.log" | cut -c1-260 | head -20
done
