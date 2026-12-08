import Dexie, { type EntityTable } from 'dexie';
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
  SyncQueueItem,
} from '../types/domain';

export class CreamiesDatabase extends Dexie {
  business_settings!: EntityTable<BusinessSettings, 'id'>;
  profiles!: EntityTable<Profile, 'id'>;
  products!: EntityTable<Product, 'id'>;
  production_batches!: EntityTable<ProductionBatch, 'id'>;
  spoilage_logs!: EntityTable<SpoilageLog, 'id'>;
  promo_deals!: EntityTable<PromoDeal, 'id'>;
  customers!: EntityTable<Customer, 'id'>;
  orders!: EntityTable<Order, 'id'>;
  order_items!: EntityTable<OrderItem, 'id'>;
  payments!: EntityTable<Payment, 'id'>;
  expense_categories!: EntityTable<ExpenseCategory, 'id'>;
  expenses!: EntityTable<Expense, 'id'>;
  sync_queue!: EntityTable<SyncQueueItem, 'id'>;

  constructor() {
    super('creamies_pwa_db');

    this.version(1).stores({
      business_settings: 'id',
      profiles: 'id, role, is_active',
      products: 'id, flavor, is_active',
      production_batches: 'id, &batch_code, product_id, production_date',
      spoilage_logs: 'id, batch_id, product_id, logged_at',
      promo_deals: 'id, promo_type, is_active',
      customers: 'id, name, customer_type, current_balance_ngn',
      orders: 'id, &order_code, customer_id, pricing_mode, payment_status, delivery_status, order_date, is_voided',
      order_items: 'id, order_id, product_id',
      payments: 'id, customer_id, order_id, payment_type, paid_at',
      expense_categories: 'id, group_type, is_active',
      expenses: 'id, category_id, expense_date, is_voided',
      sync_queue: 'id, status, mutation_type, created_at',
    });

    this.version(2).stores({
      orders: 'id, &order_code, customer_id, pricing_mode, payment_status, delivery_status, order_date, is_voided, created_at',
    });

    this.version(3).stores({
      promo_deals: 'id, promo_type, is_active, starts_at, ends_at',
    });
  }
}

export const db = new CreamiesDatabase();
