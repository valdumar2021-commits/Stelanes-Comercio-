-- STELANES | Encomendas da loja online
-- Migração aditiva: não altera nem remove as tabelas existentes.
-- Aplicar apenas depois de revisão e confirmação do administrador.

CREATE TABLE IF NOT EXISTS public.orders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number text NOT NULL UNIQUE,
    client_id uuid NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
    customer_name text NOT NULL,
    customer_phone text NOT NULL,
    customer_email text NULL,
    delivery_address text NULL,
    customer_notes text NULL,
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
    currency text NOT NULL DEFAULT 'AOA'
        CHECK (currency = 'AOA'),
    subtotal numeric(14,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    delivery_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
    total numeric(14,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
    created_by uuid NULL REFERENCES public.profiles(id) ON DELETE SET NULL,
    confirmed_at timestamptz NULL,
    completed_at timestamptz NULL,
    cancelled_at timestamptz NULL,
    cancellation_reason text NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
    product_name text NOT NULL,
    product_sku text NULL,
    quantity numeric(14,3) NOT NULL CHECK (quantity > 0),
    unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
    line_total numeric(14,2) NOT NULL CHECK (line_total >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_client_id_idx ON public.orders(client_id);
CREATE INDEX IF NOT EXISTS orders_status_created_at_idx ON public.orders(status, created_at DESC);
CREATE INDEX IF NOT EXISTS order_items_order_id_idx ON public.order_items(order_id);
CREATE INDEX IF NOT EXISTS order_items_product_id_idx ON public.order_items(product_id);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;

-- Apenas utilizadores autenticados com perfil interno podem consultar/gerir encomendas.
-- A loja pública comunica exclusivamente pelo servidor Render usando a chave secreta
-- de servidor; essa chave nunca deve ser colocada no JavaScript do navegador.
DROP POLICY IF EXISTS orders_read_staff ON public.orders;
CREATE POLICY orders_read_staff ON public.orders
    FOR SELECT TO authenticated
    USING (public.current_app_role() IN ('admin', 'operator'));

DROP POLICY IF EXISTS orders_insert_staff ON public.orders;
CREATE POLICY orders_insert_staff ON public.orders
    FOR INSERT TO authenticated
    WITH CHECK (public.current_app_role() IN ('admin', 'operator'));

DROP POLICY IF EXISTS orders_update_staff ON public.orders;
CREATE POLICY orders_update_staff ON public.orders
    FOR UPDATE TO authenticated
    USING (public.current_app_role() IN ('admin', 'operator'))
    WITH CHECK (public.current_app_role() IN ('admin', 'operator'));

DROP POLICY IF EXISTS order_items_read_staff ON public.order_items;
CREATE POLICY order_items_read_staff ON public.order_items
    FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.orders o
            WHERE o.id = order_items.order_id
              AND public.current_app_role() IN ('admin', 'operator')
        )
    );

DROP POLICY IF EXISTS order_items_insert_staff ON public.order_items;
CREATE POLICY order_items_insert_staff ON public.order_items
    FOR INSERT TO authenticated
    WITH CHECK (public.current_app_role() IN ('admin', 'operator'));

DROP POLICY IF EXISTS order_items_update_staff ON public.order_items;
CREATE POLICY order_items_update_staff ON public.order_items
    FOR UPDATE TO authenticated
    USING (public.current_app_role() IN ('admin', 'operator'))
    WITH CHECK (public.current_app_role() IN ('admin', 'operator'));

-- Não é criada política DELETE: encomendas e linhas não podem ser apagadas
-- através de sessões normais da aplicação. Devem ser canceladas e preservadas.
