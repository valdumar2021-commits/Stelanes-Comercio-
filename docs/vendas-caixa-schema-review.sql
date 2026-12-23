-- STELANES INVOICE — estrutura proposta para Vendas e Caixa
-- ARTEFACTO DE REVISAO: este ficheiro NAO foi executado no Supabase.
-- Aplicar apenas depois de rever o esquema e autorizar expressamente a alteração da BD.

begin;

-- Chaves transaccionais: uma repetição devolve a resposta original.
create table if not exists public.operation_requests (
  request_key uuid primary key,
  operation text not null,
  request_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now()
);

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_number text not null unique,
  client_id uuid null references public.clients(id) on delete set null,
  warehouse_id uuid null references public.warehouses(id) on delete restrict,
  source_order_id uuid null references public.orders(id) on delete set null,
  sale_date timestamptz not null default now(),
  status text not null default 'concluida'
    check (status in ('concluida', 'cancelada')),
  record_origin text not null default 'normal'
    check (record_origin in ('normal', 'historica')),
  stock_already_accounted boolean not null default false,
  total_amount numeric(14,2) not null check (total_amount >= 0),
  amount_paid numeric(14,2) not null default 0 check (amount_paid >= 0 and amount_paid <= total_amount),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_historical_stock_guard
    check (record_origin <> 'historica' or stock_already_accounted = true)
);

-- Compatibilidade com eventual versão anterior da tabela de vendas.
alter table public.sales
  add column if not exists amount_paid numeric(14,2) not null default 0;
alter table public.sales
  add column if not exists warehouse_id uuid null references public.warehouses(id) on delete restrict;
do $migration$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.sales'::regclass
      and conname = 'sales_amount_paid_bounds'
  ) then
    alter table public.sales add constraint sales_amount_paid_bounds
      check (amount_paid >= 0 and amount_paid <= total_amount);
  end if;
end;
$migration$;

