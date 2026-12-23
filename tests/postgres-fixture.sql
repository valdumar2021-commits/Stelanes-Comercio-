-- Esquema mínimo descartável para testar a migração em PostgreSQL isolado.
-- Nunca executar contra Supabase/produção.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create function public.current_app_role() returns text
language sql stable as 'select ''operator''::text';
create function public.handle_new_user() returns trigger
language plpgsql as $$ begin return new; end; $$;
create function public.rls_auto_enable() returns event_trigger
language plpgsql as $$ begin null; end; $$;
create function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end; $$;

create table public.clients (id uuid primary key default gen_random_uuid());
create table public.warehouses (id uuid primary key default gen_random_uuid());
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null,
  warehouse_id uuid not null references public.warehouses(id),
  status text not null default 'pendente',
  updated_at timestamptz not null default now()
);
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text,
  sale_price numeric(14,2) not null,
  is_active boolean not null default true
);
create table public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id),
  product_id uuid not null references public.products(id),
  quantity numeric(14,3) not null
);
create table public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id),
  warehouse_id uuid not null references public.warehouses(id),
  movement_type text not null,
  quantity numeric(14,3) not null,
  reference text,
  notes text
);

-- A função existe no Supabase central; este stub permite testar o replace
-- da migração sem depender da base real.
create function public.set_store_order_status(p_order_id uuid, p_status text)
returns jsonb
language sql
as 'select jsonb_build_object(''id'', p_order_id, ''status'', p_status)';
