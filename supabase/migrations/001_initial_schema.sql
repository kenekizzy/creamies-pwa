-- ============================================================================
-- Creamies ("Fresh & Tasty") PWA — Initial Supabase PostgreSQL Schema
-- Phase 6: Tables, Seed Data, Owner/Staff RLS Policies & Idempotent Sync RPC
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Core Domain Tables
-- ----------------------------------------------------------------------------

-- 1.1 Business Settings (Ongoing Business Cutover)
create table if not exists public.business_settings (
  id uuid primary key default gen_random_uuid(),
  business_name text not null default 'Creamies',
  tagline text not null default 'Fresh & Tasty',
  currency_code text not null default 'NGN',
  opening_cash_ngn numeric(12,2) not null default 0,
  cutover_date date not null default current_date,
  updated_at timestamptz not null default now()
);

-- 1.2 Profiles (1 Owner + 2 Staff linked to Supabase Auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('owner', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 1.3 Products (Vanilla, Strawberry, Coconut — Retail & Wholesale Prices)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  flavor text not null,
  size_label text not null default '500ml',
  retail_price_ngn numeric(12,2) not null,
  wholesale_price_ngn numeric(12,2) not null,
  opening_stock integer not null default 0,
  stock_available integer not null default 0,
  low_stock_threshold integer not null default 12,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 1.4 Production Batches (Simple: Built vs Spoilt — No Expiry Required)
create table if not exists public.production_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null unique,
  product_id uuid not null references public.products(id),
  qty_produced integer not null check (qty_produced > 0),
  qty_spoilt integer not null default 0 check (qty_spoilt >= 0),
  production_date date not null default current_date,
  notes text,
  recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

-- 1.5 Per-Batch Spoilage Logs
create table if not exists public.spoilage_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.production_batches(id),
  product_id uuid not null references public.products(id),
  qty_spoilt integer not null check (qty_spoilt > 0),
  reason text not null,
  recorded_by uuid references public.profiles(id),
  logged_at timestamptz not null default now()
);

-- 1.6 Admin Promotional Sales / Bundle Deals (Supports Optional Start/End Time Frame)
create table if not exists public.promo_deals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  promo_type text not null default 'bundle' check (promo_type in ('bundle', 'unit_discount')),
  bundle_qty integer not null check (bundle_qty > 0),
  regular_price_ngn numeric(12,2) not null,
  promo_price_ngn numeric(12,2) not null,
  eligible_product_ids uuid[] not null default '{}',
  note text,
  starts_at date,
  ends_at date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint promo_deals_timeframe_valid check (ends_at is null or starts_at is null or ends_at >= starts_at)
);

-- 1.7 Customers (Supports Existing Debt B/F + Retail/Wholesale Type)
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  customer_type text not null default 'retail' check (customer_type in ('retail', 'wholesale')),
  address text,
  opening_debt_bf_ngn numeric(12,2) not null default 0,
  current_balance_ngn numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 1.8 Offline Orders
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  customer_id uuid references public.customers(id),
  pricing_mode text not null check (pricing_mode in ('retail', 'wholesale', 'promo')),
  promo_deal_id uuid references public.promo_deals(id),
  bundle_count integer not null default 1,
  channel text not null default 'WhatsApp',
  regular_total_ngn numeric(12,2) not null,
  discount_ngn numeric(12,2) not null default 0,
  total_amount_ngn numeric(12,2) not null,
  amount_paid_ngn numeric(12,2) not null default 0,
  balance_due_ngn numeric(12,2) not null default 0,
  payment_status text not null check (payment_status in ('Paid', 'Partial', 'Credit')),
  payment_method text,
  delivery_status text not null default 'Pending' check (delivery_status in ('Pending', 'Delivered', 'Cancelled')),
  order_date date not null default current_date,
  recorded_by uuid references public.profiles(id),
  is_voided boolean not null default false,
  created_at timestamptz not null default now()
);

-- 1.9 Order Line Items (Exact Vanilla / Strawberry / Coconut Counts)
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid not null references public.products(id),
  quantity integer not null check (quantity > 0),
  unit_price_ngn numeric(12,2) not null,
  line_total_ngn numeric(12,2) not null
);

