-- STELANES | Conclusão atómica de encomendas: venda + stock + Caixa
-- A migração é aditiva. Não altera nem elimina pedidos ou vendas existentes.
create unique index if not exists sales_source_order_id_unique
  on public.sales(source_order_id) where source_order_id is not null;

create or replace function public.complete_store_order(
  p_order_id uuid,
  p_received_amount numeric default 0,
  p_payment_method text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog','public','pg_temp'
as $function$
declare
  v_order public.orders%rowtype;
  v_sale public.sales%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_stock numeric(14,3);
  v_total numeric(14,2) := 0;
  v_paid numeric(14,2);
  v_sale_number text;
begin
  select * into v_order from public.orders where id=p_order_id for update;
  if not found then raise exception 'Encomenda não encontrada'; end if;

  if v_order.status = 'concluida' then
    select * into v_sale from public.sales where source_order_id=v_order.id;
    if found then
      return jsonb_build_object('id',v_order.id,'status','concluida',
        'sale_id',v_sale.id,'sale_number',v_sale.sale_number,
        'total',v_sale.total_amount,'amount_paid',v_sale.amount_paid,
        'balance_due',v_sale.total_amount-v_sale.amount_paid,'already_completed',true);
    end if;
    raise exception 'Encomenda já concluída, mas não existe venda associada; requer reconciliação manual';
  end if;
  if v_order.status not in ('pendente','confirmada') then
    raise exception 'Só é possível concluir encomendas pendentes ou confirmadas';
  end if;

  select coalesce(sum(round(oi.quantity*oi.unit_price,2)),0)::numeric(14,2)
    into v_total from public.order_items oi where oi.order_id=v_order.id;
  if v_total <= 0 or round(v_total,2) <> round(v_order.total_amount,2) then
    raise exception 'Total da encomenda inválido ou sem artigos';
  end if;

  v_paid := coalesce(p_received_amount,0);
  if v_paid < 0 or v_paid > v_total then
    raise exception 'Valor recebido inválido; deve estar entre zero e o total da encomenda';
  end if;

  for v_item in
    select oi.product_id, sum(oi.quantity)::numeric(14,3) quantity
    from public.order_items oi where oi.order_id=v_order.id
    group by oi.product_id order by oi.product_id
  loop
    select * into v_product from public.products
      where id=v_item.product_id and is_active=true for update;
    if not found then raise exception 'Produto da encomenda não encontrado ou inactivo'; end if;

    select coalesce(sum(case
      when sm.movement_type in ('purchase_in','adjustment_in','return_in') then sm.quantity
      when sm.movement_type in ('sale_out','adjustment_out') then -sm.quantity
      else 0 end),0)
      into v_stock from public.stock_movements sm
      where sm.product_id=v_item.product_id and sm.warehouse_id=v_order.warehouse_id;
    if v_stock < v_item.quantity then
      raise exception 'Stock insuficiente para %. Disponível: %, solicitado: %',
        v_product.name,v_stock,v_item.quantity;
    end if;
  end loop;

  v_sale_number := 'ST-ENC-' || to_char(clock_timestamp(),'YYYYMMDD-HH24MISS') ||
    '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));

  insert into public.sales(sale_number,client_id,warehouse_id,source_order_id,
    sale_date,status,record_origin,stock_already_accounted,total_amount,amount_paid,notes)
  values(v_sale_number,v_order.client_id,v_order.warehouse_id,v_order.id,
    now(),'concluida','normal',false,v_total,v_paid,
    'Venda gerada automaticamente pela conclusão da encomenda '||v_order.order_number)
  returning * into v_sale;

  for v_item in
    select oi.product_id,oi.product_name_snapshot,oi.sku_snapshot,
      sum(oi.quantity)::numeric(14,3) quantity,oi.unit_price
    from public.order_items oi where oi.order_id=v_order.id
    group by oi.product_id,oi.product_name_snapshot,oi.sku_snapshot,oi.unit_price
    order by oi.product_id
  loop
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,
      sku_snapshot,quantity,unit_price,line_total)
    values(v_sale.id,v_item.product_id,v_item.product_name_snapshot,
      v_item.sku_snapshot,v_item.quantity,v_item.unit_price,
      round(v_item.quantity*v_item.unit_price,2));

    insert into public.stock_movements(product_id,warehouse_id,movement_type,
      quantity,reference,notes)
    values(v_item.product_id,v_order.warehouse_id,'sale_out',v_item.quantity,
      v_order.order_number,'Saída automática pela conclusão da encomenda '||v_order.order_number);
  end loop;

  if v_paid > 0 then
    insert into public.cash_movements(sale_id,movement_type,category,amount,
      payment_method,movement_date,description,is_historical)
    values(v_sale.id,'entrada','Recebimento de encomenda',v_paid,
      nullif(trim(p_payment_method),''),now(),
      'Recebimento da encomenda '||v_order.order_number,false);
  end if;

  update public.orders set status='concluida',updated_at=now()
    where id=v_order.id;

  return jsonb_build_object('id',v_order.id,'status','concluida',
    'sale_id',v_sale.id,'sale_number',v_sale.sale_number,'total',v_total,
    'amount_paid',v_paid,'balance_due',v_total-v_paid,'already_completed',false);
end;
$function$;

revoke all on function public.complete_store_order(uuid,numeric,text) from public;
grant execute on function public.complete_store_order(uuid,numeric,text) to service_role;
