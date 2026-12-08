import { describe, expect, it, vi } from 'vitest';
import { exportCashLedgerCsv, exportExpensesCsv, exportSalesCsv } from '../csvExport';

describe('csvExport', () => {
  it('exports active sales, expenses, and cash ledger as UTF-8 BOM CSV downloads', () => {
    const createUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-csv');
    const revokeUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    const salesCount = exportSalesCsv({
      orders: [
        {
          id: 'o1',
          order_code: 'ORD-001',
          customer_id: 'c1',
          pricing_mode: 'retail',
          bundle_count: 1,
          channel: 'WhatsApp',
          regular_total_ngn: 3000,
          discount_ngn: 0,
          total_amount_ngn: 3000,
          amount_paid_ngn: 3000,
          balance_due_ngn: 0,
          payment_status: 'Paid',
          payment_method: 'Cash',
          delivery_status: 'Delivered',
          order_date: '2026-12-09',
          is_voided: false,
          created_at: '2026-12-09T10:00:00Z',
        },
        {
          id: 'o2',
          order_code: 'ORD-002',
          pricing_mode: 'retail',
          bundle_count: 1,
          channel: 'Walk-in',
          regular_total_ngn: 1500,
          discount_ngn: 0,
          total_amount_ngn: 1500,
          amount_paid_ngn: 1500,
          balance_due_ngn: 0,
          payment_status: 'Paid',
          delivery_status: 'Cancelled',
          order_date: '2026-12-09',
          is_voided: true,
          created_at: '2026-12-09T11:00:00Z',
        },
      ],
      orderItems: [
        {
          id: 'oi1',
          order_id: 'o1',
          product_id: 'p1',
          quantity: 2,
          unit_price_ngn: 1500,
          line_total_ngn: 3000,
        },
      ],
      customers: [
        {
          id: 'c1',
          name: 'Tola, Adeyemi',
          customer_type: 'retail',
          opening_debt_bf_ngn: 0,
          current_balance_ngn: 0,
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      products: [
        {
          id: 'p1',
          name: 'Vanilla Yoghurt',
          flavor: 'Vanilla',
          size_label: '500ml',
          retail_price_ngn: 1500,
          wholesale_price_ngn: 1200,
          opening_stock: 10,
          stock_available: 8,
          low_stock_threshold: 5,
          is_active: true,
          created_at: '2026-12-01T00:00:00Z',
        },
      ],
      promos: [],
      profiles: [],
    });

    expect(salesCount).toBe(1);

    const expCount = exportExpensesCsv({
      expenses: [
        {
          id: 'e1',
          category_id: 'cat1',
          amount_ngn: 12000,
          payment_method: 'Bank Transfer',
          supplier: 'Dairy "Best" Co',
          expense_date: '2026-12-09',
          is_voided: false,
          created_at: '2026-12-09T09:00:00Z',
        },
      ],
      categories: [{ id: 'cat1', name: 'Milk', group_type: 'raw_material', is_active: true }],
      profiles: [],
    });
    expect(expCount).toBe(1);

    const ledgerCount = exportCashLedgerCsv({
      entries: [
        {
          id: 'pay-1',
          direction: 'in',
          date: '2026-12-09',
          sortKey: '2026-12-09T10:00:00Z',
          title: 'Sale ORD-001',
          subtitle: 'Customer · Cash',
          paymentMethod: 'Cash',
          categoryLabel: 'Sales Cash In',
          amountNgn: 3000,
        },
      ],
      openingCashNgn: 50000,
      cutoverDate: '2026-12-01',
      currentCashBalance: 53000,
    });
    expect(ledgerCount).toBe(1);

    expect(createUrlSpy).toHaveBeenCalledTimes(3);
    expect(clickSpy).toHaveBeenCalledTimes(3);
    expect(revokeUrlSpy).toHaveBeenCalledTimes(3);

    createUrlSpy.mockRestore();
    revokeUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });
});
