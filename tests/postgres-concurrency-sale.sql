select pg_sleep(0.2);
select public.create_store_sale(jsonb_build_object(
  'request_key', :'request_key',
  'warehouse_id','9857dded-fe82-469c-b52b-b872c864cdc6',
  'amount_paid',0,'payment_method','dinheiro',
  'items',jsonb_build_array(jsonb_build_object(
    'product_id','33333333-3333-4333-8333-333333333333','quantity',1
  ))
));