-- 1.10 Cash Inflow Payments (Upfront Sales + Credit Repayments)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references public.customers(id),
  order_id uuid references public.orders(id),
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank Transfer', 'POS')),
  payment_type text not null check (payment_type in ('order_upfront', 'credit_repayment')),
  note text,
  paid_at timestamptz not null default now(),
  recorded_by uuid references public.profiles(id)
);

-- 1.11 Expense Categories & Expenses (Raw Materials Spend + Operating)
create table if not exists public.expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  group_type text not null check (group_type in ('raw_material', 'operating')),
  is_active boolean not null default true
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references public.expense_categories(id),
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank Transfer', 'POS')),
  supplier text,
  quantity_note text,
  expense_date date not null default current_date,
  recorded_by uuid references public.profiles(id),
  is_voided boolean not null default false,
  created_at timestamptz not null default now()
);

-- 1.12 Offline Sync Idempotency Log (Prevents Double Stock Deduction on Retries)
create table if not exists public.sync_events (
  event_id uuid primary key,
  mutation_type text not null,
  actor_id uuid references public.profiles(id),
  processed_at timestamptz not null default now()
);

-- Useful Indexes
create index if not exists idx_orders_order_date on public.orders(order_date desc, created_at desc);
create index if not exists idx_orders_customer on public.orders(customer_id);
create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_payments_customer on public.payments(customer_id);
create index if not exists idx_payments_paid_at on public.payments(paid_at desc);
create index if not exists idx_expenses_date on public.expenses(expense_date desc);
create index if not exists idx_batches_product on public.production_batches(product_id);
create index if not exists idx_promo_deals_timeframe on public.promo_deals(is_active, starts_at, ends_at);

-- ----------------------------------------------------------------------------
-- 2. Auto-Create Profile Trigger for New Supabase Auth Users
--    First user created becomes 'owner'; subsequent users default to 'staff'
--    (unless raw_user_meta_data->>'role' is explicitly set to 'owner' or 'staff').
-- ----------------------------------------------------------------------------

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing_count integer;
  v_role text;
  v_name text;
begin
  select count(*) into v_existing_count from public.profiles;

  v_role := coalesce(
    nullif(new.raw_user_meta_data->>'role', ''),
    case when v_existing_count = 0 then 'owner' else 'staff' end
  );
  if v_role not in ('owner', 'staff') then
    v_role := 'staff';
  end if;

  v_name := coalesce(
    nullif(new.raw_user_meta_data->>'full_name', ''),
    split_part(coalesce(new.email, 'Team Member'), '@', 1)
  );

  insert into public.profiles (id, full_name, role, is_active)
  values (new.id, v_name, v_role, true)
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 3. Role Helper Functions & Row-Level Security (RLS)
-- ----------------------------------------------------------------------------

create or replace function public.is_active_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active = true
  );
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'owner' and is_active = true
  );
$$;

create or replace function public.is_promo_currently_active(
  p_is_active boolean,
  p_starts_at date,
  p_ends_at date,
  p_ref_date date default current_date
)
returns boolean
language sql
immutable
as $$
  select
    coalesce(p_is_active, false)
    and (p_starts_at is null or p_starts_at <= p_ref_date)
    and (p_ends_at is null or p_ends_at >= p_ref_date);
$$;

create or replace function public.deactivate_expired_promos()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.promo_deals
  set is_active = false
  where is_active = true
    and ends_at is not null
    and ends_at < current_date;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

grant execute on function public.deactivate_expired_promos() to authenticated;

alter table public.business_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.production_batches enable row level security;
alter table public.spoilage_logs enable row level security;
alter table public.promo_deals enable row level security;
alter table public.customers enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.payments enable row level security;
alter table public.expense_categories enable row level security;
alter table public.expenses enable row level security;
alter table public.sync_events enable row level security;

-- Business Settings (Owner Only)
drop policy if exists "owner_all_business_settings" on public.business_settings;
create policy "owner_all_business_settings"
  on public.business_settings for all
  using (public.is_owner())
  with check (public.is_owner());

