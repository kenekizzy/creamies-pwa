import { db } from '../db/dexieDb';
import { ensureDatabaseSeeded, SEED_IDS } from '../db/seed';
import { isPromoLiveOnDate, toIsoDate } from './calculations';
import type {
  BusinessSettings,
  Customer,
  CustomerType,
  DeliveryStatus,
  Expense,
  ExpenseCategory,
  ExpenseGroupType,
  Order,
  OrderChannel,
  OrderItem,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PricingMode,
  Product,
  ProductionBatch,
  Profile,
  PromoDeal,
  PromoType,
  SpoilageLog,
  SyncMutationType,
  SyncQueueItem,
} from '../types/domain';

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildSyncItem(
  mutation_type: SyncMutationType,
  payload: Record<string, unknown>
): SyncQueueItem {
  return {
    id: createId(),
    mutation_type,
    payload,
    status: 'pending',
    attempts: 0,
    created_at: new Date().toISOString(),
  };
}

export function generateBatchCode(productionDate: string, existingCodes: string[]): string {
  const parts = productionDate.split('-');
  const ddmm = parts.length === 3 ? `${parts[2]}${parts[1]}` : '0000';
  const prefix = `CRM-${ddmm}-`;
  const existingSet = new Set(existingCodes.map((c) => c.toUpperCase()));

  for (let i = 0; i < 26; i += 1) {
    const letter = String.fromCharCode(65 + i);
    const candidate = `${prefix}${letter}`;
    if (!existingSet.has(candidate)) {
      return candidate;
    }
  }
  return `${prefix}${Date.now().toString().slice(-3)}`;
}

async function generateOrderCode(): Promise<string> {
  const count = await db.orders.count();
  let seq = count + 1;
  while (true) {
    const candidate = `ORD-${String(seq).padStart(3, '0')}`;
    const exists = await db.orders.where('order_code').equals(candidate).first();
    if (!exists) return candidate;
    seq += 1;
  }
}

export interface UpdateProductStockInput {
  productId: string;
  newStockAvailable: number;
  updateOpeningStock?: boolean;
  retailPriceNgn?: number;
  wholesalePriceNgn?: number;
  lowStockThreshold?: number;
  note?: string;
}

export interface CreateProductInput {
  flavor: string;
  sizeLabel: string;
  retailPriceNgn: number;
  wholesalePriceNgn: number;
  openingStock?: number;
  lowStockThreshold?: number;
}

export interface SaveOpeningBalancesInput {
  openingCashNgn: number;
  cutoverDate: string;
  openingStockByProductId: Record<string, number>;
}

export interface AddProductionBatchInput {
  productId: string;
  batchCode: string;
  qtyProduced: number;
  productionDate: string;
  notes?: string;
  recordedBy?: string;
}

export interface LogBatchSpoilageInput {
  batchId: string;
  qtySpoilt: number;
  reason: string;
  recordedBy?: string;
}

export interface CreateCustomerInput {
  name: string;
  phone?: string;
  customerType: CustomerType;
  address?: string;
  openingDebtBfNgn?: number;
}

export interface CreateOrderInput {
  customerId?: string;
  pricingMode: PricingMode;
  promoDealId?: string;
  bundleCount?: number;
  channel: OrderChannel;
  orderDate: string;
  items: Array<{ productId: string; quantity: number }>;
  paymentStatus: PaymentStatus;
  partialAmountNgn?: number;
  paymentMethod?: PaymentMethod;
  recordedBy?: string;
}

export interface UpdateOrderInput {
  orderId: string;
  customerMode: 'keep' | 'rename' | 'switch' | 'clear';
  customerId?: string;
  customerName?: string;
  paymentStatus: PaymentStatus;
  partialAmountNgn?: number;
  paymentMethod?: PaymentMethod;
  recordedBy?: string;
}

export interface RecordRepaymentInput {
  customerId: string;
  amountNgn: number;
  paymentMethod: PaymentMethod;
  note?: string;
  paidDate?: string;
  recordedBy?: string;
}

export interface CreatePromoDealInput {
  name: string;
  promoType?: PromoType;
  bundleQty: number;
  promoPriceNgn: number;
  regularPriceNgn: number;
  eligibleProductIds: string[];
  note?: string;
  startsAt?: string;
  endsAt?: string;
}

export interface UpdatePromoDealInput {
  promoId: string;
  name: string;
  bundleQty: number;
  promoPriceNgn: number;
  regularPriceNgn: number;
  eligibleProductIds?: string[];
  note?: string;
  startsAt?: string;
  endsAt?: string;
  isActive?: boolean;
}

export interface CreateExpenseInput {
  categoryId: string;
  amountNgn: number;
  paymentMethod: PaymentMethod;
  supplier?: string;
  quantityNote?: string;
  expenseDate: string;
  recordedBy?: string;
}

export interface CreateExpenseCategoryInput {
  name: string;
  groupType: ExpenseGroupType;
}

/**
 * Local-first repository facade over Dexie (IndexedDB).
 * Every mutation runs inside a Dexie transaction and enqueues an idempotent
 * delta event into `sync_queue` for Phase 6 Supabase cloud sync.
 */
