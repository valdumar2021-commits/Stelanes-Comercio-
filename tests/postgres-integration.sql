\set ON_ERROR_STOP on
-- Testes de integração SQL em base PostgreSQL descartável.
-- O workflow cria esta base local no runner; não aponta para Supabase.
\ir postgres-fixture.sql
\ir ../docs/vendas-caixa-schema-review.sql

insert into public.warehouses(id) values ('9857dded-fe82-469c-b52b-b872c864cdc6');
insert into public.products(id,name,sku,sale_price,is_active)
values ('11111111-1111-4111-8111-111111111111','Produto de teste','TESTE-001',1000,true);
insert into public.stock_movements(product_id,warehouse_id,movement_type,quantity,reference)
values ('11111111-1111-4111-8111-111111111111','9857dded-fe82-469c-b52b-b872c864cdc6','purchase_in',10,'FIXTURE');

do $test$
declare
  v1 jsonb;
  v2 jsonb;
  v_sale uuid;
  v_before bigint;
  v_after bigint;
  v_stock numeric;
begin
  -- Venda normal: primeira chamada e repetição devolvem a mesma venda, sem stock duplo.
  v1 := public.create_store_sale(jsonb_build_object(
    'request_key','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'warehouse_id','9857dded-fe82-469c-b52b-b872c864cdc6',
    'amount_paid',500,'payment_method','dinheiro',
    'items',jsonb_build_array(jsonb_build_object('product_id','11111111-1111-4111-8111-111111111111','quantity',2))
  ));
  v2 := public.create_store_sale(jsonb_build_object(
    'request_key','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'warehouse_id','9857dded-fe82-469c-b52b-b872c864cdc6',
    'amount_paid',500,'payment_method','dinheiro',
    'items',jsonb_build_array(jsonb_build_object('product_id','11111111-1111-4111-8111-111111111111','quantity',2))
  ));
  if v1 <> v2 then raise exception 'Venda repetida não devolveu a resposta original'; end if;
  if (select count(*) from public.sales) <> 1 then raise exception 'Venda duplicada criada'; end if;
  if (select count(*) from public.stock_movements where movement_type='sale_out') <> 1 then raise exception 'Stock descontado mais de uma vez'; end if;
  if (select count(*) from public.cash_movements where movement_type='entrada') <> 1 then raise exception 'Recebimento inicial duplicado'; end if;
  v_sale := (v1->>'id')::uuid;

  -- Reutilizar a chave com payload diferente deve falhar.
  begin
    perform public.create_store_sale(jsonb_build_object(
      'request_key','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'warehouse_id','9857dded-fe82-469c-b52b-b872c864cdc6',
      'amount_paid',400,'payment_method','dinheiro',
      'items',jsonb_build_array(jsonb_build_object('product_id','11111111-1111-4111-8111-111111111111','quantity',2))
    ));
    raise exception 'A chave reutilizada com payload diferente foi aceite';
  exception when others then
    if sqlerrm = 'A chave reutilizada com payload diferente foi aceite' then raise; end if;
  end;

  -- Recebimento adicional: idempotente e sem ultrapassar total.
  v1 := public.record_sale_payment(jsonb_build_object(
    'request_key','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'sale_id',v_sale,'amount',500,'payment_method','transferencia'
  ));
  v2 := public.record_sale_payment(jsonb_build_object(
    'request_key','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'sale_id',v_sale,'amount',500,'payment_method','transferencia'
  ));
  if v1 <> v2 then raise exception 'Recebimento repetido não devolveu resposta original'; end if;
  if (select count(*) from public.cash_movements where sale_id=v_sale and movement_type='entrada') <> 2 then raise exception 'Recebimento adicional duplicado'; end if;

  -- Despesa: idempotência.
  v1 := public.create_cash_movement(jsonb_build_object(
    'request_key','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'movement_type','saida','category','Teste','amount',100,'payment_method','dinheiro'
  ));
  v2 := public.create_cash_movement(jsonb_build_object(
    'request_key','cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'movement_type','saida','category','Teste','amount',100,'payment_method','dinheiro'
  ));
  if v1 <> v2 then raise exception 'Despesa repetida não devolveu resposta original'; end if;
  if (select count(*) from public.cash_movements where movement_type='saida') <> 1 then raise exception 'Despesa duplicada criada'; end if;

  -- Venda histórica: não pode alterar stock; repetição não cria outra venda.
  select count(*) into v_before from public.stock_movements where movement_type='sale_out';
  v1 := public.create_historical_sale(jsonb_build_object(
    'request_key','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'sale_date','2026-10-30T12:00:00Z','received_amount',2000,
    'payment_method','dinheiro','items',jsonb_build_array(
      jsonb_build_object('name','Produto antigo','quantity',2,'unit_price',1000)
    )
  ));
  v2 := public.create_historical_sale(jsonb_build_object(
    'request_key','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    'sale_date','2026-10-30T12:00:00Z','received_amount',2000,
    'payment_method','dinheiro','items',jsonb_build_array(
      jsonb_build_object('name','Produto antigo','quantity',2,'unit_price',1000)
    )
  ));
  if v1 <> v2 then raise exception 'Venda histórica repetida não devolveu resposta original'; end if;
  select count(*) into v_after from public.stock_movements where movement_type='sale_out';
  if v_before <> v_after then raise exception 'Venda histórica alterou stock'; end if;
  if (select count(*) from public.sales where record_origin='historica') <> 1 then raise exception 'Venda histórica duplicada'; end if;

  select coalesce(sum(case when movement_type in ('purchase_in','adjustment_in','return_in') then quantity else -quantity end),0)
    into v_stock from public.stock_movements
    where product_id='11111111-1111-4111-8111-111111111111'
      and warehouse_id='9857dded-fe82-469c-b52b-b872c864cdc6';
  if v_stock <> 8 then raise exception 'Saldo de stock inesperado: %',v_stock; end if;
end;
$test$;

select 'POSTGRES INTEGRATION TESTS: OK' as resultado;
