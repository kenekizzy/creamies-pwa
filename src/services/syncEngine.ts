import { db } from '../db/dexieDb';
import { isSupabaseConfigured, supabase } from './supabaseClient';
import type {
  BusinessSettings,
  Customer,
  Expense,
  ExpenseCategory,
  Order,
  OrderItem,
  Payment,
  Product,
  ProductionBatch,
  Profile,
  PromoDeal,
  SpoilageLog,
  UserRole,
} from '../types/domain';

const LAST_SYNC_KEY = 'creamies_last_synced_at';

export interface SyncStatusSnapshot {
  isSyncing: boolean;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export interface SyncResult {
  pushed: number;
  pulled: boolean;
  error?: string;
}

type SyncListener = (status: SyncStatusSnapshot) => void;

const listeners = new Set<SyncListener>();
let currentStatus: SyncStatusSnapshot = {
  isSyncing: false,
  lastSyncedAt: readLastSyncedAt(),
  lastError: null,
};
let activeSyncPromise: Promise<SyncResult> | null = null;
let backgroundTimer: number | null = null;

function readLastSyncedAt(): string | null {
  try {
    return localStorage.getItem(LAST_SYNC_KEY);
  } catch {
    return null;
  }
}

function writeLastSyncedAt(iso: string): void {
  try {
    localStorage.setItem(LAST_SYNC_KEY, iso);
  } catch {
    // Ignore restricted storage
  }
}

function updateStatus(patch: Partial<SyncStatusSnapshot>): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const listener of listeners) {
    listener(currentStatus);
  }
}

export function getSyncStatus(): SyncStatusSnapshot {
  return currentStatus;
}

export function subscribeSyncStatus(listener: SyncListener): () => void {
  listeners.add(listener);
  listener(currentStatus);
  return () => {
    listeners.delete(listener);
  };
}

