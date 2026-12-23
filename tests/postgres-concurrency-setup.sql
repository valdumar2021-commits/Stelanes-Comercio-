-- Produto isolado para testar duas vendas concorrentes sobre a última unidade.
insert into public.products(id,name,sku,sale_price,is_active)
values ('33333333-3333-4333-8333-333333333333','Produto concorrência','TESTE-CONCORRENCIA',1000,true);
insert into public.stock_movements(product_id,warehouse_id,movement_type,quantity,reference)
values ('33333333-3333-4333-8333-333333333333','9857dded-fe82-469c-b52b-b872c864cdc6','purchase_in',1,'FIXTURE-CONCURRENCY');