export const dataRepo = {
  async init(): Promise<void> {
    await ensureDatabaseSeeded();
    await this.deactivateExpiredPromos();
  },

  /**
   * Automatically mark any promo deal whose end date has passed as inactive locally.
   */
  async deactivateExpiredPromos(): Promise<number> {
    const today = toIsoDate(new Date());
    let deactivated = 0;
    await db.transaction('rw', [db.promo_deals], async () => {
      const allPromos = await db.promo_deals.toArray();
      for (const promo of allPromos) {
        if (promo.is_active && promo.ends_at && promo.ends_at < today) {
          await db.promo_deals.update(promo.id, { is_active: false });
          deactivated += 1;
        }
      }
    });
    return deactivated;
  },

  async getBusinessSettings(): Promise<BusinessSettings | undefined> {
    return db.business_settings.toCollection().first();
  },

  async getProfiles(): Promise<Profile[]> {
    return db.profiles.toArray();
  },

  async getProducts(): Promise<Product[]> {
    return db.products.toArray();
  },

  async getPromoDeals(): Promise<PromoDeal[]> {
    return db.promo_deals.toArray();
  },

  async getExpenseCategories(): Promise<ExpenseCategory[]> {
    return db.expense_categories.toArray();
  },

  async getPendingSyncCount(): Promise<number> {
    return db.sync_queue.where('status').equals('pending').count();
  },

  /**
   * Create a new yoghurt product SKU (flavor + size, e.g. Vanilla 1L or Mango 500ml).
   */
  async createProduct(input: CreateProductInput): Promise<Product> {
    const flavor = input.flavor.trim();
    const sizeLabel = input.sizeLabel.trim() || '500ml';
    if (!flavor) throw new Error('Flavor name is required.');

    const retail = Math.max(100, Math.round(input.retailPriceNgn));
    const wholesale = Math.max(100, Math.round(input.wholesalePriceNgn));
    const opening = Math.max(0, Math.round(input.openingStock ?? 0));
    const threshold = Math.max(0, Math.round(input.lowStockThreshold ?? 12));

    return db.transaction('rw', [db.products, db.sync_queue], async () => {
      const existingAll = await db.products.toArray();
      const duplicate = existingAll.find(
        (p) =>
          p.flavor.toLowerCase() === flavor.toLowerCase() &&
          p.size_label.toLowerCase() === sizeLabel.toLowerCase()
      );
      if (duplicate) {
        throw new Error(`${flavor} (${sizeLabel}) already exists in your catalog.`);
      }

      const product: Product = {
        id: createId(),
        name: `${flavor} Yoghurt`,
        flavor,
        size_label: sizeLabel,
        retail_price_ngn: retail,
        wholesale_price_ngn: wholesale,
        opening_stock: opening,
        stock_available: opening,
        low_stock_threshold: threshold,
        is_active: true,
        created_at: new Date().toISOString(),
      };

      await db.products.add(product);
      await db.sync_queue.add(buildSyncItem('CREATE_PRODUCT', { product }));
      return product;
    });
  },

  /**
   * Archive or reactivate a product SKU (Owner only).
   */
  async toggleProductActive(productId: string): Promise<Product> {
    return db.transaction('rw', [db.products, db.sync_queue], async () => {
      const existing = await db.products.get(productId);
      if (!existing) throw new Error('Product not found.');

      const updated: Product = { ...existing, is_active: !existing.is_active };
      await db.products.put(updated);
      await db.sync_queue.add(
        buildSyncItem('UPDATE_PRODUCT', {
          product_id: updated.id,
          is_active: updated.is_active,
        })
      );
      return updated;
    });
  },

  /**
   * Update available stock (and optionally opening stock / pricing / low-stock threshold)
   * for a single flavor product.
   */
  async updateProductStock(input: UpdateProductStockInput): Promise<Product> {
    const sanitizedStock = Math.max(0, Math.round(input.newStockAvailable));

    return db.transaction('rw', [db.products, db.sync_queue], async () => {
      const existing = await db.products.get(input.productId);
      if (!existing) {
        throw new Error('Product not found.');
      }

      const delta = sanitizedStock - existing.stock_available;
      const nextOpeningStock = input.updateOpeningStock
        ? Math.max(0, existing.opening_stock + delta)
        : existing.opening_stock;

      const updated: Product = {
        ...existing,
        stock_available: sanitizedStock,
        opening_stock: nextOpeningStock,
        retail_price_ngn:
          input.retailPriceNgn !== undefined
            ? Math.max(0, Math.round(input.retailPriceNgn))
            : existing.retail_price_ngn,
        wholesale_price_ngn:
          input.wholesalePriceNgn !== undefined
            ? Math.max(0, Math.round(input.wholesalePriceNgn))
            : existing.wholesale_price_ngn,
        low_stock_threshold:
          input.lowStockThreshold !== undefined
            ? Math.max(0, Math.round(input.lowStockThreshold))
            : existing.low_stock_threshold,
      };

      await db.products.put(updated);

      if (delta !== 0 || input.updateOpeningStock) {
        await db.sync_queue.add(
          buildSyncItem('ADJUST_STOCK', {
            product_id: updated.id,
            delta,
            opening_stock: updated.opening_stock,
            stock_available: updated.stock_available,
            note: input.note?.trim() || 'Manual stock update',
          })
        );
      }

      if (
        updated.retail_price_ngn !== existing.retail_price_ngn ||
        updated.wholesale_price_ngn !== existing.wholesale_price_ngn ||
        updated.low_stock_threshold !== existing.low_stock_threshold
      ) {
        await db.sync_queue.add(
          buildSyncItem('UPDATE_PRODUCT', {
            product_id: updated.id,
            retail_price_ngn: updated.retail_price_ngn,
            wholesale_price_ngn: updated.wholesale_price_ngn,
            low_stock_threshold: updated.low_stock_threshold,
          })
        );
      }

      return updated;
    });
  },

  /**
   * Save ongoing business opening balances: Opening Cash B/F, Cutover Date,
   * and Opening Stock per flavor (shifting stock_available by the opening stock delta).
   */
  async saveOpeningBalances(input: SaveOpeningBalancesInput): Promise<void> {
    const now = new Date().toISOString();
    const openingCash = Math.max(0, Math.round(input.openingCashNgn));

    await db.transaction(
      'rw',
      [db.business_settings, db.products, db.sync_queue],
      async () => {
        const existingSettings = await db.business_settings.toCollection().first();
        const nextSettings: BusinessSettings = existingSettings
          ? {
              ...existingSettings,
              opening_cash_ngn: openingCash,
              cutover_date: input.cutoverDate || existingSettings.cutover_date,
              updated_at: now,
            }
          : {
              id: SEED_IDS.settings,
              business_name: 'Creamies',
              tagline: 'Fresh & Tasty',
              currency_code: 'NGN',
              opening_cash_ngn: openingCash,
              cutover_date: input.cutoverDate || now.slice(0, 10),
              updated_at: now,
            };

        await db.business_settings.put(nextSettings);

        const stockDeltas: Array<{ product_id: string; opening_stock: number; delta: number }> = [];
        for (const [productId, rawQty] of Object.entries(input.openingStockByProductId)) {
          const prod = await db.products.get(productId);
          if (!prod) continue;
          const nextOpening = Math.max(0, Math.round(rawQty));
          const delta = nextOpening - prod.opening_stock;
          if (delta !== 0) {
            await db.products.update(productId, {
              opening_stock: nextOpening,
              stock_available: Math.max(0, prod.stock_available + delta),
            });
            stockDeltas.push({ product_id: productId, opening_stock: nextOpening, delta });
          }
        }

        await db.sync_queue.add(
          buildSyncItem('UPDATE_OPENING_SETTINGS', {
            opening_cash_ngn: nextSettings.opening_cash_ngn,
            cutover_date: nextSettings.cutover_date,
            stock_deltas: stockDeltas,
          })
        );
      }
    );
  },

  /**
   * Log a production batch built (no expiry fields required) and increment flavor stock.
   */
  async addProductionBatch(input: AddProductionBatchInput): Promise<ProductionBatch> {
    const qty = Math.max(1, Math.round(input.qtyProduced));
    const trimmedCode = input.batchCode.trim().toUpperCase();
    if (!trimmedCode) {
      throw new Error('Batch code is required.');
    }

    return db.transaction('rw', [db.products, db.production_batches, db.sync_queue], async () => {
      const product = await db.products.get(input.productId);
      if (!product) {
        throw new Error('Selected flavor product was not found.');
      }

      const duplicate = await db.production_batches
        .where('batch_code')
        .equals(trimmedCode)
        .first();
      if (duplicate) {
        throw new Error(`Batch code "${trimmedCode}" already exists.`);
      }

      const batch: ProductionBatch = {
        id: createId(),
        batch_code: trimmedCode,
        product_id: product.id,
        qty_produced: qty,
        qty_spoilt: 0,
        production_date: input.productionDate || new Date().toISOString().slice(0, 10),
        notes: input.notes?.trim() || undefined,
        recorded_by: input.recordedBy,
        created_at: new Date().toISOString(),
      };

      await db.production_batches.add(batch);
      await db.products.update(product.id, {
        stock_available: product.stock_available + qty,
      });

      await db.sync_queue.add(
        buildSyncItem('ADD_BATCH', {
          batch_id: batch.id,
          batch_code: batch.batch_code,
          product_id: batch.product_id,
          qty_produced: batch.qty_produced,
          production_date: batch.production_date,
          notes: batch.notes ?? null,
          recorded_by: batch.recorded_by ?? null,
        })
      );

      return batch;
    });
  },

  /**
   * Log per-batch spoilage: records SpoilageLog, increments batch.qty_spoilt,
   * and deducts spoilt units from product.stock_available.
   */
  async logBatchSpoilage(input: LogBatchSpoilageInput): Promise<SpoilageLog> {
    const qty = Math.max(1, Math.round(input.qtySpoilt));

    return db.transaction(
      'rw',
      [db.production_batches, db.spoilage_logs, db.products, db.sync_queue],
      async () => {
        const batch = await db.production_batches.get(input.batchId);
        if (!batch) {
          throw new Error('Production batch not found.');
        }

        const remainingInBatch = Math.max(0, batch.qty_produced - batch.qty_spoilt);
        if (qty > remainingInBatch) {
          throw new Error(
            `Cannot spoil ${qty} bottles — only ${remainingInBatch} unspoilt bottle(s) remain in ${batch.batch_code}.`
          );
        }

        const product = await db.products.get(batch.product_id);
        if (!product) {
          throw new Error('Product for this batch was not found.');
        }

        const log: SpoilageLog = {
          id: createId(),
          batch_id: batch.id,
          product_id: batch.product_id,
          qty_spoilt: qty,
          reason: input.reason.trim() || 'Soured / Fermented',
          recorded_by: input.recordedBy,
          logged_at: new Date().toISOString(),
        };

        await db.spoilage_logs.add(log);
        await db.production_batches.update(batch.id, {
          qty_spoilt: batch.qty_spoilt + qty,
        });
        await db.products.update(product.id, {
          stock_available: Math.max(0, product.stock_available - qty),
        });

        await db.sync_queue.add(
          buildSyncItem('LOG_SPOILAGE', {
            spoilage_log_id: log.id,
            batch_id: log.batch_id,
            product_id: log.product_id,
            qty_spoilt: log.qty_spoilt,
            reason: log.reason,
            recorded_by: log.recorded_by ?? null,
            logged_at: log.logged_at,
          })
        );

        return log;
      }
    );
  },

  /**
   * Add a new customer (supports bringing forward pre-existing Debt B/F).
   */
  async createCustomer(input: CreateCustomerInput): Promise<Customer> {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new Error('Customer name is required.');
    }
    const debtBF = Math.max(0, Math.round(input.openingDebtBfNgn ?? 0));

    return db.transaction('rw', [db.customers, db.sync_queue], async () => {
      const customer: Customer = {
        id: createId(),
        name: trimmedName,
        phone: input.phone?.trim() || undefined,
        customer_type: input.customerType,
        address: input.address?.trim() || undefined,
        opening_debt_bf_ngn: debtBF,
        current_balance_ngn: debtBF,
        created_at: new Date().toISOString(),
      };

      await db.customers.add(customer);
      await db.sync_queue.add(
        buildSyncItem('UPSERT_CUSTOMER', {
          customer_id: customer.id,
          name: customer.name,
          phone: customer.phone ?? null,
          customer_type: customer.customer_type,
          address: customer.address ?? null,
          opening_debt_bf_ngn: customer.opening_debt_bf_ngn,
        })
      );

      return customer;
    });
  },

  /**
   * Atomically log a sale (Paid, Partial, or Unpaid/Credit):
   * - Validates exact promo bundle count (if promo mode) and available flavor stock
   * - Creates Order + per-flavor OrderItems
   * - Deducts each flavor's stock_available
   * - Records upfront Payment if amount_paid_ngn > 0 (Cash Inflow)
   * - Updates Customer current_balance_ngn if balance_due_ngn > 0 (Credit Balance)
   */
  async createOrder(input: CreateOrderInput): Promise<Order> {
    const nonEmptyItems = input.items.filter((i) => Math.round(i.quantity) > 0);
    if (nonEmptyItems.length === 0) {
      throw new Error('Select at least 1 yoghurt bottle.');
    }

    return db.transaction(
      'rw',
      [db.orders, db.order_items, db.products, db.promo_deals, db.customers, db.payments, db.sync_queue],
      async () => {
        const productRows = new Map<string, Product>();
        for (const item of nonEmptyItems) {
          const prod = await db.products.get(item.productId);
          if (!prod) {
            throw new Error('One of the selected flavors was not found.');
          }
          const qty = Math.round(item.quantity);
          if (qty > prod.stock_available) {
            throw new Error(
              `Not enough ${prod.flavor} stock (${prod.stock_available} available, ${qty} requested). Update stock first.`
            );
          }
          productRows.set(item.productId, prod);
        }

        const totalQty = nonEmptyItems.reduce((s, i) => s + Math.round(i.quantity), 0);
        let regularTotal = 0;
        let totalAmount = 0;
        let bundleCount = 1;
        let promoDealId: string | undefined;

        if (input.pricingMode === 'promo') {
          if (!input.promoDealId) {
            throw new Error('Select an active promo deal.');
          }
          const promo = await db.promo_deals.get(input.promoDealId);
          if (!promo) {
            throw new Error('Selected promo deal was not found.');
          }
          const checkDate = input.orderDate || toIsoDate(new Date());
          if (!isPromoLiveOnDate(promo, checkDate)) {
            throw new Error(
              `Promo "${promo.name}" is inactive or outside its time frame for ${checkDate}.`
            );
          }
          bundleCount = Math.max(1, Math.round(input.bundleCount ?? 1));
          const requiredQty = promo.bundle_qty * bundleCount;
          if (totalQty !== requiredQty) {
            throw new Error(
              `Pick exactly ${requiredQty} bottle(s) for ${promo.name} (${totalQty}/${requiredQty} selected).`
            );
          }
          promoDealId = promo.id;
          regularTotal = promo.regular_price_ngn * bundleCount;
          totalAmount = promo.promo_price_ngn * bundleCount;
        } else {
          for (const item of nonEmptyItems) {
            const prod = productRows.get(item.productId)!;
            const unitPrice =
              input.pricingMode === 'wholesale'
                ? prod.wholesale_price_ngn
                : prod.retail_price_ngn;
            totalAmount += Math.round(item.quantity) * unitPrice;
          }
          regularTotal = totalAmount;
        }

        const discount = Math.max(0, regularTotal - totalAmount);

        let amountPaid = 0;
        if (input.paymentStatus === 'Paid') {
          amountPaid = totalAmount;
        } else if (input.paymentStatus === 'Credit') {
          amountPaid = 0;
        } else {
          const partial = Math.max(0, Math.round(input.partialAmountNgn ?? 0));
          amountPaid = Math.min(totalAmount, partial);
        }

        const balanceDue = Math.max(0, totalAmount - amountPaid);
        const resolvedStatus: PaymentStatus =
          balanceDue === 0 ? 'Paid' : amountPaid === 0 ? 'Credit' : 'Partial';

        if (balanceDue > 0 && !input.customerId) {
          throw new Error('Select or add a customer when recording a Part Payment or Unpaid (Credit) sale.');
        }

        let customer: Customer | undefined;
        if (input.customerId) {
          customer = await db.customers.get(input.customerId);
          if (!customer) {
            throw new Error('Selected customer was not found.');
          }
        }

        const now = new Date().toISOString();
        const orderDate = input.orderDate || now.slice(0, 10);
        const orderCode = await generateOrderCode();
        const orderId = createId();

        const order: Order = {
          id: orderId,
          order_code: orderCode,
          customer_id: customer?.id,
          pricing_mode: input.pricingMode,
          promo_deal_id: promoDealId,
          bundle_count: bundleCount,
          channel: input.channel,
          regular_total_ngn: regularTotal,
          discount_ngn: discount,
          total_amount_ngn: totalAmount,
          amount_paid_ngn: amountPaid,
          balance_due_ngn: balanceDue,
          payment_status: resolvedStatus,
          payment_method: amountPaid > 0 ? input.paymentMethod ?? 'Cash' : undefined,
          delivery_status: 'Pending',
          order_date: orderDate,
          recorded_by: input.recordedBy,
          is_voided: false,
          created_at: now,
        };

        const orderItems: OrderItem[] = [];
        let allocatedSoFar = 0;

        nonEmptyItems.forEach((item, index) => {
          const prod = productRows.get(item.productId)!;
          const qty = Math.round(item.quantity);
          let unitPrice: number;
          let lineTotal: number;

          if (input.pricingMode === 'promo') {
            if (index === nonEmptyItems.length - 1) {
              lineTotal = Math.max(0, totalAmount - allocatedSoFar);
            } else {
              lineTotal = Math.round((totalAmount * qty) / totalQty);
              allocatedSoFar += lineTotal;
            }
            unitPrice = Math.round(lineTotal / qty);
          } else {
            unitPrice =
              input.pricingMode === 'wholesale'
                ? prod.wholesale_price_ngn
                : prod.retail_price_ngn;
            lineTotal = qty * unitPrice;
          }

          orderItems.push({
            id: createId(),
            order_id: orderId,
            product_id: prod.id,
            quantity: qty,
            unit_price_ngn: unitPrice,
            line_total_ngn: lineTotal,
          });
        });

        await db.orders.add(order);
        await db.order_items.bulkAdd(orderItems);

        // 1. Deduct available stock for every flavor line item
        for (const item of orderItems) {
          const prod = productRows.get(item.product_id)!;
          await db.products.update(prod.id, {
            stock_available: Math.max(0, prod.stock_available - item.quantity),
          });
        }

        // 2. Record upfront payment into cash inflow if any amount was paid now
        if (amountPaid > 0) {
          const payment: Payment = {
            id: createId(),
            customer_id: customer?.id,
            order_id: order.id,
            amount_ngn: amountPaid,
            payment_method: order.payment_method ?? 'Cash',
            payment_type: 'order_upfront',
            note: `Upfront payment for ${order.order_code}`,
            paid_at: `${orderDate}T${now.slice(11)}`,
            recorded_by: input.recordedBy,
          };
          await db.payments.add(payment);
        }

        // 3. Increment customer credit balance if there is an unpaid balance due
        if (balanceDue > 0 && customer) {
          await db.customers.update(customer.id, {
            current_balance_ngn: customer.current_balance_ngn + balanceDue,
          });
        }

        // 4. Enqueue atomic delta mutation for Phase 6 cloud sync
        await db.sync_queue.add(
          buildSyncItem('CREATE_ORDER', {
            order,
            items: orderItems,
          })
        );

        return order;
      }
    );
  },

  /**
   * Toggle an order's delivery status (Pending <-> Delivered).
   */
  async updateOrderDeliveryStatus(orderId: string, nextStatus: DeliveryStatus): Promise<void> {
    await db.transaction('rw', [db.orders, db.sync_queue], async () => {
      const existing = await db.orders.get(orderId);
      if (!existing) throw new Error('Order not found.');
      await db.orders.update(orderId, { delivery_status: nextStatus });
      await db.sync_queue.add(
        buildSyncItem('UPDATE_DELIVERY_STATUS', {
          order_id: orderId,
          delivery_status: nextStatus,
        })
      );
    });
  },

  /**
   * Edit a logged order's customer (rename existing customer or switch/create customer)
   * and payment details (Paid / Part Payment / Unpaid), reconciling customer credit
   * balances and upfront Cash Inflow atomically.
   */
  async updateOrder(input: UpdateOrderInput): Promise<{ order: Order; customerName?: string }> {
    return db.transaction(
      'rw',
      [db.orders, db.customers, db.payments, db.sync_queue],
      async () => {
        const existing = await db.orders.get(input.orderId);
        if (!existing) throw new Error('Order not found.');
        if (existing.is_voided) throw new Error('Cancelled orders cannot be edited.');

        const totalAmount = existing.total_amount_ngn;
        let nextPaid = 0;
        if (input.paymentStatus === 'Paid') {
          nextPaid = totalAmount;
        } else if (input.paymentStatus === 'Credit') {
          nextPaid = 0;
        } else {
          const partial = Math.max(0, Math.round(input.partialAmountNgn ?? 0));
          nextPaid = Math.min(totalAmount, partial);
        }

        const nextBalance = Math.max(0, totalAmount - nextPaid);
        const nextStatus: PaymentStatus =
          nextBalance === 0 ? 'Paid' : nextPaid === 0 ? 'Credit' : 'Partial';
        const nextMethod: PaymentMethod | undefined =
          nextPaid > 0 ? input.paymentMethod ?? existing.payment_method ?? 'Cash' : undefined;

        const prevCustomerId = existing.customer_id;
        let nextCustomerId: string | undefined = prevCustomerId;
        let nextCustomerName: string | undefined;
        let renamedCustomer: { id: string; name: string } | undefined;
        let createdCustomer: Customer | undefined;

        if (input.customerMode === 'clear') {
          nextCustomerId = undefined;
        } else if (input.customerMode === 'rename' && prevCustomerId) {
          const trimmed = input.customerName?.trim();
          if (!trimmed) throw new Error('Customer name cannot be empty.');
          const prevCust = await db.customers.get(prevCustomerId);
          if (!prevCust) throw new Error('Customer not found.');
          await db.customers.update(prevCust.id, { name: trimmed });
          nextCustomerId = prevCust.id;
          nextCustomerName = trimmed;
          renamedCustomer = { id: prevCust.id, name: trimmed };
        } else if (input.customerMode === 'switch') {
          if (input.customerId) {
            const target = await db.customers.get(input.customerId);
            if (!target) throw new Error('Selected customer not found.');
            nextCustomerId = target.id;
            nextCustomerName = target.name;
          } else {
            const trimmed = input.customerName?.trim();
            if (!trimmed) {
              nextCustomerId = undefined;
            } else {
              const allCusts = await db.customers.toArray();
              const exact = allCusts.find(
                (c) => c.name.trim().toLowerCase() === trimmed.toLowerCase()
              );
              if (exact) {
                nextCustomerId = exact.id;
                nextCustomerName = exact.name;
              } else {
                createdCustomer = {
                  id: createId(),
                  name: trimmed,
                  customer_type: existing.pricing_mode === 'wholesale' ? 'wholesale' : 'retail',
                  opening_debt_bf_ngn: 0,
                  current_balance_ngn: 0,
                  created_at: new Date().toISOString(),
                };
                await db.customers.add(createdCustomer);
                nextCustomerId = createdCustomer.id;
                nextCustomerName = createdCustomer.name;
              }
            }
          }
        } else if (prevCustomerId) {
          const prevCust = await db.customers.get(prevCustomerId);
          nextCustomerName = prevCust?.name;
        }

        if (nextBalance > 0 && !nextCustomerId) {
          throw new Error('A customer name is required for Part Payment or Unpaid (Credit) sales.');
        }

        // Reconcile customer credit balance(s)
        const prevBalance = existing.balance_due_ngn;
        if (prevCustomerId === nextCustomerId) {
          if (nextCustomerId && nextBalance !== prevBalance) {
            const cust = await db.customers.get(nextCustomerId);
            if (cust) {
              await db.customers.update(cust.id, {
                current_balance_ngn: Math.max(0, cust.current_balance_ngn + (nextBalance - prevBalance)),
              });
            }
          }
        } else {
          if (prevCustomerId && prevBalance > 0) {
            const oldCust = await db.customers.get(prevCustomerId);
            if (oldCust) {
              await db.customers.update(oldCust.id, {
                current_balance_ngn: Math.max(0, oldCust.current_balance_ngn - prevBalance),
              });
            }
          }
          if (nextCustomerId && nextBalance > 0) {
            const newCust = await db.customers.get(nextCustomerId);
            if (newCust) {
              await db.customers.update(newCust.id, {
                current_balance_ngn: newCust.current_balance_ngn + nextBalance,
              });
            }
          }
        }

        // Reconcile upfront payment record for Cash Inflow accuracy
        const linkedUpfront = await db.payments
          .where('order_id')
          .equals(existing.id)
          .filter((p) => p.payment_type === 'order_upfront')
          .first();

        let upfrontPaymentId: string | undefined = linkedUpfront?.id;
        if (nextPaid > 0) {
          if (linkedUpfront) {
            await db.payments.update(linkedUpfront.id, {
              customer_id: nextCustomerId,
              amount_ngn: nextPaid,
              payment_method: nextMethod ?? 'Cash',
            });
          } else {
            const now = new Date().toISOString();
            const newPay: Payment = {
              id: createId(),
              customer_id: nextCustomerId,
              order_id: existing.id,
              amount_ngn: nextPaid,
              payment_method: nextMethod ?? 'Cash',
              payment_type: 'order_upfront',
              note: `Upfront payment for ${existing.order_code}`,
              paid_at: `${existing.order_date}T${now.slice(11)}`,
              recorded_by: input.recordedBy ?? existing.recorded_by,
            };
            await db.payments.add(newPay);
            upfrontPaymentId = newPay.id;
          }
        } else if (linkedUpfront) {
          await db.payments.delete(linkedUpfront.id);
          upfrontPaymentId = undefined;
        }

        const updatedOrder: Order = {
          ...existing,
          customer_id: nextCustomerId,
          amount_paid_ngn: nextPaid,
          balance_due_ngn: nextBalance,
          payment_status: nextStatus,
          payment_method: nextMethod,
        };
        await db.orders.put(updatedOrder);

        if (createdCustomer) {
          await db.sync_queue.add(
            buildSyncItem('UPSERT_CUSTOMER', {
              customer_id: createdCustomer.id,
              name: createdCustomer.name,
              phone: null,
              customer_type: createdCustomer.customer_type,
              address: null,
              opening_debt_bf_ngn: 0,
            })
          );
        }

        await db.sync_queue.add(
          buildSyncItem('UPDATE_ORDER', {
            order_id: updatedOrder.id,
            customer_id: nextCustomerId ?? null,
            renamed_customer: renamedCustomer ?? null,
            amount_paid_ngn: nextPaid,
            balance_due_ngn: nextBalance,
            payment_status: nextStatus,
            payment_method: nextMethod ?? null,
            upfront_payment_id: upfrontPaymentId ?? null,
          })
        );

        return { order: updatedOrder, customerName: nextCustomerName };
      }
    );
  },

  /**
   * Audit-safe soft-void an order (Owner only):
   * - Sets order.is_voided = true & delivery_status = 'Cancelled' (no hard delete)
   * - Restores flavor stock_available for each order item
   * - Reverses any unpaid balance_due_ngn from the customer's credit balance
   */
  async voidOrder(orderId: string): Promise<Order> {
    return db.transaction(
      'rw',
      [db.orders, db.order_items, db.products, db.customers, db.sync_queue],
      async () => {
        const order = await db.orders.get(orderId);
        if (!order) throw new Error('Order not found.');
        if (order.is_voided) throw new Error(`${order.order_code} is already voided.`);

        const items = await db.order_items.where('order_id').equals(orderId).toArray();

        // Restore each flavor's available stock
        for (const item of items) {
          const prod = await db.products.get(item.product_id);
          if (prod) {
            await db.products.update(prod.id, {
              stock_available: prod.stock_available + item.quantity,
            });
          }
        }

        // Reverse unpaid credit portion on customer balance
        if (order.customer_id && order.balance_due_ngn > 0) {
          const cust = await db.customers.get(order.customer_id);
          if (cust) {
            await db.customers.update(cust.id, {
              current_balance_ngn: Math.max(0, cust.current_balance_ngn - order.balance_due_ngn),
            });
          }
        }

        const updated: Order = {
          ...order,
          is_voided: true,
          delivery_status: 'Cancelled',
        };
        await db.orders.put(updated);

        await db.sync_queue.add(
          buildSyncItem('VOID_ORDER', {
            order_id: order.id,
          })
        );

        return updated;
      }
    );
  },

  /**
   * Audit-safe soft-void an expense (Owner only — no hard delete).
   */
  async voidExpense(expenseId: string): Promise<Expense> {
    return db.transaction('rw', [db.expenses, db.sync_queue], async () => {
      const expense = await db.expenses.get(expenseId);
      if (!expense) throw new Error('Expense not found.');
      if (expense.is_voided) throw new Error('Expense is already voided.');

      const updated: Expense = { ...expense, is_voided: true };
      await db.expenses.put(updated);

      await db.sync_queue.add(
        buildSyncItem('VOID_EXPENSE', {
          expense_id: expense.id,
        })
      );

      return updated;
    });
  },

  /**
   * Record a customer credit repayment (Cash / Bank Transfer / POS):
   * - Reduces customer.current_balance_ngn
   * - Logs a real Cash Inflow payment record
   */
  async recordCreditRepayment(input: RecordRepaymentInput): Promise<Payment> {
    const amount = Math.max(0, Math.round(input.amountNgn));
    if (amount <= 0) {
      throw new Error('Repayment amount must be greater than ₦0.');
    }

    return db.transaction('rw', [db.customers, db.payments, db.sync_queue], async () => {
      const customer = await db.customers.get(input.customerId);
      if (!customer) {
        throw new Error('Customer not found.');
      }
      if (customer.current_balance_ngn <= 0) {
        throw new Error(`${customer.name} has no unpaid balance.`);
      }

      const appliedAmount = Math.min(amount, customer.current_balance_ngn);
      const now = new Date().toISOString();
      const paidDate = input.paidDate || now.slice(0, 10);

      const payment: Payment = {
        id: createId(),
        customer_id: customer.id,
        amount_ngn: appliedAmount,
        payment_method: input.paymentMethod,
        payment_type: 'credit_repayment',
        note: input.note?.trim() || 'Credit balance repayment',
        paid_at: `${paidDate}T${now.slice(11)}`,
        recorded_by: input.recordedBy,
      };

      await db.payments.add(payment);
      await db.customers.update(customer.id, {
        current_balance_ngn: Math.max(0, customer.current_balance_ngn - appliedAmount),
      });

      await db.sync_queue.add(
        buildSyncItem('RECORD_REPAYMENT', {
          payment_id: payment.id,
          customer_id: customer.id,
          amount_ngn: payment.amount_ngn,
          payment_method: payment.payment_method,
          note: payment.note ?? null,
          paid_at: payment.paid_at,
          recorded_by: payment.recorded_by ?? null,
        })
      );

      return payment;
    });
  },

  /**
   * Create a new promotional sale deal (Owner only) with optional start/end time frame.
   */
  async createPromoDeal(input: CreatePromoDealInput): Promise<PromoDeal> {
    const trimmedName = input.name.trim();
    if (!trimmedName) throw new Error('Promo name is required.');
    const qty = Math.max(1, Math.round(input.bundleQty));
    const promoPrice = Math.max(100, Math.round(input.promoPriceNgn));
    const regularPrice = Math.max(promoPrice, Math.round(input.regularPriceNgn));
    const startsAt = input.startsAt?.trim() || undefined;
    const endsAt = input.endsAt?.trim() || undefined;

    if (startsAt && endsAt && endsAt < startsAt) {
      throw new Error('End date cannot be earlier than start date.');
    }

    const today = toIsoDate(new Date());
    const initiallyActive = !(endsAt && endsAt < today);

    return db.transaction('rw', [db.promo_deals, db.sync_queue], async () => {
      const deal: PromoDeal = {
        id: createId(),
        name: trimmedName,
        promo_type: input.promoType ?? 'bundle',
        bundle_qty: qty,
        regular_price_ngn: regularPrice,
        promo_price_ngn: promoPrice,
        eligible_product_ids: input.eligibleProductIds,
        note:
          input.note?.trim() ||
          `Mix any ${qty} bottles (Vanilla, Strawberry, Coconut) — Save ₦${(regularPrice - promoPrice).toLocaleString('en-NG')}`,
        starts_at: startsAt,
        ends_at: endsAt,
        is_active: initiallyActive,
        created_at: new Date().toISOString(),
      };

      await db.promo_deals.add(deal);
      await db.sync_queue.add(buildSyncItem('UPSERT_PROMO', { promo: deal }));
      return deal;
    });
  },

  /**
   * Update an existing promo deal (pricing, bundle qty, time frame, and active state).
   */
  async updatePromoDeal(input: UpdatePromoDealInput): Promise<PromoDeal> {
    const trimmedName = input.name.trim();
    if (!trimmedName) throw new Error('Promo name is required.');
    const qty = Math.max(1, Math.round(input.bundleQty));
    const promoPrice = Math.max(100, Math.round(input.promoPriceNgn));
    const regularPrice = Math.max(promoPrice, Math.round(input.regularPriceNgn));
    const startsAt = input.startsAt?.trim() || undefined;
    const endsAt = input.endsAt?.trim() || undefined;

    if (startsAt && endsAt && endsAt < startsAt) {
      throw new Error('End date cannot be earlier than start date.');
    }

    const today = toIsoDate(new Date());

    return db.transaction('rw', [db.promo_deals, db.sync_queue], async () => {
      const existing = await db.promo_deals.get(input.promoId);
      if (!existing) throw new Error('Promo deal not found.');

      const nextActive =
        endsAt && endsAt < today ? false : (input.isActive ?? existing.is_active);

      const nextEligible =
        input.eligibleProductIds && input.eligibleProductIds.length > 0
          ? input.eligibleProductIds
          : existing.eligible_product_ids;

      const updated: PromoDeal = {
        ...existing,
        name: trimmedName,
        bundle_qty: qty,
        promo_price_ngn: promoPrice,
        regular_price_ngn: regularPrice,
        eligible_product_ids: nextEligible,
        starts_at: startsAt,
        ends_at: endsAt,
        is_active: nextActive,
        note:
          input.note !== undefined
            ? input.note.trim() || undefined
            : existing.note ??
              `Mix any ${qty} bottles — Save ₦${(regularPrice - promoPrice).toLocaleString('en-NG')}`,
      };

      await db.promo_deals.put(updated);
      await db.sync_queue.add(buildSyncItem('UPSERT_PROMO', { promo: updated }));
      return updated;
    });
  },

  /**
   * Toggle a promo deal between Live and Paused (Owner only).
   * Prevents activating an already-expired deal without extending/clearing its end date.
   */
  async togglePromoActive(promoId: string): Promise<PromoDeal> {
    const today = toIsoDate(new Date());
    return db.transaction('rw', [db.promo_deals, db.sync_queue], async () => {
      const existing = await db.promo_deals.get(promoId);
      if (!existing) throw new Error('Promo deal not found.');

      if (!existing.is_active && existing.ends_at && existing.ends_at < today) {
        throw new Error(
          `This promo ended on ${existing.ends_at}. Edit its time frame to reactivate it.`
        );
      }

      const updated: PromoDeal = { ...existing, is_active: !existing.is_active };
      await db.promo_deals.put(updated);
      await db.sync_queue.add(buildSyncItem('UPSERT_PROMO', { promo: updated }));
      return updated;
    });
  },

  /**
   * Log a cash outflow expense (Raw Materials Spend or Operating Expense).
   */
  async createExpense(input: CreateExpenseInput): Promise<Expense> {
    const amount = Math.max(0, Math.round(input.amountNgn));
    if (amount <= 0) {
      throw new Error('Expense amount must be greater than ₦0.');
    }

    return db.transaction('rw', [db.expenses, db.expense_categories, db.sync_queue], async () => {
      const category = await db.expense_categories.get(input.categoryId);
      if (!category) {
        throw new Error('Select a valid expense category.');
      }

      const now = new Date().toISOString();
      const expense: Expense = {
        id: createId(),
        category_id: category.id,
        amount_ngn: amount,
        payment_method: input.paymentMethod,
        supplier: input.supplier?.trim() || undefined,
        quantity_note: input.quantityNote?.trim() || undefined,
        expense_date: input.expenseDate || now.slice(0, 10),
        recorded_by: input.recordedBy,
        is_voided: false,
        created_at: now,
      };

      await db.expenses.add(expense);
      await db.sync_queue.add(
        buildSyncItem('CREATE_EXPENSE', {
          expense,
        })
      );

      return expense;
    });
  },

  /**
   * Create a custom expense category under Raw Materials or Operating (Owner only).
   */
  async createExpenseCategory(input: CreateExpenseCategoryInput): Promise<ExpenseCategory> {
    const trimmed = input.name.trim();
    if (!trimmed) {
      throw new Error('Category name is required.');
    }

    return db.transaction('rw', [db.expense_categories, db.sync_queue], async () => {
      const existingAll = await db.expense_categories.toArray();
      const duplicate = existingAll.find(
        (c) => c.name.toLowerCase() === trimmed.toLowerCase() && c.group_type === input.groupType
      );
      if (duplicate) {
        throw new Error(`Category "${trimmed}" already exists.`);
      }

      const category: ExpenseCategory = {
        id: createId(),
        name: trimmed,
        group_type: input.groupType,
        is_active: true,
      };

      await db.expense_categories.add(category);
      await db.sync_queue.add(
        buildSyncItem('UPSERT_EXPENSE_CATEGORY', {
          category,
        })
      );

      return category;
    });
  },

  /**
   * Toggle an expense category active/archived (Owner only).
   */
  async toggleExpenseCategoryActive(categoryId: string): Promise<ExpenseCategory> {
    return db.transaction('rw', [db.expense_categories, db.sync_queue], async () => {
      const existing = await db.expense_categories.get(categoryId);
      if (!existing) throw new Error('Expense category not found.');
      const updated: ExpenseCategory = { ...existing, is_active: !existing.is_active };
      await db.expense_categories.put(updated);
      await db.sync_queue.add(buildSyncItem('UPSERT_EXPENSE_CATEGORY', { category: updated }));
      return updated;
    });
  },
};