function toNum(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export async function flushSyncQueue(): Promise<{ pushed: number; remaining: number; error?: string }> {
  if (!isSupabaseConfigured || !supabase) {
    const remaining = await db.sync_queue.where('status').anyOf(['pending', 'failed']).count();
    return { pushed: 0, remaining };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const remaining = await db.sync_queue.where('status').anyOf(['pending', 'failed']).count();
    return { pushed: 0, remaining };
  }

  const queued = await db.sync_queue
    .where('status')
    .anyOf(['pending', 'failed'])
    .sortBy('created_at');

  let pushed = 0;
  let lastError: string | undefined;

  for (const item of queued) {
    await db.sync_queue.update(item.id, { status: 'syncing' });

    const { error } = await supabase.rpc('rpc_apply_sync_event', {
      p_event_id: item.id,
      p_mutation_type: item.mutation_type,
      p_payload: item.payload,
    });

    if (error) {
      lastError = error.message;
      await db.sync_queue.update(item.id, {
        status: 'failed',
        attempts: item.attempts + 1,
        last_error: error.message,
      });
      // Stop processing further mutations to preserve causal order
      break;
    }

    await db.sync_queue.update(item.id, {
      status: 'synced',
      synced_at: new Date().toISOString(),
      last_error: undefined,
    });
    pushed += 1;
  }

  const remaining = await db.sync_queue.where('status').anyOf(['pending', 'failed']).count();
  return { pushed, remaining, error: lastError };
}

export async function pullCloudSnapshot(role: UserRole): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

  // Never overwrite local tables while unsynced offline mutations remain
  const pendingCount = await db.sync_queue.where('status').anyOf(['pending', 'failed']).count();
  if (pendingCount > 0) return false;

  // Auto-deactivate any expired promos in Supabase before pulling fresh snapshot
  await supabase.rpc('deactivate_expired_promos');

  const isOwner = role === 'owner';

  const [
    settingsRes,
    profilesRes,
    productsRes,
    batchesRes,
    spoilageRes,
    promosRes,
    customersRes,
    ordersRes,
    orderItemsRes,
    paymentsRes,
    categoriesRes,
    expensesRes,
  ] = await Promise.all([
    isOwner ? supabase.from('business_settings').select('*') : Promise.resolve({ data: null, error: null }),
    supabase.from('profiles').select('*'),
    supabase.from('products').select('*'),
    supabase.from('production_batches').select('*'),
    supabase.from('spoilage_logs').select('*'),
    supabase.from('promo_deals').select('*'),
    supabase.from('customers').select('*'),
    supabase.from('orders').select('*'),
    supabase.from('order_items').select('*'),
    supabase.from('payments').select('*'),
    supabase.from('expense_categories').select('*'),
    isOwner ? supabase.from('expenses').select('*') : Promise.resolve({ data: null, error: null }),
  ]);

  const firstError = [
    settingsRes.error,
    profilesRes.error,
    productsRes.error,
    batchesRes.error,
    spoilageRes.error,
    promosRes.error,
    customersRes.error,
    ordersRes.error,
    orderItemsRes.error,
    paymentsRes.error,
    categoriesRes.error,
    expensesRes.error,
  ].find(Boolean);

  if (firstError) {
    throw new Error(firstError.message);
  }

  await db.transaction(
    'rw',
    [
      db.business_settings,
      db.profiles,
      db.products,
      db.production_batches,
      db.spoilage_logs,
      db.promo_deals,
      db.customers,
      db.orders,
      db.order_items,
      db.payments,
      db.expense_categories,
      db.expenses,
    ],
    async () => {
      if (isOwner && settingsRes.data) {
        const mapped: BusinessSettings[] = settingsRes.data.map((r) => ({
          id: String(r.id),
          business_name: String(r.business_name),
          tagline: String(r.tagline),
          currency_code: 'NGN',
          opening_cash_ngn: toNum(r.opening_cash_ngn),
          cutover_date: String(r.cutover_date),
          updated_at: String(r.updated_at),
        }));
        await db.business_settings.clear();
        if (mapped.length > 0) await db.business_settings.bulkPut(mapped);
      }

      if (profilesRes.data) {
        const mapped: Profile[] = profilesRes.data.map((r) => ({
          id: String(r.id),
          full_name: String(r.full_name),
          role: r.role === 'owner' ? 'owner' : 'staff',
          is_active: Boolean(r.is_active),
          created_at: String(r.created_at),
        }));
        await db.profiles.clear();
        if (mapped.length > 0) await db.profiles.bulkPut(mapped);
      }

      if (productsRes.data) {
        const mapped: Product[] = productsRes.data.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          flavor: String(r.flavor),
          size_label: String(r.size_label),
          retail_price_ngn: toNum(r.retail_price_ngn),
          wholesale_price_ngn: toNum(r.wholesale_price_ngn),
          opening_stock: toNum(r.opening_stock),
          stock_available: toNum(r.stock_available),
          low_stock_threshold: toNum(r.low_stock_threshold),
          is_active: Boolean(r.is_active),
          created_at: String(r.created_at),
        }));
        await db.products.clear();
        if (mapped.length > 0) await db.products.bulkPut(mapped);
      }

      if (batchesRes.data) {
        const mapped: ProductionBatch[] = batchesRes.data.map((r) => ({
          id: String(r.id),
          batch_code: String(r.batch_code),
          product_id: String(r.product_id),
          qty_produced: toNum(r.qty_produced),
          qty_spoilt: toNum(r.qty_spoilt),
          production_date: String(r.production_date),
          notes: r.notes ? String(r.notes) : undefined,
          recorded_by: r.recorded_by ? String(r.recorded_by) : undefined,
          created_at: String(r.created_at),
        }));
        await db.production_batches.clear();
        if (mapped.length > 0) await db.production_batches.bulkPut(mapped);
      }

      if (spoilageRes.data) {
        const mapped: SpoilageLog[] = spoilageRes.data.map((r) => ({
          id: String(r.id),
          batch_id: String(r.batch_id),
          product_id: String(r.product_id),
          qty_spoilt: toNum(r.qty_spoilt),
          reason: String(r.reason),
          recorded_by: r.recorded_by ? String(r.recorded_by) : undefined,
          logged_at: String(r.logged_at),
        }));
        await db.spoilage_logs.clear();
        if (mapped.length > 0) await db.spoilage_logs.bulkPut(mapped);
      }

      if (promosRes.data) {
        const mapped: PromoDeal[] = promosRes.data.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          promo_type: r.promo_type === 'unit_discount' ? 'unit_discount' : 'bundle',
          bundle_qty: toNum(r.bundle_qty, 1),
          regular_price_ngn: toNum(r.regular_price_ngn),
          promo_price_ngn: toNum(r.promo_price_ngn),
          eligible_product_ids: Array.isArray(r.eligible_product_ids)
            ? r.eligible_product_ids.map(String)
            : [],
          note: r.note ? String(r.note) : undefined,
          starts_at: r.starts_at ? String(r.starts_at) : undefined,
          ends_at: r.ends_at ? String(r.ends_at) : undefined,
          is_active: Boolean(r.is_active),
          created_at: String(r.created_at),
        }));
        await db.promo_deals.clear();
        if (mapped.length > 0) await db.promo_deals.bulkPut(mapped);
      }

      if (customersRes.data) {
        const mapped: Customer[] = customersRes.data.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          phone: r.phone ? String(r.phone) : undefined,
          customer_type: r.customer_type === 'wholesale' ? 'wholesale' : 'retail',
          address: r.address ? String(r.address) : undefined,
          opening_debt_bf_ngn: toNum(r.opening_debt_bf_ngn),
          current_balance_ngn: toNum(r.current_balance_ngn),
          created_at: String(r.created_at),
        }));
        await db.customers.clear();
        if (mapped.length > 0) await db.customers.bulkPut(mapped);
      }

      if (ordersRes.data) {
        const mapped: Order[] = ordersRes.data.map((r) => ({
          id: String(r.id),
          order_code: String(r.order_code),
          customer_id: r.customer_id ? String(r.customer_id) : undefined,
          pricing_mode:
            r.pricing_mode === 'wholesale' || r.pricing_mode === 'promo'
              ? r.pricing_mode
              : 'retail',
          promo_deal_id: r.promo_deal_id ? String(r.promo_deal_id) : undefined,
          bundle_count: toNum(r.bundle_count, 1),
          channel: r.channel as Order['channel'],
          regular_total_ngn: toNum(r.regular_total_ngn),
          discount_ngn: toNum(r.discount_ngn),
          total_amount_ngn: toNum(r.total_amount_ngn),
          amount_paid_ngn: toNum(r.amount_paid_ngn),
          balance_due_ngn: toNum(r.balance_due_ngn),
          payment_status: r.payment_status as Order['payment_status'],
          payment_method: r.payment_method ? (r.payment_method as Order['payment_method']) : undefined,
          delivery_status: r.delivery_status as Order['delivery_status'],
          order_date: String(r.order_date),
          recorded_by: r.recorded_by ? String(r.recorded_by) : undefined,
          is_voided: Boolean(r.is_voided),
          created_at: String(r.created_at),
        }));
        await db.orders.clear();
        if (mapped.length > 0) await db.orders.bulkPut(mapped);
      }

      if (orderItemsRes.data) {
        const mapped: OrderItem[] = orderItemsRes.data.map((r) => ({
          id: String(r.id),
          order_id: String(r.order_id),
          product_id: String(r.product_id),
          quantity: toNum(r.quantity),
          unit_price_ngn: toNum(r.unit_price_ngn),
          line_total_ngn: toNum(r.line_total_ngn),
        }));
        await db.order_items.clear();
        if (mapped.length > 0) await db.order_items.bulkPut(mapped);
      }

      if (paymentsRes.data) {
        const mapped: Payment[] = paymentsRes.data.map((r) => ({
          id: String(r.id),
          customer_id: r.customer_id ? String(r.customer_id) : undefined,
          order_id: r.order_id ? String(r.order_id) : undefined,
          amount_ngn: toNum(r.amount_ngn),
          payment_method: r.payment_method as Payment['payment_method'],
          payment_type:
            r.payment_type === 'credit_repayment' ? 'credit_repayment' : 'order_upfront',
          note: r.note ? String(r.note) : undefined,
          paid_at: String(r.paid_at),
          recorded_by: r.recorded_by ? String(r.recorded_by) : undefined,
        }));
        await db.payments.clear();
        if (mapped.length > 0) await db.payments.bulkPut(mapped);
      }

      if (categoriesRes.data) {
        const mapped: ExpenseCategory[] = categoriesRes.data.map((r) => ({
          id: String(r.id),
          name: String(r.name),
          group_type: r.group_type === 'raw_material' ? 'raw_material' : 'operating',
          is_active: Boolean(r.is_active),
        }));
        await db.expense_categories.clear();
        if (mapped.length > 0) await db.expense_categories.bulkPut(mapped);
      }

      if (isOwner && expensesRes.data) {
        const mapped: Expense[] = expensesRes.data.map((r) => ({
          id: String(r.id),
          category_id: String(r.category_id),
          amount_ngn: toNum(r.amount_ngn),
          payment_method: r.payment_method as Expense['payment_method'],
          supplier: r.supplier ? String(r.supplier) : undefined,
          quantity_note: r.quantity_note ? String(r.quantity_note) : undefined,
          expense_date: String(r.expense_date),
          recorded_by: r.recorded_by ? String(r.recorded_by) : undefined,
          is_voided: Boolean(r.is_voided),
          created_at: String(r.created_at),
        }));
        await db.expenses.clear();
        if (mapped.length > 0) await db.expenses.bulkPut(mapped);
      }
    }
  );

  return true;
}

