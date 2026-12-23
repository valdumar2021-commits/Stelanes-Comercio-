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

-- Regras da aplicação/backend a implementar:
-- 1) vendas normais: ao concluir, registar a saída de stock uma única vez.
-- 2) vendas históricas: stock_already_accounted=true; nunca gerar stock_movements.
-- 3) caixa: cada pagamento recebido é uma entrada; cada despesa é uma saída.
-- 4) pagamentos em prestações: vários cash_movements podem ligar à mesma venda.
-- 5) não apagar vendas com movimentos de caixa; corrigir por estorno auditável.