-- Profiles (Active members can view team; Owner manages)
drop policy if exists "members_read_profiles" on public.profiles;
create policy "members_read_profiles"
  on public.profiles for select
  using (public.is_active_member());

drop policy if exists "owner_manage_profiles" on public.profiles;
create policy "owner_manage_profiles"
  on public.profiles for update
  using (public.is_owner())
  with check (public.is_owner());

-- Products (All members read; Owner updates pricing/stock)
drop policy if exists "members_read_products" on public.products;
create policy "members_read_products"
  on public.products for select
  using (public.is_active_member());

drop policy if exists "owner_write_products" on public.products;
create policy "owner_write_products"
  on public.products for all
  using (public.is_owner())
  with check (public.is_owner());

-- Production Batches & Spoilage Logs (Members read & insert)
drop policy if exists "members_read_batches" on public.production_batches;
create policy "members_read_batches"
  on public.production_batches for select
  using (public.is_active_member());

drop policy if exists "members_insert_batches" on public.production_batches;
create policy "members_insert_batches"
  on public.production_batches for insert
  with check (public.is_active_member());

drop policy if exists "owner_update_batches" on public.production_batches;
create policy "owner_update_batches"
  on public.production_batches for update
  using (public.is_owner());

drop policy if exists "members_read_spoilage" on public.spoilage_logs;
create policy "members_read_spoilage"
  on public.spoilage_logs for select
  using (public.is_active_member());

drop policy if exists "members_insert_spoilage" on public.spoilage_logs;
create policy "members_insert_spoilage"
  on public.spoilage_logs for insert
  with check (public.is_active_member());

-- Promo Deals (Owner full access; Staff read currently live deals only)
drop policy if exists "members_read_promos" on public.promo_deals;
create policy "members_read_promos"
  on public.promo_deals for select
  using (
    public.is_owner()
    or (
      public.is_active_member()
      and public.is_promo_currently_active(is_active, starts_at, ends_at, current_date)
    )
  );

drop policy if exists "owner_write_promos" on public.promo_deals;
create policy "owner_write_promos"
  on public.promo_deals for all
  using (public.is_owner())
  with check (public.is_owner());

-- Customers (All members read & insert; Owner can update)
drop policy if exists "members_read_customers" on public.customers;
create policy "members_read_customers"
  on public.customers for select
  using (public.is_active_member());

drop policy if exists "members_insert_customers" on public.customers;
create policy "members_insert_customers"
  on public.customers for insert
  with check (
    public.is_owner()
    or (public.is_active_member() and opening_debt_bf_ngn = 0 and current_balance_ngn = 0)
  );

drop policy if exists "owner_update_customers" on public.customers;
create policy "owner_update_customers"
  on public.customers for update
  using (public.is_owner());

-- Orders & Order Items (No hard delete; Members read, insert & update delivery)
drop policy if exists "members_read_orders" on public.orders;
create policy "members_read_orders"
  on public.orders for select
  using (public.is_active_member());

drop policy if exists "members_insert_orders" on public.orders;
create policy "members_insert_orders"
  on public.orders for insert
  with check (public.is_active_member());

drop policy if exists "members_update_orders" on public.orders;
create policy "members_update_orders"
  on public.orders for update
  using (public.is_active_member());

drop policy if exists "members_read_order_items" on public.order_items;
create policy "members_read_order_items"
  on public.order_items for select
  using (public.is_active_member());

drop policy if exists "members_insert_order_items" on public.order_items;
create policy "members_insert_order_items"
  on public.order_items for insert
  with check (public.is_active_member());

-- Payments (Members read & insert; no hard delete)
drop policy if exists "members_read_payments" on public.payments;
create policy "members_read_payments"
  on public.payments for select
  using (public.is_active_member());

drop policy if exists "members_insert_payments" on public.payments;
create policy "members_insert_payments"
  on public.payments for insert
  with check (public.is_active_member());

-- Expense Categories (Members read; Owner manages)
drop policy if exists "members_read_expense_categories" on public.expense_categories;
create policy "members_read_expense_categories"
  on public.expense_categories for select
  using (public.is_active_member());

drop policy if exists "owner_write_expense_categories" on public.expense_categories;
create policy "owner_write_expense_categories"
  on public.expense_categories for all
  using (public.is_owner())
  with check (public.is_owner());