export function syncNow(role: UserRole): Promise<SyncResult> {
  if (!isSupabaseConfigured || !supabase) {
    return Promise.resolve({ pushed: 0, pulled: false });
  }
  if (activeSyncPromise) {
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    updateStatus({ isSyncing: true, lastError: null });
    try {
      const flushResult = await flushSyncQueue();
      if (flushResult.error) {
        updateStatus({ isSyncing: false, lastError: flushResult.error });
        return { pushed: flushResult.pushed, pulled: false, error: flushResult.error };
      }

      const pulled = await pullCloudSnapshot(role);
      const now = new Date().toISOString();
      writeLastSyncedAt(now);
      updateStatus({ isSyncing: false, lastSyncedAt: now, lastError: null });
      return { pushed: flushResult.pushed, pulled };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Sync failed.';
      updateStatus({ isSyncing: false, lastError: message });
      return { pushed: 0, pulled: false, error: message };
    } finally {
      activeSyncPromise = null;
    }
  })();

  return activeSyncPromise;
}

export function scheduleBackgroundSync(role: UserRole): void {
  if (!isSupabaseConfigured || !supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  if (backgroundTimer !== null) {
    window.clearTimeout(backgroundTimer);
  }
  backgroundTimer = window.setTimeout(() => {
    backgroundTimer = null;
    void syncNow(role);
  }, 700);
}
