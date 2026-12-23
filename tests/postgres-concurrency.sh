#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL é obrigatório}"

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/postgres-concurrency-setup.sql

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v request_key=44444444-4444-4444-8444-444444444444 \
  -f tests/postgres-concurrency-sale.sql >"$tmpdir/sale-a.log" 2>&1 &
pid_a=$!

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 \
  -v request_key=55555555-5555-4555-8555-555555555555 \
  -f tests/postgres-concurrency-sale.sql >"$tmpdir/sale-b.log" 2>&1 &
pid_b=$!

status_a=0
status_b=0
wait "$pid_a" || status_a=$?
wait "$pid_b" || status_b=$?

if ! { [[ $status_a -eq 0 && $status_b -ne 0 ]] || [[ $status_a -ne 0 && $status_b -eq 0 ]]; }; then
  cat "$tmpdir/sale-a.log"
  cat "$tmpdir/sale-b.log"
  echo "Esperava exactamente uma venda concorrente aceite e outra rejeitada."
  exit 1
fi

result="$(psql "$DATABASE_URL" -At -v ON_ERROR_STOP=1 -c "
select
  (select count(distinct s.id)
   from public.sales s
   join public.sale_items si on si.sale_id=s.id
   where si.product_id='33333333-3333-4333-8333-333333333333') = 1
  and
  (select count(*) from public.stock_movements
   where product_id='33333333-3333-4333-8333-333333333333'
     and movement_type='sale_out') = 1
  and
  (select coalesce(sum(case
     when movement_type in ('purchase_in','adjustment_in','return_in') then quantity
     when movement_type in ('sale_out','adjustment_out') then -quantity
     else 0 end),0)
   from public.stock_movements
   where product_id='33333333-3333-4333-8333-333333333333'
     and warehouse_id='9857dded-fe82-469c-b52b-b872c864cdc6') = 0
")"

if [[ "$result" != "t" ]]; then
  echo "Resultado concorrente inesperado: $result (esperado verdadeiro)"
  exit 1
fi

echo "POSTGRES CONCURRENCY TEST: OK (uma venda aceite, uma rejeitada, stock zero)"