create table if not exists public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales(id) on delete restrict,
  product_id uuid null references public.products(id) on delete set null,
  product_name_snapshot text not null,
  sku_snapshot text,
  quantity numeric(14,3) not null check (quantity > 0),
  unit_price numeric(14,2) not null check (unit_price >= 0),
  line_total numeric(14,2) not null check (line_total >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid null references public.sales(id) on delete restrict,
  movement_type text not null check (movement_type in ('entrada', 'saida')),
  category text not null,
  amount numeric(14,2) not null check (amount > 0),
  payment_method text,
  movement_date timestamptz not null default now(),
  description text,
  is_historical boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists sales_sale_date_idx on public.sales (sale_date desc);
create index if not exists sales_client_id_idx on public.sales (client_id);
create index if not exists sale_items_sale_id_idx on public.sale_items (sale_id);
create index if not exists cash_movements_movement_date_idx on public.cash_movements (movement_date desc);
create index if not exists cash_movements_sale_id_idx on public.cash_movements (sale_id);

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.cash_movements enable row level security;
alter table public.operation_requests enable row level security;
revoke all on public.operation_requests from anon, authenticated;
grant select, insert, update, delete on public.operation_requests to service_role;

revoke all on public.sales from anon, authenticated;
revoke all on public.sale_items from anon, authenticated;
revoke all on public.cash_movements from anon, authenticated;

grant select, insert, update, delete on public.sales to service_role;
grant select, insert, update, delete on public.sale_items to service_role;
grant select, insert, update, delete on public.cash_movements to service_role;


-- Operações transaccionais iniciais: vendas históricas e movimentos de caixa.
-- As funções são privadas para a aplicação de servidor; não conceder EXECUTE a anon/authenticated/PUBLIC.

create or replace function public.create_historical_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_sale_id uuid;
  v_number text;
  v_item jsonb;
  v_total numeric(14,2) := 0;
  v_date timestamptz;
  v_amount numeric(14,2);
  v_name text;
  v_qty numeric(14,3);
  v_price numeric(14,2);
  v_request_key uuid;
  v_request_hash text;
  v_cached public.operation_requests%rowtype;
  v_response jsonb;
begin
  v_request_key := nullif(p_payload->>'request_key','')::uuid;
  if v_request_key is null then raise exception 'Chave da operação obrigatória'; end if;
  v_request_hash := md5((p_payload - 'request_key')::text);
  perform pg_advisory_xact_lock(hashtextextended(v_request_key::text, 0));
  select * into v_cached from public.operation_requests where request_key = v_request_key;
  if found then
    if v_cached.operation <> 'historical_sale' or v_cached.request_hash <> v_request_hash then
      raise exception 'Chave de operação já utilizada com dados diferentes';
    end if;
    return v_cached.response;
  end if;

  if jsonb_typeof(p_payload->'items') <> 'array'
     or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'A venda deve conter pelo menos um artigo';
  end if;
  if nullif(p_payload->>'sale_date','') is null
     or nullif(p_payload->>'received_amount','') is null then
    raise exception 'Data e valor recebido são obrigatórios';
  end if;
  v_date := (p_payload->>'sale_date')::timestamptz;
  v_amount := (p_payload->>'received_amount')::numeric;
  if v_amount <= 0 then
    raise exception 'Data e valor recebido são obrigatórios';
  end if;

  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_name := nullif(trim(v_item->>'name'), '');
    v_qty := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    if v_name is null or v_qty is null or v_qty <= 0 or v_price is null or v_price < 0 then
      raise exception 'Artigo, quantidade ou preço inválido';
    end if;
    v_total := v_total + round(v_qty * v_price, 2);
  end loop;
  if round(v_total,2) <> round(v_amount,2) then
    raise exception 'O valor recebido deve corresponder ao total da venda';
  end if;

  v_number := 'ST-HIST-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,10));
  insert into public.sales(sale_number, sale_date, status, record_origin,
    stock_already_accounted, total_amount, amount_paid, notes)
  values(v_number, v_date, 'concluida', 'historica', true, v_total, v_total,
    coalesce(p_payload->>'notes','Venda histórica; stock já reflectido no saldo físico'))
  returning id into v_sale_id;

  for v_item in select value from jsonb_array_elements(p_payload->'items') loop
    v_name := trim(v_item->>'name');
    v_qty := (v_item->>'quantity')::numeric;
    v_price := (v_item->>'unit_price')::numeric;
    insert into public.sale_items(sale_id, product_name_snapshot, quantity,
      unit_price, line_total)
    values(v_sale_id, v_name, v_qty, v_price, round(v_qty*v_price,2));
  end loop;

  insert into public.cash_movements(sale_id, movement_type, category,
    amount, payment_method, movement_date, description, is_historical)
  values(v_sale_id, 'entrada', 'Venda histórica', v_total,
    nullif(p_payload->>'payment_method',''), v_date,
    'Recebimento integral de venda histórica', true);

  v_response := jsonb_build_object('id',v_sale_id,'sale_number',v_number,'total',v_total,
    'stock_already_accounted',true);
  insert into public.operation_requests(request_key, operation, request_hash, response)
  values(v_request_key, 'historical_sale', v_request_hash, v_response);
  return v_response;
end;
$fn$;

create or replace function public.create_cash_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_row public.cash_movements;
  v_request_key uuid;
  v_request_hash text;
  v_cached public.operation_requests%rowtype;
  v_response jsonb;
begin
  v_request_key := nullif(p_payload->>'request_key','')::uuid;
  if v_request_key is null then raise exception 'Chave da operação obrigatória'; end if;
  v_request_hash := md5((p_payload - 'request_key')::text);
  perform pg_advisory_xact_lock(hashtextextended(v_request_key::text, 0));
  select * into v_cached from public.operation_requests where request_key = v_request_key;
  if found then
    if v_cached.operation <> 'cash_expense' or v_cached.request_hash <> v_request_hash then
      raise exception 'Chave de operação já utilizada com dados diferentes';
    end if;
    return v_cached.response;
  end if;

  if coalesce(p_payload->>'movement_type','') not in ('entrada','saida')
     or nullif(trim(p_payload->>'category'),'') is null
     or nullif(p_payload->>'amount','') is null
     or (p_payload->>'amount')::numeric <= 0 then
    raise exception 'Tipo, categoria e valor positivo são obrigatórios';
  end if;
  if p_payload->>'movement_type' = 'entrada' then
    raise exception 'Entradas de vendas devem ser registadas associadas à venda';
  end if;
  insert into public.cash_movements(movement_type, category, amount,
    payment_method, movement_date, description, is_historical)
  values('saida', trim(p_payload->>'category'), (p_payload->>'amount')::numeric,
    nullif(p_payload->>'payment_method',''),
    coalesce((p_payload->>'movement_date')::timestamptz, now()),
    nullif(trim(p_payload->>'description'),''), false)
  returning * into v_row;
  v_response := jsonb_build_object('id',v_row.id,'movement_type',v_row.movement_type,
    'amount',v_row.amount,'movement_date',v_row.movement_date);
  insert into public.operation_requests(request_key, operation, request_hash, response)
  values(v_request_key, 'cash_expense', v_request_hash, v_response);
  return v_response;
end;
$fn$;

revoke all on function public.create_historical_sale(jsonb) from public, anon, authenticated;
revoke all on function public.create_cash_movement(jsonb) from public, anon, authenticated;
grant execute on function public.create_historical_sale(jsonb) to service_role;
grant execute on function public.create_cash_movement(jsonb) to service_role;


-- Regras da aplicação/backend a implementar:
-- 1) vendas normais: ao concluir, registar a saída de stock uma única vez.
-- 2) vendas históricas: stock_already_accounted=true; nunca gerar stock_movements.
-- 3) caixa: cada pagamento recebido é uma entrada; cada despesa é uma saída.
-- 4) pagamentos em prestações: vários cash_movements podem ligar à mesma venda.
-- 5) não apagar vendas com movimentos de caixa; corrigir por estorno auditável.


