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

  -- Uma data histórica ausente deve ser rejeitada com erro de validação.
  begin
    perform public.create_historical_sale(jsonb_build_object(
      'request_key','13131313-1313-4313-8313-131313131313',
      'received_amount',1000,'payment_method','dinheiro',
      'items',jsonb_build_array(jsonb_build_object('name','Teste','quantity',1,'unit_price',1000))
    ));
    raise exception 'Venda histórica sem data foi aceite';
  exception when others then
    if sqlerrm = 'Venda histórica sem data foi aceite' then raise; end if;
    if sqlerrm <> 'Data e valor recebido são obrigatórios' then raise; end if;
  end;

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

-- Testes negativos: limites de pagamento, stock, entradas sem venda e privilégios.
do $negative$
declare
  v_sale uuid;
begin
  select id into v_sale from public.sales where record_origin='normal' limit 1;

  begin
    perform public.record_sale_payment(jsonb_build_object(
      'request_key','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      'sale_id',v_sale,'amount',1001,'payment_method','dinheiro'
    ));
    raise exception 'Recebimento acima do saldo foi aceite';
  exception when others then
    if sqlerrm = 'Recebimento acima do saldo foi aceite' then raise; end if;
    if sqlerrm not like 'O recebimento excede o saldo em dívida%' then raise; end if;
  end;

  begin
    perform public.create_store_sale(jsonb_build_object(
      'request_key','ffffffff-ffff-4fff-8fff-ffffffffffff',
      'warehouse_id','9857dded-fe82-469c-b52b-b872c864cdc6',
      'amount_paid',0,'items',jsonb_build_array(
        jsonb_build_object('product_id','11111111-1111-4111-8111-111111111111','quantity',999)
      )
    ));
    raise exception 'Venda sem stock suficiente foi aceite';
  exception when others then
    if sqlerrm = 'Venda sem stock suficiente foi aceite' then raise; end if;
    if sqlerrm not like 'Stock insuficiente%' then raise; end if;
  end;

  begin
    perform public.create_cash_movement(jsonb_build_object(
      'request_key','12121212-1212-4212-8212-121212121212',
      'movement_type','entrada','category','Entrada manual','amount',100
    ));
    raise exception 'Entrada manual de caixa foi aceite';
  exception when others then
    if sqlerrm = 'Entrada manual de caixa foi aceite' then raise; end if;
    if sqlerrm <> 'Entradas de vendas devem ser registadas associadas à venda' then raise; end if;
  end;

  if has_function_privilege('anon','public.create_store_sale(jsonb)','EXECUTE') then
    raise exception 'anon não deve executar funções de vendas';
  end if;
  if has_function_privilege('authenticated','public.record_sale_payment(jsonb)','EXECUTE') then
    raise exception 'authenticated não deve executar funções de recebimento';
  end if;
  if not has_function_privilege('service_role','public.create_store_sale(jsonb)','EXECUTE') then
    raise exception 'service_role deve executar funções do backend';
  end if;

  if has_function_privilege('anon','public.current_app_role()','EXECUTE') then
    raise exception 'anon não deve executar current_app_role';
  end if;
  if not has_function_privilege('authenticated','public.current_app_role()','EXECUTE') then
    raise exception 'authenticated deve executar current_app_role para políticas RLS';
  end if;
end;
$negative$;


-- Testa a conclusão de encomenda e os privilégios da função.
insert into public.orders(id,order_number,warehouse_id,status)
values ('22222222-2222-4222-8222-222222222222','ST-ORDER-TESTE',
        '9857dded-fe82-469c-b52b-b872c864cdc6','pendente');
insert into public.order_items(order_id,product_id,quantity)
values ('22222222-2222-4222-8222-222222222222',
        '11111111-1111-4111-8111-111111111111',1);

do $order_test$
declare
  v_result jsonb;
  v_count integer;
  v_stock numeric;
begin
  v_result := public.set_store_order_status(
    '22222222-2222-4222-8222-222222222222','concluida'
  );
  if v_result->>'status' <> 'concluida' then
    raise exception 'Encomenda não foi concluída';
  end if;

  select count(*) into v_count
  from public.stock_movements
  where reference='ST-ORDER-TESTE' and movement_type='sale_out';
  if v_count <> 1 then
    raise exception 'A conclusão não gerou exactamente uma saída de stock';
  end if;

  select coalesce(sum(case
    when movement_type in ('purchase_in','adjustment_in','return_in') then quantity
    when movement_type in ('sale_out','adjustment_out') then -quantity
    else 0 end),0)
  into v_stock
  from public.stock_movements
  where product_id='11111111-1111-4111-8111-111111111111'
    and warehouse_id='9857dded-fe82-469c-b52b-b872c864cdc6';
  if v_stock <> 7 then
    raise exception 'Saldo incorrecto depois da conclusão: %',v_stock;
  end if;

  if has_function_privilege('anon','public.set_store_order_status(uuid,text)','EXECUTE') then
    raise exception 'anon não deve executar set_store_order_status';
  end if;
  if has_function_privilege('authenticated','public.set_store_order_status(uuid,text)','EXECUTE') then
    raise exception 'authenticated não deve executar set_store_order_status';
  end if;
  if not has_function_privilege('service_role','public.set_store_order_status(uuid,text)','EXECUTE') then
    raise exception 'service_role deve executar set_store_order_status';
  end if;
end;
$order_test$;

select 'POSTGRES INTEGRATION TESTS: OK' as resultado;