-- Expenses (Owner reads all; Staff can insert daily expenses but cannot read Owner totals)
drop policy if exists "owner_read_expenses" on public.expenses;
create policy "owner_read_expenses"
  on public.expenses for select
  using (public.is_owner());

drop policy if exists "members_insert_expenses" on public.expenses;
create policy "members_insert_expenses"
  on public.expenses for insert
  with check (public.is_active_member());

drop policy if exists "owner_update_expenses" on public.expenses;
create policy "owner_update_expenses"
  on public.expenses for update
  using (public.is_owner());

-- Sync Events (Owner reads; inserts happen via RPC)
drop policy if exists "owner_read_sync_events" on public.sync_events;
create policy "owner_read_sync_events"
  on public.sync_events for select
  using (public.is_owner());

-- ----------------------------------------------------------------------------
-- 4. Atomic, Idempotent Sync RPC (Prevents Stock Overwrites Across 3 Devices)
-- ----------------------------------------------------------------------------

create or replace function public.rpc_apply_sync_event(
  p_event_id uuid,
  p_mutation_type text,
  p_payload jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid := auth.uid();
  v_role text;
  v_inserted uuid;
  v_item jsonb;
  v_order jsonb;
  v_promo jsonb;
  v_expense jsonb;
  v_category jsonb;
  v_order_id uuid;
  v_customer_id uuid;
  v_promo_id uuid;
  v_amount_paid numeric(12,2);
  v_balance_due numeric(12,2);
  v_order_date date;
  v_created_at timestamptz;
  v_paid_at timestamptz;
  v_qty integer;
  v_delta integer;
  v_batch_id uuid;
  v_product_id uuid;
  v_opening_debt numeric(12,2);
  v_starts_at date;
  v_ends_at date;
  v_promo_row record;
begin
  if v_actor is null then
    raise exception 'Authentication required';
  end if;

  select role into v_role
  from public.profiles
  where id = v_actor and is_active = true;

  if v_role is null then
    raise exception 'Active Creamies team profile required';
  end if;

  -- Auto-deactivate any promos whose timeframe has elapsed
  perform public.deactivate_expired_promos();

  -- Idempotency check: skip if this client event UUID was already processed
  insert into public.sync_events (event_id, mutation_type, actor_id)
  values (p_event_id, p_mutation_type, v_actor)
  on conflict (event_id) do nothing
  returning event_id into v_inserted;

  if v_inserted is null then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;

  -- 1. UPDATE_OPENING_SETTINGS (Owner Only)
  if p_mutation_type = 'UPDATE_OPENING_SETTINGS' then
    if v_role <> 'owner' then
      raise exception 'Only Owner can edit opening balances';
    end if;

    insert into public.business_settings (
      id, business_name, tagline, currency_code, opening_cash_ngn, cutover_date, updated_at
    )
    values (
      '00000000-0000-4000-8000-000000000001'::uuid,
      'Creamies',
      'Fresh & Tasty',
      'NGN',
      greatest(0, coalesce((p_payload->>'opening_cash_ngn')::numeric, 0)),
      coalesce((p_payload->>'cutover_date')::date, current_date),
      now()
    )
    on conflict (id) do update set
      opening_cash_ngn = excluded.opening_cash_ngn,
      cutover_date = excluded.cutover_date,
      updated_at = now();

    for v_item in select * from jsonb_array_elements(coalesce(p_payload->'stock_deltas', '[]'::jsonb))
    loop
      v_product_id := (v_item->>'product_id')::uuid;
      v_delta := coalesce((v_item->>'delta')::integer, 0);
      update public.products
      set
        opening_stock = greatest(0, coalesce((v_item->>'opening_stock')::integer, opening_stock)),
        stock_available = greatest(0, stock_available + v_delta)
      where id = v_product_id;
    end loop;

  -- 2. ADJUST_STOCK (Owner Only — applies atomic delta)
  elsif p_mutation_type = 'ADJUST_STOCK' then
    if v_role <> 'owner' then
      raise exception 'Only Owner can manually adjust stock';
    end if;

    v_product_id := (p_payload->>'product_id')::uuid;
    v_delta := coalesce((p_payload->>'delta')::integer, 0);

    update public.products
    set
      stock_available = greatest(0, stock_available + v_delta),
      opening_stock = greatest(0, coalesce((p_payload->>'opening_stock')::integer, opening_stock))
    where id = v_product_id;

  -- 3. UPDATE_PRODUCT (Owner Only — prices & low-stock threshold)
  elsif p_mutation_type = 'UPDATE_PRODUCT' then
    if v_role <> 'owner' then
      raise exception 'Only Owner can edit product pricing';
    end if;

    update public.products
    set
      retail_price_ngn = coalesce((p_payload->>'retail_price_ngn')::numeric, retail_price_ngn),
      wholesale_price_ngn = coalesce((p_payload->>'wholesale_price_ngn')::numeric, wholesale_price_ngn),
      low_stock_threshold = coalesce((p_payload->>'low_stock_threshold')::integer, low_stock_threshold)
    where id = (p_payload->>'product_id')::uuid;

  -- 4. ADD_BATCH (Owner & Staff — atomically adds produced qty to stock)
  elsif p_mutation_type = 'ADD_BATCH' then
    v_product_id := (p_payload->>'product_id')::uuid;
    v_qty := greatest(1, (p_payload->>'qty_produced')::integer);

    insert into public.production_batches (
      id, batch_code, product_id, qty_produced, qty_spoilt, production_date, notes, recorded_by
    )
    values (
      (p_payload->>'batch_id')::uuid,
      p_payload->>'batch_code',
      v_product_id,
      v_qty,
      0,
      coalesce((p_payload->>'production_date')::date, current_date),
      nullif(p_payload->>'notes', ''),
      v_actor
    )
    on conflict (id) do nothing;

    update public.products
    set stock_available = stock_available + v_qty
    where id = v_product_id;

  -- 5. LOG_SPOILAGE (Owner & Staff — atomically deducts spoilt qty)
  elsif p_mutation_type = 'LOG_SPOILAGE' then
    v_batch_id := (p_payload->>'batch_id')::uuid;
    v_product_id := (p_payload->>'product_id')::uuid;
    v_qty := greatest(1, (p_payload->>'qty_spoilt')::integer);

    insert into public.spoilage_logs (
      id, batch_id, product_id, qty_spoilt, reason, recorded_by, logged_at
    )
    values (
      (p_payload->>'spoilage_log_id')::uuid,
      v_batch_id,
      v_product_id,
      v_qty,
      coalesce(nullif(p_payload->>'reason', ''), 'Soured / Fermented'),
      v_actor,
      coalesce((p_payload->>'logged_at')::timestamptz, now())
    )
    on conflict (id) do nothing;

    update public.production_batches
    set qty_spoilt = qty_spoilt + v_qty
    where id = v_batch_id;

    update public.products
    set stock_available = greatest(0, stock_available - v_qty)
    where id = v_product_id;

  -- 6. UPSERT_PROMO (Owner Only — supports starts_at / ends_at time frame)
  elsif p_mutation_type = 'UPSERT_PROMO' then
    if v_role <> 'owner' then
      raise exception 'Only Owner can create or edit promo deals';
    end if;

    v_promo := p_payload->'promo';
    v_starts_at := nullif(v_promo->>'starts_at', '')::date;
    v_ends_at := nullif(v_promo->>'ends_at', '')::date;

    if v_starts_at is not null and v_ends_at is not null and v_ends_at < v_starts_at then
      raise exception 'Promo end date cannot be earlier than start date';
    end if;

    insert into public.promo_deals (
      id, name, promo_type, bundle_qty, regular_price_ngn, promo_price_ngn,
      eligible_product_ids, note, starts_at, ends_at, is_active, created_at
    )
    values (
      (v_promo->>'id')::uuid,
      v_promo->>'name',
      coalesce(v_promo->>'promo_type', 'bundle'),
      (v_promo->>'bundle_qty')::integer,
      (v_promo->>'regular_price_ngn')::numeric,
      (v_promo->>'promo_price_ngn')::numeric,
      coalesce(
        array(select jsonb_array_elements_text(v_promo->'eligible_product_ids')::uuid),
        '{}'::uuid[]
      ),
      nullif(v_promo->>'note', ''),
      v_starts_at,
      v_ends_at,
      case
        when v_ends_at is not null and v_ends_at < current_date then false
        else coalesce((v_promo->>'is_active')::boolean, true)
      end,
      coalesce((v_promo->>'created_at')::timestamptz, now())
    )
    on conflict (id) do update set
      name = excluded.name,
      promo_type = excluded.promo_type,
      bundle_qty = excluded.bundle_qty,
      regular_price_ngn = excluded.regular_price_ngn,
      promo_price_ngn = excluded.promo_price_ngn,
      eligible_product_ids = excluded.eligible_product_ids,
      note = excluded.note,
      starts_at = excluded.starts_at,
      ends_at = excluded.ends_at,
      is_active = excluded.is_active;

  -- 7. UPSERT_CUSTOMER (Owner can set Debt B/F; Staff can add ₦0 B/F customers)
  elsif p_mutation_type = 'UPSERT_CUSTOMER' then
    v_opening_debt := greatest(0, coalesce((p_payload->>'opening_debt_bf_ngn')::numeric, 0));
    if v_role <> 'owner' and v_opening_debt > 0 then
      raise exception 'Only Owner can add brought-forward Debt B/F';
    end if;

    insert into public.customers (
      id, name, phone, customer_type, address, opening_debt_bf_ngn, current_balance_ngn
    )
    values (
      (p_payload->>'customer_id')::uuid,
      p_payload->>'name',
      nullif(p_payload->>'phone', ''),
      coalesce(p_payload->>'customer_type', 'retail'),
      nullif(p_payload->>'address', ''),
      v_opening_debt,
      v_opening_debt
    )
    on conflict (id) do update set
      name = excluded.name,
      phone = excluded.phone,
      customer_type = excluded.customer_type,
      address = excluded.address;

  -- 8. CREATE_ORDER (Owner & Staff — atomic stock deduction + upfront cash + credit update)
  elsif p_mutation_type = 'CREATE_ORDER' then
    v_order := p_payload->'order';
    v_order_id := (v_order->>'id')::uuid;
    v_customer_id := nullif(v_order->>'customer_id', '')::uuid;
    v_promo_id := nullif(v_order->>'promo_deal_id', '')::uuid;
    v_amount_paid := greatest(0, coalesce((v_order->>'amount_paid_ngn')::numeric, 0));
    v_balance_due := greatest(0, coalesce((v_order->>'balance_due_ngn')::numeric, 0));
    v_order_date := coalesce((v_order->>'order_date')::date, current_date);
    v_created_at := coalesce((v_order->>'created_at')::timestamptz, now());

    if (v_order->>'pricing_mode') = 'promo' and v_promo_id is not null then
      select id, name, is_active, starts_at, ends_at
      into v_promo_row
      from public.promo_deals
      where id = v_promo_id;

      if v_promo_row is null then
        raise exception 'Selected promo deal does not exist';
      end if;

      if (v_promo_row.starts_at is not null and v_order_date < v_promo_row.starts_at)
         or (v_promo_row.ends_at is not null and v_order_date > v_promo_row.ends_at) then
        raise exception 'Promo "%" is outside its active timeframe for %', v_promo_row.name, v_order_date;
      end if;
    end if;

    insert into public.orders (
      id, order_code, customer_id, pricing_mode, promo_deal_id, bundle_count,
      channel, regular_total_ngn, discount_ngn, total_amount_ngn,
      amount_paid_ngn, balance_due_ngn, payment_status, payment_method,
      delivery_status, order_date, recorded_by, is_voided, created_at
    )
    values (
      v_order_id,
      v_order->>'order_code',
      v_customer_id,
      v_order->>'pricing_mode',
      v_promo_id,
      greatest(1, coalesce((v_order->>'bundle_count')::integer, 1)),
      coalesce(v_order->>'channel', 'WhatsApp'),
      (v_order->>'regular_total_ngn')::numeric,
      coalesce((v_order->>'discount_ngn')::numeric, 0),
      (v_order->>'total_amount_ngn')::numeric,
      v_amount_paid,
      v_balance_due,
      v_order->>'payment_status',
      nullif(v_order->>'payment_method', ''),
      coalesce(v_order->>'delivery_status', 'Pending'),
      v_order_date,
      v_actor,
      false,
      v_created_at
    )
    on conflict (id) do nothing;

    for v_item in select * from jsonb_array_elements(coalesce(p_payload->'items', '[]'::jsonb))
    loop
      v_product_id := (v_item->>'product_id')::uuid;
      v_qty := greatest(1, (v_item->>'quantity')::integer);

      insert into public.order_items (
        id, order_id, product_id, quantity, unit_price_ngn, line_total_ngn
      )
      values (
        (v_item->>'id')::uuid,
        v_order_id,
        v_product_id,
        v_qty,
        (v_item->>'unit_price_ngn')::numeric,
        (v_item->>'line_total_ngn')::numeric
      )
      on conflict (id) do nothing;

      update public.products
      set stock_available = greatest(0, stock_available - v_qty)
      where id = v_product_id;
    end loop;

    if v_amount_paid > 0 then
      insert into public.payments (
        customer_id, order_id, amount_ngn, payment_method, payment_type, note, paid_at, recorded_by
      )
      values (
        v_customer_id,
        v_order_id,
        v_amount_paid,
        coalesce(nullif(v_order->>'payment_method', ''), 'Cash'),
        'order_upfront',
        'Upfront payment for ' || (v_order->>'order_code'),
        (v_order_date::text || 'T' || to_char(v_created_at at time zone 'UTC', 'HH24:MI:SS"Z"'))::timestamptz,
        v_actor
      );
    end if;

    if v_balance_due > 0 and v_customer_id is not null then
      update public.customers
      set current_balance_ngn = current_balance_ngn + v_balance_due
      where id = v_customer_id;
    end if;

  -- 9. UPDATE_DELIVERY_STATUS (Owner & Staff)
  elsif p_mutation_type = 'UPDATE_DELIVERY_STATUS' then
    update public.orders
    set delivery_status = p_payload->>'delivery_status'
    where id = (p_payload->>'order_id')::uuid;

  -- 10. RECORD_REPAYMENT (Owner & Staff — reduces customer credit & adds cash inflow)
  elsif p_mutation_type = 'RECORD_REPAYMENT' then
    v_customer_id := (p_payload->>'customer_id')::uuid;
    v_amount_paid := greatest(0, (p_payload->>'amount_ngn')::numeric);
    v_paid_at := coalesce((p_payload->>'paid_at')::timestamptz, now());

    insert into public.payments (
      id, customer_id, amount_ngn, payment_method, payment_type, note, paid_at, recorded_by
    )
    values (
      (p_payload->>'payment_id')::uuid,
      v_customer_id,
      v_amount_paid,
      coalesce(nullif(p_payload->>'payment_method', ''), 'Cash'),
      'credit_repayment',
      nullif(p_payload->>'note', ''),
      v_paid_at,
      v_actor
    )
    on conflict (id) do nothing;

    update public.customers
    set current_balance_ngn = greatest(0, current_balance_ngn - v_amount_paid)
    where id = v_customer_id;

  -- 11. CREATE_EXPENSE (Owner & Staff)
  elsif p_mutation_type = 'CREATE_EXPENSE' then
    v_expense := p_payload->'expense';
    insert into public.expenses (
      id, category_id, amount_ngn, payment_method, supplier, quantity_note,
      expense_date, recorded_by, is_voided, created_at
    )
    values (
      (v_expense->>'id')::uuid,
      (v_expense->>'category_id')::uuid,
      (v_expense->>'amount_ngn')::numeric,
      v_expense->>'payment_method',
      nullif(v_expense->>'supplier', ''),
      nullif(v_expense->>'quantity_note', ''),
      coalesce((v_expense->>'expense_date')::date, current_date),
      v_actor,
      false,
      coalesce((v_expense->>'created_at')::timestamptz, now())
    )
    on conflict (id) do nothing;

  -- 12. UPSERT_EXPENSE_CATEGORY (Owner Only)
  elsif p_mutation_type = 'UPSERT_EXPENSE_CATEGORY' then
    if v_role <> 'owner' then
      raise exception 'Only Owner can manage expense categories';
    end if;

    v_category := p_payload->'category';
    insert into public.expense_categories (id, name, group_type, is_active)
    values (
      (v_category->>'id')::uuid,
      v_category->>'name',
      v_category->>'group_type',
      coalesce((v_category->>'is_active')::boolean, true)
    )
    on conflict (id) do update set
      name = excluded.name,
      group_type = excluded.group_type,
      is_active = excluded.is_active;

  else
    raise exception 'Unsupported sync mutation type: %', p_mutation_type;
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false);
end;
$$;