-- Registo normal: cria venda, baixa stock e regista o valor recebido na mesma transacção.
-- A chamada é feita apenas pelo servidor com service_role.
create or replace function public.create_store_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_sale_id uuid;
  v_number text;
  v_item record;
  v_product public.products%rowtype;
  v_stock numeric(14,3);
  v_total numeric(14,2) := 0;
  v_paid numeric(14,2);
  v_date timestamptz := coalesce((p_payload->>'sale_date')::timestamptz, now());
  v_warehouse uuid := (p_payload->>'warehouse_id')::uuid;
  v_client uuid := nullif(p_payload->>'client_id','')::uuid;
  v_request_key uuid;
  v_request_hash text;
  v_cached public.operation_requests%rowtype;
  v_response jsonb;
begin
  v_request_key := nullif(p_payload->>'request_key','')::uuid;
  if v_request_key is null then raise exception 'Chave da operação obrigatória'; end if;
  v_request_hash := md5((p_payload - 'request_key')::text);
  perform pg_advisory_xact_lock(hashtextextended(v_request_key::text, 0));
  select * into v_cached from public.operation_requests where request_key = v_request_key;
  if found then
    if v_cached.operation <> 'normal_sale' or v_cached.request_hash <> v_request_hash then
      raise exception 'Chave de operação já utilizada com dados diferentes';
    end if;
    return v_cached.response;
  end if;

  if v_warehouse is null then raise exception 'Armazém é obrigatório'; end if;
  if jsonb_typeof(p_payload->'items') <> 'array'
     or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'A venda deve conter pelo menos um artigo';
  end if;

  -- Bloqueia os produtos por ordem determinística para evitar corridas de stock.
  for v_item in
    select (value->>'product_id')::uuid as product_id,
           sum((value->>'quantity')::numeric)::numeric(14,3) as quantity
    from jsonb_array_elements(p_payload->'items')
    group by (value->>'product_id')::uuid
    order by (value->>'product_id')::uuid
  loop
    if v_item.product_id is null or v_item.quantity is null or v_item.quantity <= 0 then
      raise exception 'Produto ou quantidade inválida';
    end if;
    select * into v_product from public.products
      where id = v_item.product_id and is_active = true for update;
    if not found then raise exception 'Produto não encontrado ou inactivo'; end if;

    select coalesce(sum(case
      when movement_type in ('purchase_in','adjustment_in','return_in') then quantity
      when movement_type in ('sale_out','adjustment_out') then -quantity
      else 0 end),0)
    into v_stock
    from public.stock_movements
    where product_id = v_item.product_id and warehouse_id = v_warehouse;

    if v_stock < v_item.quantity then
      raise exception 'Stock insuficiente para %. Disponível: %, solicitado: %',
        v_product.name, v_stock, v_item.quantity;
    end if;
    v_total := v_total + round(v_item.quantity * v_product.sale_price, 2);
  end loop;

  v_paid := coalesce((p_payload->>'amount_paid')::numeric, 0);
  if v_paid is null or v_paid < 0 or v_paid > v_total then
    raise exception 'Valor recebido inválido; não pode exceder o total da venda';
  end if;

  v_number := 'ST-VEN-' || to_char(clock_timestamp(),'YYYYMMDD-HH24MISS') ||
    '-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
  insert into public.sales(sale_number, client_id, warehouse_id, sale_date, status,
    record_origin, stock_already_accounted, total_amount, amount_paid, notes)
  values(v_number, v_client, v_warehouse, v_date, 'concluida', 'normal', false,
    v_total, v_paid, nullif(p_payload->>'notes',''))
  returning id into v_sale_id;

  for v_item in
    select (value->>'product_id')::uuid as product_id,
           sum((value->>'quantity')::numeric)::numeric(14,3) as quantity
    from jsonb_array_elements(p_payload->'items')
    group by (value->>'product_id')::uuid
    order by (value->>'product_id')::uuid
  loop
    select * into v_product from public.products where id = v_item.product_id;
    insert into public.sale_items(sale_id, product_id, product_name_snapshot,
      sku_snapshot, quantity, unit_price, line_total)
    values(v_sale_id, v_product.id, v_product.name, v_product.sku,
      v_item.quantity, v_product.sale_price,
      round(v_item.quantity * v_product.sale_price,2));

    insert into public.stock_movements(product_id, warehouse_id, movement_type,
      quantity, reference, notes)
    values(v_product.id, v_warehouse, 'sale_out', v_item.quantity, v_number,
      'Saída automática por venda registada no STELANES INVOICE');
  end loop;

  if v_paid > 0 then
    insert into public.cash_movements(sale_id, movement_type, category, amount,
      payment_method, movement_date, description)
    values(v_sale_id, 'entrada', 'Recebimento de venda', v_paid,
      nullif(p_payload->>'payment_method',''), v_date,
      'Recebimento inicial da venda ' || v_number);
  end if;

  v_response := jsonb_build_object('id',v_sale_id,'sale_number',v_number,
    'total',v_total,'amount_paid',v_paid,'balance_due',v_total-v_paid);
  insert into public.operation_requests(request_key, operation, request_hash, response)
  values(v_request_key, 'normal_sale', v_request_hash, v_response);
  return v_response;
