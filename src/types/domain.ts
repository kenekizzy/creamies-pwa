export type UserRole = 'owner' | 'staff';

export type PaymentMethod = 'Cash' | 'Bank Transfer' | 'POS';

export type PricingMode = 'retail' | 'wholesale' | 'promo';

export type OrderChannel = 'Walk-in' | 'WhatsApp' | 'Phone' | 'Wholesale Shop';

export type PaymentStatus = 'Paid' | 'Partial' | 'Credit';

export type DeliveryStatus = 'Pending' | 'Delivered' | 'Cancelled';

export type CustomerType = 'retail' | 'wholesale';

export type ExpenseGroupType = 'raw_material' | 'operating';

export type PromoType = 'bundle' | 'unit_discount';

export type PromoLifecycleStatus = 'live' | 'scheduled' | 'expired' | 'paused';

export type ScreenId =
  | 'dashboard'
  | 'new-sale'
  | 'orders'
  | 'inventory'
  | 'credit'
  | 'expenses'
  | 'promos'
  | 'setup';

export interface BusinessSettings {
  id: string;
  business_name: string;
  tagline: string;
  currency_code: 'NGN';
  opening_cash_ngn: number;
  cutover_date: string;
  updated_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  name: string;
  flavor: string;
  size_label: string;
  retail_price_ngn: number;
  wholesale_price_ngn: number;
  opening_stock: number;
  stock_available: number;
  low_stock_threshold: number;
  is_active: boolean;
  created_at: string;
}

export interface ProductionBatch {
  id: string;
  batch_code: string;
  product_id: string;
  qty_produced: number;
  qty_spoilt: number;
  production_date: string;
  notes?: string;
  recorded_by?: string;
  created_at: string;
}

export interface SpoilageLog {
  id: string;
  batch_id: string;
  product_id: string;
  qty_spoilt: number;
  reason: string;
  recorded_by?: string;
  logged_at: string;
}

export interface PromoDeal {
  id: string;
  name: string;
  promo_type: PromoType;
  bundle_qty: number;
  regular_price_ngn: number;
  promo_price_ngn: number;
  eligible_product_ids: string[];
  note?: string;
  starts_at?: string;
  ends_at?: string;
  is_active: boolean;
  created_at: string;
}

export interface Customer {
  id: string;
  name: string;
  phone?: string;
  customer_type: CustomerType;
  address?: string;
  opening_debt_bf_ngn: number;
  current_balance_ngn: number;
  created_at: string;
}

export interface Order {
  id: string;
  order_code: string;
  customer_id?: string;
  pricing_mode: PricingMode;
  promo_deal_id?: string;
  bundle_count: number;
  channel: OrderChannel;
  regular_total_ngn: number;
  discount_ngn: number;
  total_amount_ngn: number;
  amount_paid_ngn: number;
  balance_due_ngn: number;
  payment_status: PaymentStatus;
  payment_method?: PaymentMethod;
  delivery_status: DeliveryStatus;
  order_date: string;
  recorded_by?: string;
  is_voided: boolean;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price_ngn: number;
  line_total_ngn: number;
}

export interface Payment {
  id: string;
  customer_id?: string;
  order_id?: string;
  amount_ngn: number;
  payment_method: PaymentMethod;
  payment_type: 'order_upfront' | 'credit_repayment';
  note?: string;
  paid_at: string;
  recorded_by?: string;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  group_type: ExpenseGroupType;
  is_active: boolean;
}

export interface Expense {
  id: string;
  category_id: string;
  amount_ngn: number;
  payment_method: PaymentMethod;
  supplier?: string;
  quantity_note?: string;
  expense_date: string;
  recorded_by?: string;
  is_voided: boolean;
  created_at: string;
}

export type SyncMutationType =
  | 'UPDATE_OPENING_SETTINGS'
  | 'CREATE_PRODUCT'
  | 'UPDATE_PRODUCT'
  | 'ADJUST_STOCK'
  | 'ADD_BATCH'
  | 'LOG_SPOILAGE'
  | 'UPSERT_PROMO'
  | 'UPSERT_CUSTOMER'
  | 'CREATE_ORDER'
  | 'UPDATE_ORDER'
  | 'VOID_ORDER'
  | 'UPDATE_DELIVERY_STATUS'
  | 'RECORD_REPAYMENT'
  | 'CREATE_EXPENSE'
  | 'VOID_EXPENSE'
  | 'UPSERT_EXPENSE_CATEGORY';

export interface SyncQueueItem {
  id: string;
  mutation_type: SyncMutationType;
  payload: Record<string, unknown>;
  status: 'pending' | 'syncing' | 'synced' | 'failed';
  attempts: number;
  last_error?: string;
  created_at: string;
  synced_at?: string;
}