grant execute on function public.rpc_apply_sync_event(uuid, text, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Default Creamies Seed Data (Matches Deterministic Local Dexie Seed UUIDs)
-- ----------------------------------------------------------------------------

insert into public.business_settings (id, business_name, tagline, currency_code, opening_cash_ngn, cutover_date)
values (
  '00000000-0000-4000-8000-000000000001',
  'Creamies',
  'Fresh & Tasty',
  'NGN',
  0,
  current_date
)
on conflict (id) do nothing;

insert into public.products (id, name, flavor, size_label, retail_price_ngn, wholesale_price_ngn, opening_stock, stock_available, low_stock_threshold, is_active)
values
  ('00000000-0000-4000-8000-000000000201', 'Vanilla Yoghurt', 'Vanilla', '500ml', 1500, 1200, 0, 0, 15, true),
  ('00000000-0000-4000-8000-000000000202', 'Strawberry Yoghurt', 'Strawberry', '500ml', 1500, 1200, 0, 0, 15, true),
  ('00000000-0000-4000-8000-000000000203', 'Coconut Yoghurt', 'Coconut', '500ml', 1500, 1200, 0, 0, 12, true)
on conflict (id) do nothing;

insert into public.promo_deals (id, name, promo_type, bundle_qty, regular_price_ngn, promo_price_ngn, eligible_product_ids, note, is_active)
values
  (
    '00000000-0000-4000-8000-000000000301',
    '5-Pack Flash Sale',
    'bundle',
    5,
    7500,
    6500,
    array[
      '00000000-0000-4000-8000-000000000201'::uuid,
      '00000000-0000-4000-8000-000000000202'::uuid,
      '00000000-0000-4000-8000-000000000203'::uuid
    ],
    'Mix any 5 bottles (Vanilla, Strawberry, Coconut) — Save ₦1,000',
    true
  ),
  (
    '00000000-0000-4000-8000-000000000302',
    '10-Pack Family Deal',
    'bundle',
    10,
    15000,
    12500,
    array[
      '00000000-0000-4000-8000-000000000201'::uuid,
      '00000000-0000-4000-8000-000000000202'::uuid,
      '00000000-0000-4000-8000-000000000203'::uuid
    ],
    'Mix any 10 bottles (Vanilla, Strawberry, Coconut) — Save ₦2,500',
    true
  )
on conflict (id) do nothing;

insert into public.expense_categories (id, name, group_type, is_active)
values
  ('00000000-0000-4000-8000-000000000401', 'Fresh / Powdered Milk', 'raw_material', true),
  ('00000000-0000-4000-8000-000000000402', 'Starter Cultures & Sugar', 'raw_material', true),
  ('00000000-0000-4000-8000-000000000403', 'Vanilla, Strawberry & Coconut Flavors', 'raw_material', true),
  ('00000000-0000-4000-8000-000000000404', 'Bottles, Caps & Creamies Labels', 'raw_material', true),
  ('00000000-0000-4000-8000-000000000411', 'Generator Fuel & Cold Storage', 'operating', true),
  ('00000000-0000-4000-8000-000000000412', 'Delivery & Ice Packs', 'operating', true),
  ('00000000-0000-4000-8000-000000000413', 'Staff Wages', 'operating', true),
  ('00000000-0000-4000-8000-000000000414', 'Equipment & Maintenance', 'operating', true),
  ('00000000-0000-4000-8000-000000000415', 'Rent & Cleaning', 'operating', true),
  ('00000000-0000-4000-8000-000000000416', 'Marketing & Misc', 'operating', true)
on conflict (id) do nothing;