end;
$fn$;

revoke all on function public.create_store_sale(jsonb) from public, anon, authenticated;
grant execute on function public.create_store_sale(jsonb) to service_role;

-- Registar recebimentos adicionais (prestações) sem ultrapassar o saldo em dívida.
create or replace function public.record_sale_payment(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_sale public.sales%rowtype;
  v_amount numeric(14,2) := (p_payload->>'amount')::numeric;
  v_date timestamptz := coalesce((p_payload->>'movement_date')::timestamptz, now());
  v_request_key uuid;
  v_request_hash text;
  v_cached public.operation_requests%rowtype;
  v_response jsonb;
begin
  v_request_key := nullif(p_payload->>'request_key','')::uuid;
  if v_request_key is null then raise exception 'Chave da operação obrigatória'; end if;
  v_request_hash := md5((p_payload - 'request_key')::text);
  perform pg_advisory_xact_lock(hashtextextended(v_request_key::text, 0));
  select * into v_cached from public.operation_requests where request_key = v_request_key;
  if found then
    if v_cached.operation <> 'sale_payment' or v_cached.request_hash <> v_request_hash then
      raise exception 'Chave de operação já utilizada com dados diferentes';
    end if;
    return v_cached.response;
  end if;

  if v_amount is null or v_amount <= 0 then
    raise exception 'O valor recebido deve ser positivo';
  end if;
  select * into v_sale from public.sales
    where id = (p_payload->>'sale_id')::uuid for update;
  if not found or v_sale.status <> 'concluida' then
    raise exception 'Venda não encontrada ou não está concluída';
  end if;
  if v_sale.amount_paid + v_amount > v_sale.total_amount then
    raise exception 'O recebimento excede o saldo em dívida de %',
      v_sale.total_amount - v_sale.amount_paid;
  end if;
  update public.sales set amount_paid = amount_paid + v_amount,
    updated_at = now() where id = v_sale.id;
  insert into public.cash_movements(sale_id, movement_type, category,
    amount, payment_method, movement_date, description)
  values(v_sale.id, 'entrada', 'Recebimento de venda', v_amount,
    nullif(p_payload->>'payment_method',''), v_date,
    coalesce(nullif(p_payload->>'description',''), 'Recebimento adicional da venda ' || v_sale.sale_number));
  v_response := jsonb_build_object('sale_id',v_sale.id,
    'amount_paid',v_sale.amount_paid+v_amount,
    'balance_due',v_sale.total_amount-(v_sale.amount_paid+v_amount));
  insert into public.operation_requests(request_key, operation, request_hash, response)
  values(v_request_key, 'sale_payment', v_request_hash, v_response);
  return v_response;
end;
$fn$;
revoke all on function public.record_sale_payment(jsonb) from public, anon, authenticated;
grant execute on function public.record_sale_payment(jsonb) to service_role;



-- Harmoniza a concorrência entre vendas e conclusão de encomendas.
-- Ambas as operações bloqueiam primeiro os mesmos produtos, por UUID crescente.
create or replace function public.set_store_order_status(p_order_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_order public.orders%rowtype;
  v_product_id uuid;
  v_item record;
  v_stock numeric;
begin
  if p_status not in ('pendente','confirmada','concluida','cancelada') then
    raise exception 'Estado inválido';
  end if;

  select * into v_order
  from public.orders
  where id = p_order_id
  for update;

  if not found then
    raise exception 'Encomenda não encontrada';
  end if;

  if v_order.status = 'concluida' and p_status <> 'concluida' then
    raise exception 'Uma encomenda concluída não pode ser reaberta ou cancelada';
  end if;
  if v_order.status = 'cancelada' and p_status <> 'cancelada' then
    raise exception 'Uma encomenda cancelada não pode ser reaberta';
  end if;

  if p_status = 'concluida' and v_order.status <> 'concluida' then
    -- Bloqueio determinístico compatível com create_store_sale.
    for v_product_id in
      select distinct oi.product_id
      from public.order_items oi
      where oi.order_id = v_order.id
      order by oi.product_id
    loop
      perform 1
      from public.products p
      where p.id = v_product_id
      for update;
      if not found then
        raise exception 'Produto da encomenda não encontrado: %', v_product_id;
      end if;
    end loop;

    for v_item in
      select oi.product_id, sum(oi.quantity)::numeric(14,3) as quantity
      from public.order_items oi
      where oi.order_id = v_order.id
      group by oi.product_id
      order by oi.product_id
    loop
      select coalesce(sum(
        case
          when sm.movement_type in ('purchase_in','adjustment_in','return_in') then sm.quantity
          when sm.movement_type in ('sale_out','adjustment_out') then -sm.quantity
          else 0
        end
      ),0) into v_stock
      from public.stock_movements sm
      where sm.product_id = v_item.product_id
        and sm.warehouse_id = v_order.warehouse_id;

      if v_stock < v_item.quantity then
        raise exception 'Stock insuficiente para concluir a encomenda. Produto: %', v_item.product_id;
      end if;

      insert into public.stock_movements (
        product_id, warehouse_id, movement_type, quantity, reference, notes
      ) values (
        v_item.product_id, v_order.warehouse_id, 'sale_out',
        v_item.quantity, v_order.order_number,
        'Saída automática pela conclusão da encomenda ' || v_order.order_number
      );
    end loop;
  end if;

  update public.orders
  set status = p_status, updated_at = now()
  where id = v_order.id;

  return jsonb_build_object(
    'id', v_order.id,
    'order_number', v_order.order_number,
    'status', p_status
  );
end;
$fn$;

revoke all on function public.set_store_order_status(uuid,text) from public, anon, authenticated;
grant execute on function public.set_store_order_status(uuid,text) to service_role;



-- Endurecimento de funções preexistentes, após confirmar os seus corpos e dependências.
-- current_app_role continua executável por authenticated porque as políticas RLS o utilizam.
revoke execute on function public.current_app_role() from public, anon;
grant execute on function public.current_app_role() to authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
alter function public.set_updated_at() set search_path = pg_catalog, public, pg_temp;
revoke all on function public.set_updated_at() from public, anon, authenticated;


commit;
