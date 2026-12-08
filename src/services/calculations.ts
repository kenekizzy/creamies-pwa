import type {
  BusinessSettings,
  Customer,
  Expense,
  ExpenseCategory,
  ExpenseGroupType,
  Order,
  OrderItem,
  Payment,
  Product,
  ProductionBatch,
  PromoDeal,
  PromoLifecycleStatus,
} from '../types/domain';

export type PeriodPreset = 'all' | 'today' | 'week' | 'month' | 'custom';

export interface DateRange {
  start?: string; // YYYY-MM-DD inclusive
  end?: string; // YYYY-MM-DD inclusive
}

export function formatNgn(amount: number): string {
  const numeric = Number.isFinite(amount) ? amount : 0;
  const isNegative = numeric < 0;
  const formatted = Math.abs(numeric).toLocaleString('en-NG', {
    maximumFractionDigits: 0,
  });
  return `${isNegative ? '−' : ''}₦${formatted}`;
}

export function getFlavorChipClass(flavor: string): string {
  const normalized = flavor.trim().toLowerCase();
  if (normalized.includes('straw')) return 'flv-strawberry';
  if (normalized.includes('coco')) return 'flv-coconut';
  if (normalized.includes('vanil')) return 'flv-vanilla';
  return 'flv-custom';
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function resolvePeriodRange(
  preset: PeriodPreset,
  customStart?: string,
  customEnd?: string,
  referenceDate = new Date()
): DateRange {
  if (preset === 'all') return {};

  const today = toIsoDate(referenceDate);
  if (preset === 'today') {
    return { start: today, end: today };
  }

  if (preset === 'week') {
    const startObj = new Date(referenceDate);
    // Start of week (Monday)
    const day = startObj.getDay();
    const diff = day === 0 ? -6 : 1 - day;
    startObj.setDate(startObj.getDate() + diff);
    return { start: toIsoDate(startObj), end: today };
  }

  if (preset === 'month') {
    const startObj = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
    return { start: toIsoDate(startObj), end: today };
  }

  return {
    start: customStart || undefined,
    end: customEnd || undefined,
  };
}

export function isDateInRange(dateStr: string | undefined, range: DateRange): boolean {
  if (!range.start && !range.end) return true;
  if (!dateStr) return false;
  const day = dateStr.slice(0, 10);
  if (range.start && day < range.start) return false;
  if (range.end && day > range.end) return false;
  return true;
}

export function getPromoLifecycleStatus(
  promo: Pick<PromoDeal, 'is_active' | 'starts_at' | 'ends_at'>,
  referenceDate = toIsoDate(new Date())
): PromoLifecycleStatus {
  if (promo.ends_at && referenceDate > promo.ends_at) {
    return 'expired';
  }
  if (!promo.is_active) {
    return 'paused';
  }
  if (promo.starts_at && referenceDate < promo.starts_at) {
    return 'scheduled';
  }
  return 'live';
}

export function isPromoLiveOnDate(
  promo: Pick<PromoDeal, 'is_active' | 'starts_at' | 'ends_at'>,
  dateStr = toIsoDate(new Date())
): boolean {
  return getPromoLifecycleStatus(promo, dateStr) === 'live';
}

export function formatPromoTimeframe(
  promo: Pick<PromoDeal, 'starts_at' | 'ends_at'>
): string {
  if (promo.starts_at && promo.ends_at) {
    return `${promo.starts_at} → ${promo.ends_at}`;
  }
  if (promo.starts_at) {
    return `Starts ${promo.starts_at}`;
  }
  if (promo.ends_at) {
    return `Ends ${promo.ends_at}`;
  }
  return 'Ongoing (no end date)';
}

export interface BusinessMetrics {
  openingCashBF: number;
  totalSales: number;
  salesCashIn: number;
  creditRepaid: number;
  totalCashIn: number;
  rawMaterialSpend: number;
  operatingSpend: number;
  totalCashOut: number;
  currentCashBalance: number;
  netPeriodFlow: number;
  totalCreditOwed: number;
  totalDebtBF: number;
  totalSpoilt: number;
  activePromosCount: number;
  periodOrderCount: number;
  promoOrdersCount: number;
  totalPromoDiscounts: number;
}

export function computeBusinessMetrics(params: {
  settings?: BusinessSettings;
  orders: Order[];
  payments: Payment[];
  expenses: Expense[];
  categories: ExpenseCategory[];
  customers: Customer[];
  batches: ProductionBatch[];
  promos: PromoDeal[];
  range?: DateRange;
}): BusinessMetrics {
  const range = params.range ?? {};
  const voidedOrderIds = new Set(params.orders.filter((o) => o.is_voided).map((o) => o.id));
  const activeOrdersAll = params.orders.filter((o) => !o.is_voided);
  const activePaymentsAll = params.payments.filter(
    (p) => !(p.order_id && voidedOrderIds.has(p.order_id))
  );
  const activeExpensesAll = params.expenses.filter((e) => !e.is_voided);
  const categoryGroupMap = new Map(params.categories.map((c) => [c.id, c.group_type]));

  // All-time True Cash Position (always includes Opening Cash B/F + all inflows − all outflows)
  const openingCashBF = params.settings?.opening_cash_ngn ?? 0;
  const allTimeCashIn = activePaymentsAll.reduce((sum, p) => sum + p.amount_ngn, 0);
  const allTimeCashOut = activeExpensesAll.reduce((sum, e) => sum + e.amount_ngn, 0);
  const currentCashBalance = openingCashBF + allTimeCashIn - allTimeCashOut;

  // Period-filtered metrics
  const periodOrders = activeOrdersAll.filter((o) => isDateInRange(o.order_date, range));
  const periodPayments = activePaymentsAll.filter((p) => isDateInRange(p.paid_at, range));
  const periodExpenses = activeExpensesAll.filter((e) => isDateInRange(e.expense_date, range));

  const totalSales = periodOrders.reduce((sum, o) => sum + o.total_amount_ngn, 0);
  const promoOrdersCount = periodOrders.filter((o) => o.pricing_mode === 'promo').length;
  const totalPromoDiscounts = periodOrders.reduce((sum, o) => sum + o.discount_ngn, 0);

  const salesCashIn = periodPayments
    .filter((p) => p.payment_type === 'order_upfront')
    .reduce((sum, p) => sum + p.amount_ngn, 0);
  const creditRepaid = periodPayments
    .filter((p) => p.payment_type === 'credit_repayment')
    .reduce((sum, p) => sum + p.amount_ngn, 0);
  const totalCashIn = salesCashIn + creditRepaid;

  let rawMaterialSpend = 0;
  let operatingSpend = 0;
  for (const exp of periodExpenses) {
    const group = categoryGroupMap.get(exp.category_id);
    if (group === 'raw_material') {
      rawMaterialSpend += exp.amount_ngn;
    } else {
      operatingSpend += exp.amount_ngn;
    }
  }
  const totalCashOut = rawMaterialSpend + operatingSpend;
  const netPeriodFlow = totalCashIn - totalCashOut;

  const totalCreditOwed = params.customers.reduce((sum, c) => sum + c.current_balance_ngn, 0);
  const totalDebtBF = params.customers.reduce((sum, c) => sum + c.opening_debt_bf_ngn, 0);
  const totalSpoilt = params.batches.reduce((sum, b) => sum + b.qty_spoilt, 0);
  const today = toIsoDate(new Date());
  const activePromosCount = params.promos.filter((p) => isPromoLiveOnDate(p, today)).length;

  return {
    openingCashBF,
    totalSales,
    salesCashIn,
    creditRepaid,
    totalCashIn,
    rawMaterialSpend,
    operatingSpend,
    totalCashOut,
    currentCashBalance,
    netPeriodFlow,
    totalCreditOwed,
    totalDebtBF,
    totalSpoilt,
    activePromosCount,
    periodOrderCount: periodOrders.length,
    promoOrdersCount,
    totalPromoDiscounts,
  };
}

export interface FlavorSalesSummaryItem {
  productId: string;
  flavor: string;
  unitsSold: number;
  revenueNgn: number;
}

export function computeFlavorSalesSummary(params: {
  products: Product[];
  orders: Order[];
  orderItems: OrderItem[];
  range?: DateRange;
}): FlavorSalesSummaryItem[] {
  const range = params.range ?? {};
  const validOrderIds = new Set(
    params.orders
      .filter((o) => !o.is_voided && isDateInRange(o.order_date, range))
      .map((o) => o.id)
  );

  const totalsByProduct = new Map<string, { units: number; revenue: number }>();
  for (const item of params.orderItems) {
    if (!validOrderIds.has(item.order_id)) continue;
    const prev = totalsByProduct.get(item.product_id) ?? { units: 0, revenue: 0 };
    totalsByProduct.set(item.product_id, {
      units: prev.units + item.quantity,
      revenue: prev.revenue + item.line_total_ngn,
    });
  }

  return params.products.map((product) => {
    const agg = totalsByProduct.get(product.id) ?? { units: 0, revenue: 0 };
    return {
      productId: product.id,
      flavor: product.flavor,
      unitsSold: agg.units,
      revenueNgn: agg.revenue,
    };
  });
}

export interface CashLedgerEntry {
  id: string;
  direction: 'in' | 'out';
  date: string; // YYYY-MM-DD
  sortKey: string;
  title: string;
  subtitle: string;
  paymentMethod: string;
  categoryLabel: string;
  expenseGroup?: ExpenseGroupType;
  amountNgn: number;
}

export function buildCashLedgerEntries(params: {
  payments: Payment[];
  expenses: Expense[];
  orders: Order[];
  customers: Customer[];
  categories: ExpenseCategory[];
  promos: PromoDeal[];
}): CashLedgerEntry[] {
  const orderMap = new Map(params.orders.map((o) => [o.id, o]));
  const customerMap = new Map(params.customers.map((c) => [c.id, c]));
  const categoryMap = new Map(params.categories.map((c) => [c.id, c]));
  const promoMap = new Map(params.promos.map((p) => [p.id, p]));

  const entries: CashLedgerEntry[] = [];

  for (const pay of params.payments) {
    const linkedOrder = pay.order_id ? orderMap.get(pay.order_id) : undefined;
    if (linkedOrder?.is_voided) continue;

    const custName = pay.customer_id
      ? customerMap.get(pay.customer_id)?.name ?? 'Customer'
      : 'Walk-in Customer';
    const day = pay.paid_at.slice(0, 10);

    if (pay.payment_type === 'credit_repayment') {
      entries.push({
        id: `pay-${pay.id}`,
        direction: 'in',
        date: day,
        sortKey: pay.paid_at,
        title: `Repaid · ${custName}`,
        subtitle: `${pay.payment_method} · ${pay.note || 'Credit repayment'}`,
        paymentMethod: pay.payment_method,
        categoryLabel: 'Credit Repayment',
        amountNgn: pay.amount_ngn,
      });
    } else {
      const order = linkedOrder;
      const promoName =
        order?.pricing_mode === 'promo' && order.promo_deal_id
          ? promoMap.get(order.promo_deal_id)?.name ?? 'Promo'
          : order?.pricing_mode === 'wholesale'
            ? 'Wholesale'
            : 'Customer';

      entries.push({
        id: `pay-${pay.id}`,
        direction: 'in',
        date: day,
        sortKey: pay.paid_at,
        title: `Sale ${order?.order_code ?? ''} · ${custName}`.trim(),
        subtitle: `${promoName} · ${pay.payment_method}`,
        paymentMethod: pay.payment_method,
        categoryLabel: 'Sales Cash In',
        amountNgn: pay.amount_ngn,
      });
    }
  }

  for (const exp of params.expenses) {
    if (exp.is_voided) continue;
    const cat = categoryMap.get(exp.category_id);
    const groupLabel = cat?.group_type === 'raw_material' ? 'Raw Materials' : 'Operating';
    const noteParts = [groupLabel, exp.supplier, exp.quantity_note].filter(Boolean);

    entries.push({
      id: `exp-${exp.id}`,
      direction: 'out',
      date: exp.expense_date,
      sortKey: `${exp.expense_date}T${exp.created_at.slice(11)}`,
      title: cat?.name ?? 'Business Expense',
      subtitle: `${noteParts.join(' · ')} · ${exp.payment_method}`,
      paymentMethod: exp.payment_method,
      categoryLabel: groupLabel,
      expenseGroup: cat?.group_type ?? 'operating',
      amountNgn: exp.amount_ngn,
    });
  }

  return entries.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
}
