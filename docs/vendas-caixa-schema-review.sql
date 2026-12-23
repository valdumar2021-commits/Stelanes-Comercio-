-- STELANES INVOICE — estrutura proposta para Vendas e Caixa
-- ARTEFACTO DE REVISAO: este ficheiro NAO foi executado no Supabase.
-- Aplicar apenas depois de rever o esquema e autorizar expressamente a alteração da BD.

begin;

create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  sale_number text not null unique,
  client_id uuid null references public.clients(id) on delete set null,
  source_order_id uuid null references public.orders(id) on delete set null,
  sale_date timestamptz not null default now(),
  status text not null default 'concluida'
    check (status in ('concluida', 'cancelada')),
  record_origin text not null default 'normal'
    check (record_origin in ('normal', 'historica')),
  stock_already_accounted boolean not null default false,
  total_amount numeric(14,2) not null check (total_amount >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_historical_stock_guard
    check (record_origin <> 'historica' or stock_already_accounted = true)
);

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

revoke all on public.sales from anon, authenticated;
revoke all on public.sale_items from anon, authenticated;
revoke all on public.cash_movements from anon, authenticated;

grant select, insert, update, delete on public.sales to service_role;
grant select, insert, update, delete on public.sale_items to service_role;
grant select, insert, update, delete on public.cash_movements to service_role;

commit;

-- Operações transaccionais iniciais: vendas históricas e movimentos de caixa.
-- As funções são privadas para a aplicação de servidor; não conceder EXECUTE a anon/authenticated/PUBLIC.

create or replace function public.create_historical_sale(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $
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
begin
  if jsonb_typeof(p_payload->'items') <> 'array'
     or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'A venda deve conter pelo menos um artigo';
  end if;
  v_date := (p_payload->>'sale_date')::timestamptz;
  v_amount := (p_payload->>'received_amount')::numeric;
  if v_date is null or v_amount is null or v_amount <= 0 then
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
    stock_already_accounted, total_amount, notes)
  values(v_number, v_date, 'concluida', 'historica', true, v_total,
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

  return jsonb_build_object('id',v_sale_id,'sale_number',v_number,'total',v_total,
    'stock_already_accounted',true);
end;
$;

create or replace function public.create_cash_movement(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $
declare
  v_row public.cash_movements;
begin
  if p_payload->>'movement_type' not in ('entrada','saida')
     or nullif(trim(p_payload->>'category'),'') is null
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
  return jsonb_build_object('id',v_row.id,'movement_type',v_row.movement_type,
    'amount',v_row.amount,'movement_date',v_row.movement_date);
end;
$;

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
