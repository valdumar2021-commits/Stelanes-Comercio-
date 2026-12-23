-- Esquema mínimo descartável para testar a migração em PostgreSQL isolado.
-- Nunca executar contra Supabase/produção.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create table public.clients (id uuid primary key default gen_random_uuid());
create table public.warehouses (id uuid primary key default gen_random_uuid());
create table public.orders (id uuid primary key default gen_random_uuid());
create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  sku text,
  sale_price numeric(14,2) not null,
  is_active boolean not null default true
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
