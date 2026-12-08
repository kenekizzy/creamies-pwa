import { describe, expect, it } from 'vitest';
import {
  buildCashLedgerEntries,
  computeBusinessMetrics,
  computeFlavorSalesSummary,
  formatNgn,
  formatPromoTimeframe,
  getFlavorChipClass,
  getPromoLifecycleStatus,
  isDateInRange,
  isPromoLiveOnDate,
  resolvePeriodRange,
} from '../calculations';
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
  PromoDeal,
} from '../../types/domain';

describe('calculations', () => {
  it('formats NGN amounts with tabular-friendly minus sign and commas', () => {
    expect(formatNgn(0)).toBe('₦0');
    expect(formatNgn(6500)).toBe('₦6,500');
    expect(formatNgn(125000)).toBe('₦125,000');
    expect(formatNgn(-4500)).toBe('−₦4,500');
  });

  it('assigns signature flavor badge classes and custom fallback', () => {
    expect(getFlavorChipClass('Vanilla')).toBe('flv-vanilla');
    expect(getFlavorChipClass('Strawberry')).toBe('flv-strawberry');
    expect(getFlavorChipClass('Coconut')).toBe('flv-coconut');
    expect(getFlavorChipClass('Mango')).toBe('flv-custom');
  });

  it('resolves period date ranges and checks date membership', () => {
    const ref = new Date('2026-12-09T12:00:00');
    expect(resolvePeriodRange('all', undefined, undefined, ref)).toEqual({});
    expect(resolvePeriodRange('today', undefined, undefined, ref)).toEqual({
      start: '2026-12-09',
      end: '2026-12-09',
    });
    expect(resolvePeriodRange('week', undefined, undefined, ref)).toEqual({
      start: '2026-12-07',
      end: '2026-12-09',
    });
    expect(resolvePeriodRange('month', undefined, undefined, ref)).toEqual({
      start: '2026-12-01',
      end: '2026-12-09',
    });
    expect(resolvePeriodRange('custom', '2026-12-02', '2026-12-05', ref)).toEqual({
      start: '2026-12-02',
      end: '2026-12-05',
    });

    expect(isDateInRange('2026-12-03', { start: '2026-12-02', end: '2026-12-05' })).toBe(true);
    expect(isDateInRange('2026-12-06', { start: '2026-12-02', end: '2026-12-05' })).toBe(false);
  });

  it('evaluates promo lifecycle status and timeframe labels', () => {
    expect(getPromoLifecycleStatus({ is_active: true }, '2026-12-09')).toBe('live');
    expect(getPromoLifecycleStatus({ is_active: false }, '2026-12-09')).toBe('paused');
    expect(
      getPromoLifecycleStatus({ is_active: true, starts_at: '2026-12-12' }, '2026-12-09')
    ).toBe('scheduled');
    expect(
      getPromoLifecycleStatus({ is_active: true, ends_at: '2026-12-08' }, '2026-12-09')
    ).toBe('expired');
    expect(
      isPromoLiveOnDate(
        { is_active: true, starts_at: '2026-12-07', ends_at: '2026-12-10' },
        '2026-12-09'
      )
    ).toBe(true);
    expect(
      isPromoLiveOnDate(
        { is_active: true, starts_at: '2026-12-07', ends_at: '2026-12-10' },
        '2026-12-11'
      )
    ).toBe(false);

    expect(formatPromoTimeframe({})).toBe('Ongoing (no end date)');
    expect(formatPromoTimeframe({ starts_at: '2026-12-07', ends_at: '2026-12-10' })).toBe(
      '2026-12-07 → 2026-12-10'
    );
  });

  it('computes true cash balance, separates sales vs cash, and excludes voided records', () => {
    const settings: BusinessSettings = {
      id: 's1',
      business_name: 'Creamies',
      tagline: 'Fresh & Tasty',
      currency_code: 'NGN',
      opening_cash_ngn: 125000,
      cutover_date: '2026-12-01',
      updated_at: '2026-12-01T00:00:00Z',
    };

    const categories: ExpenseCategory[] = [
      { id: 'cat-raw', name: 'Milk', group_type: 'raw_material', is_active: true },
      { id: 'cat-op', name: 'Fuel', group_type: 'operating', is_active: true },
    ];

    const orders: Order[] = [
      {
        id: 'o1',
        order_code: 'ORD-001',
        customer_id: 'c1',
        pricing_mode: 'promo',
        promo_deal_id: 'p1',
        bundle_count: 1,
        channel: 'WhatsApp',
        regular_total_ngn: 7500,
        discount_ngn: 1000,
        total_amount_ngn: 6500,
        amount_paid_ngn: 6500,
        balance_due_ngn: 0,
        payment_status: 'Paid',
        payment_method: 'Bank Transfer',
        delivery_status: 'Delivered',
        order_date: '2026-12-09',
        is_voided: false,
        created_at: '2026-12-09T10:00:00Z',
      },
      {
        id: 'o2',
        order_code: 'ORD-002',
        customer_id: 'c1',
        pricing_mode: 'retail',
        bundle_count: 1,
        channel: 'Phone',
        regular_total_ngn: 6000,
        discount_ngn: 0,
        total_amount_ngn: 6000,
        amount_paid_ngn: 0,
        balance_due_ngn: 6000,
        payment_status: 'Credit',
        delivery_status: 'Pending',
        order_date: '2026-12-09',
        is_voided: false,
        created_at: '2026-12-09T11:00:00Z',
      },
      {
        id: 'o3',
        order_code: 'ORD-003',
        pricing_mode: 'retail',
        bundle_count: 1,
        channel: 'Walk-in',
        regular_total_ngn: 3000,
        discount_ngn: 0,
        total_amount_ngn: 3000,
        amount_paid_ngn: 3000,
        balance_due_ngn: 0,
        payment_status: 'Paid',
        payment_method: 'Cash',
        delivery_status: 'Cancelled',
        order_date: '2026-12-09',
        is_voided: true,
        created_at: '2026-12-09T11:30:00Z',
      },
    ];

    const payments: Payment[] = [
      {
        id: 'pay1',
        customer_id: 'c1',
        order_id: 'o1',
        amount_ngn: 6500,
        payment_method: 'Bank Transfer',
        payment_type: 'order_upfront',
        paid_at: '2026-12-09T10:00:00Z',
      },
      {
        id: 'pay-voided',
        order_id: 'o3',
        amount_ngn: 3000,
        payment_method: 'Cash',
        payment_type: 'order_upfront',
        paid_at: '2026-12-09T11:30:00Z',
      },
      {
        id: 'pay-rep',
        customer_id: 'c1',
        amount_ngn: 4000,
        payment_method: 'Cash',
        payment_type: 'credit_repayment',
        note: 'Part debt repayment',
        paid_at: '2026-12-09T12:00:00Z',
      },
    ];

    const expenses: Expense[] = [
      {
        id: 'e1',
        category_id: 'cat-raw',
        amount_ngn: 20000,
        payment_method: 'Bank Transfer',
        expense_date: '2026-12-08',
        is_voided: false,
        created_at: '2026-12-08T09:00:00Z',
      },
      {
        id: 'e2',
        category_id: 'cat-op',
        amount_ngn: 5000,
        payment_method: 'Cash',
        expense_date: '2026-12-09',
        is_voided: false,
        created_at: '2026-12-09T09:00:00Z',
      },
      {
        id: 'e3-voided',
        category_id: 'cat-op',
        amount_ngn: 9000,
        payment_method: 'Cash',
        expense_date: '2026-12-09',
        is_voided: true,
        created_at: '2026-12-09T09:30:00Z',
      },
    ];

    const customers: Customer[] = [
      {
        id: 'c1',
        name: 'Tola',
        customer_type: 'retail',
        opening_debt_bf_ngn: 10000,
        current_balance_ngn: 12000,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];

    const batches: ProductionBatch[] = [
      {
        id: 'b1',
        batch_code: 'CRM-0912-A',
        product_id: 'prod-v',
        qty_produced: 40,
        qty_spoilt: 3,
        production_date: '2026-12-09',
        created_at: '2026-12-09T06:00:00Z',
      },
    ];

    const promos: PromoDeal[] = [
      {
        id: 'p1',
        name: '5-Pack',
        promo_type: 'bundle',
        bundle_qty: 5,
        regular_price_ngn: 7500,
        promo_price_ngn: 6500,
        eligible_product_ids: ['prod-v'],
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];

    const allTime = computeBusinessMetrics({
      settings,
      orders,
      payments,
      expenses,
      categories,
      customers,
      batches,
      promos,
    });

    // Total Sales = 6500 + 6000 (voided 3000 excluded)
    expect(allTime.totalSales).toBe(12500);
    // Cash In = 6500 upfront + 4000 repayment (voided 3000 excluded; credit order 0 upfront)
    expect(allTime.totalCashIn).toBe(10500);
    // Cash Out = 20000 raw + 5000 op (voided 9000 excluded)
    expect(allTime.rawMaterialSpend).toBe(20000);
    expect(allTime.operatingSpend).toBe(5000);
    expect(allTime.totalCashOut).toBe(25000);
    // Current Cash Balance = 125000 + 10500 - 25000 = 110500
    expect(allTime.currentCashBalance).toBe(110500);
    expect(allTime.totalCreditOwed).toBe(12000);
    expect(allTime.totalDebtBF).toBe(10000);
    expect(allTime.totalSpoilt).toBe(3);
    expect(allTime.promoOrdersCount).toBe(1);
    expect(allTime.totalPromoDiscounts).toBe(1000);

    // Period filter ("Today" = 2026-12-09) keeps true all-time cash balance, filters period outflow
    const todayOnly = computeBusinessMetrics({
      settings,
      orders,
      payments,
      expenses,
      categories,
      customers,
      batches,
      promos,
      range: { start: '2026-12-09', end: '2026-12-09' },
    });
    expect(todayOnly.currentCashBalance).toBe(110500);
    expect(todayOnly.rawMaterialSpend).toBe(0);
    expect(todayOnly.operatingSpend).toBe(5000);
    expect(todayOnly.netPeriodFlow).toBe(5500);

    // Cash ledger excludes voided upfront payment & voided expense
    const ledger = buildCashLedgerEntries({
      payments,
      expenses,
      orders,
      customers,
      categories,
      promos,
    });
    expect(ledger).toHaveLength(4);
    expect(ledger.some((e) => e.id === 'pay-voided')).toBe(false);
    expect(ledger.some((e) => e.id === 'exp-e3-voided')).toBe(false);

    // Flavor sales summary excludes voided order items
    const products: Product[] = [
      {
        id: 'prod-v',
        name: 'Vanilla Yoghurt',
        flavor: 'Vanilla',
        size_label: '500ml',
        retail_price_ngn: 1500,
        wholesale_price_ngn: 1200,
        opening_stock: 20,
        stock_available: 15,
        low_stock_threshold: 10,
        is_active: true,
        created_at: '2026-12-01T00:00:00Z',
      },
    ];
    const orderItems: OrderItem[] = [
      { id: 'oi1', order_id: 'o1', product_id: 'prod-v', quantity: 5, unit_price_ngn: 1300, line_total_ngn: 6500 },
      { id: 'oi-void', order_id: 'o3', product_id: 'prod-v', quantity: 2, unit_price_ngn: 1500, line_total_ngn: 3000 },
    ];
    const summary = computeFlavorSalesSummary({ products, orders, orderItems });
    expect(summary[0].unitsSold).toBe(5);
    expect(summary[0].revenueNgn).toBe(6500);
  });
});
