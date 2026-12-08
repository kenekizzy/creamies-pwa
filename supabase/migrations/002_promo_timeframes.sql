-- ============================================================================
-- Creamies PWA — Migration 002: Time-Framed Promotional Sales & Auto-Expiry
-- Run this in Supabase SQL Editor if you already ran 001_initial_schema.sql.
-- ============================================================================

-- 1. Add optional start & end dates to promo_deals
alter table public.promo_deals
  add column if not exists starts_at date,
  add column if not exists ends_at date;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'promo_deals_timeframe_valid'
  ) then
    alter table public.promo_deals
      add constraint promo_deals_timeframe_valid
      check (ends_at is null or starts_at is null or ends_at >= starts_at);
  end if;
end $$;

create index if not exists idx_promo_deals_timeframe
  on public.promo_deals(is_active, starts_at, ends_at);

-- 2. Helper: check whether a promo is live on a given date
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

-- 3. Deactivate any promo deals whose end date has passed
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

-- 4. Update Staff RLS policy so Staff only see currently live promos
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

-- 5. Update rpc_apply_sync_event to persist starts_at / ends_at and enforce active timeframes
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

  -- 2. ADJUST_STOCK (Owner Only)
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

  -- 3. UPDATE_PRODUCT (Owner Only)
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

  -- 4. ADD_BATCH (Owner & Staff)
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

  -- 5. LOG_SPOILAGE (Owner & Staff)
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

  -- 7. UPSERT_CUSTOMER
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

  -- 8. CREATE_ORDER (validates promo timeframe against order_date)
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

      -- Allow orders whose order_date falls within the promo timeframe (and wasn't manually paused)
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

  -- 9. UPDATE_DELIVERY_STATUS
  elsif p_mutation_type = 'UPDATE_DELIVERY_STATUS' then
    update public.orders
    set delivery_status = p_payload->>'delivery_status'
    where id = (p_payload->>'order_id')::uuid;

  -- 10. RECORD_REPAYMENT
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

  -- 11. CREATE_EXPENSE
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

  -- 12. UPSERT_EXPENSE_CATEGORY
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
