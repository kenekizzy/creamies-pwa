import type { CashLedgerEntry } from './calculations';
import type {
  Customer,
  Expense,
  ExpenseCategory,
  Order,
  OrderItem,
  Product,
  Profile,
  PromoDeal,
} from '../types/domain';

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvContent(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  // UTF-8 BOM ensures Excel renders Naira symbol (₦) cleanly
  return `\uFEFF${lines.join('\r\n')}`;
}

function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportSalesCsv(params: {
  orders: Order[];
  orderItems: OrderItem[];
  customers: Customer[];
  products: Product[];
  promos: PromoDeal[];
  profiles: Profile[];
}): number {
  const customerMap = new Map(params.customers.map((c) => [c.id, c]));
  const productMap = new Map(params.products.map((p) => [p.id, p]));
  const promoMap = new Map(params.promos.map((p) => [p.id, p]));
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));

  const activeOrders = params.orders.filter((o) => !o.is_voided);
  const headers = [
    'Order Code',
    'Order Date',
    'Customer',
    'Pricing Mode',
    'Promo Deal',
    'Channel',
    'Flavors Breakdown',
    'Regular Total (NGN)',
    'Discount (NGN)',
    'Final Total (NGN)',
    'Paid Now (NGN)',
    'Credit Due (NGN)',
    'Payment Status',
    'Payment Method',
    'Delivery Status',
    'Recorded By',
  ];

  const rows = activeOrders.map((order) => {
    const cust = order.customer_id ? customerMap.get(order.customer_id)?.name : 'Walk-in Customer';
    const promo = order.promo_deal_id ? promoMap.get(order.promo_deal_id)?.name : '';
    const recorder = order.recorded_by ? profileMap.get(order.recorded_by)?.full_name : '';
    const flavors = params.orderItems
      .filter((it) => it.order_id === order.id)
      .map((it) => `${it.quantity}x ${productMap.get(it.product_id)?.flavor ?? 'Yoghurt'}`)
      .join(' + ');

    return [
      order.order_code,
      order.order_date,
      cust ?? 'Walk-in Customer',
      order.pricing_mode,
      promo ?? '',
      order.channel,
      flavors,
      order.regular_total_ngn,
      order.discount_ngn,
      order.total_amount_ngn,
      order.amount_paid_ngn,
      order.balance_due_ngn,
      order.payment_status,
      order.payment_method ?? 'Credit',
      order.delivery_status,
      recorder ?? '',
    ];
  });

  triggerCsvDownload(`creamies-sales-${todayStamp()}.csv`, buildCsvContent(headers, rows));
  return activeOrders.length;
}

export function exportExpensesCsv(params: {
  expenses: Expense[];
  categories: ExpenseCategory[];
  profiles: Profile[];
}): number {
  const categoryMap = new Map(params.categories.map((c) => [c.id, c]));
  const profileMap = new Map(params.profiles.map((p) => [p.id, p]));
  const activeExpenses = params.expenses.filter((e) => !e.is_voided);

  const headers = [
    'Expense Date',
    'Group',
    'Category',
    'Amount (NGN)',
    'Payment Method',
    'Supplier',
    'Quantity / Note',
    'Recorded By',
  ];

  const rows = activeExpenses.map((exp) => {
    const cat = categoryMap.get(exp.category_id);
    const recorder = exp.recorded_by ? profileMap.get(exp.recorded_by)?.full_name : '';
    return [
      exp.expense_date,
      cat?.group_type === 'raw_material' ? 'Raw Materials' : 'Operating',
      cat?.name ?? 'Uncategorized',
      exp.amount_ngn,
      exp.payment_method,
      exp.supplier ?? '',
      exp.quantity_note ?? '',
      recorder ?? '',
    ];
  });

  triggerCsvDownload(`creamies-expenses-${todayStamp()}.csv`, buildCsvContent(headers, rows));
  return activeExpenses.length;
}

export function exportCashLedgerCsv(params: {
  entries: CashLedgerEntry[];
  openingCashNgn: number;
  cutoverDate: string;
  currentCashBalance: number;
}): number {
  const headers = [
    'Date',
    'Type',
    'Category',
    'Description',
    'Details',
    'Payment Method',
    'Cash In (NGN)',
    'Cash Out (NGN)',
  ];

  const rows: Array<Array<string | number>> = [
    [
      params.cutoverDate,
      'Opening Balance',
      'Opening Cash B/F',
      'Existing Business Opening Cash Brought Forward',
      'Cutover baseline',
      'Opening',
      params.openingCashNgn,
      0,
    ],
    ...params.entries.map((entry) => [
      entry.date,
      entry.direction === 'in' ? 'Cash In' : 'Cash Out',
      entry.categoryLabel,
      entry.title,
      entry.subtitle,
      entry.paymentMethod,
      entry.direction === 'in' ? entry.amountNgn : 0,
      entry.direction === 'out' ? entry.amountNgn : 0,
    ]),
    [
      todayStamp(),
      'Summary',
      'Current Cash Balance',
      'Opening Cash B/F + Total Cash In - Total Cash Out',
      '',
      '',
      params.currentCashBalance,
      0,
    ],
  ];

  triggerCsvDownload(`creamies-cash-ledger-${todayStamp()}.csv`, buildCsvContent(headers, rows));
  return params.entries.length;
}
