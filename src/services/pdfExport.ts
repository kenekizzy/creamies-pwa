import {
  formatNgn,
  type BusinessMetrics,
  type CashLedgerEntry,
  type FlavorSalesSummaryItem,
} from './calculations';
import type { BusinessSettings, Customer, Product } from '../types/domain';

function escapeHtml(text: string | number | null | undefined): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface PrintPdfReportInput {
  settings?: BusinessSettings;
  metrics: BusinessMetrics;
  products: Product[];
  flavorSummary: FlavorSalesSummaryItem[];
  customers: Customer[];
  ledgerEntries: CashLedgerEntry[];
}

export function openPrintableBusinessReport(input: PrintPdfReportInput): boolean {
  const reportWindow = window.open('', '_blank', 'width=900,height=720');
  if (!reportWindow) return false;

  const generatedAt = new Date().toLocaleString('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const logoUrl = `${window.location.origin}/creamies-logo.png`;
  const flavorMap = new Map(input.flavorSummary.map((f) => [f.productId, f]));
  const debtors = input.customers
    .filter((c) => c.current_balance_ngn > 0)
    .sort((a, b) => b.current_balance_ngn - a.current_balance_ngn);
  const recentLedger = input.ledgerEntries.slice(0, 30);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Creamies Business Report — ${escapeHtml(new Date().toISOString().slice(0, 10))}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px;
      font-family: 'Fira Sans', 'Segoe UI', system-ui, -apple-system, sans-serif;
      color: #111827;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.45;
    }
    .tabular { font-variant-numeric: tabular-nums; }
    .toolbar {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-bottom: 16px;
    }
    .btn {
      padding: 8px 14px;
      border-radius: 10px;
      border: 1px solid #DCEEFB;
      background: #1698E8;
      color: #FFFFFF;
      font-weight: 700;
      font-size: 12px;
      cursor: pointer;
    }
    .btn-sec {
      background: #F2F9FE;
      color: #0B6FB5;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding-bottom: 14px;
      border-bottom: 2px solid #1698E8;
      margin-bottom: 18px;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .brand img { height: 40px; width: auto; }
    .title { font-size: 18px; font-weight: 800; color: #0B6FB5; margin: 0; }
    .meta { text-align: right; color: #64748B; font-size: 11px; }
    .hero {
      background: linear-gradient(135deg, #1FA5F5 0%, #0B6FB5 100%);
      color: #FFFFFF;
      border-radius: 14px;
      padding: 16px 18px;
      display: grid;
      grid-template-columns: 1.4fr 1fr 1fr 1fr;
      gap: 12px;
      margin-bottom: 16px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .hero-label { font-size: 10px; opacity: 0.85; text-transform: uppercase; letter-spacing: 0.04em; }
    .hero-val { font-size: 18px; font-weight: 800; margin-top: 2px; }
    .hero-main { font-size: 22px; }
    .kpis {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi {
      border: 1px solid #DCEEFB;
      background: #F8FCFF;
      border-radius: 10px;
      padding: 10px 12px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .kpi-label { font-size: 10px; color: #64748B; font-weight: 600; }
    .kpi-val { font-size: 15px; font-weight: 800; margin-top: 2px; }
    h2 {
      font-size: 13px;
      font-weight: 800;
      color: #0B6FB5;
      margin: 18px 0 8px;
      padding-bottom: 4px;
      border-bottom: 1px solid #DCEEFB;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
    }
    th, td {
      text-align: left;
      padding: 7px 8px;
      border-bottom: 1px solid #E5F1FB;
      font-size: 11px;
    }
    th {
      background: #F2F9FE;
      color: #0B6FB5;
      font-weight: 700;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .pos { color: #047857; font-weight: 700; }
    .neg { color: #BE123C; font-weight: 700; }
    .amber { color: #B45309; font-weight: 700; }
    .empty { color: #64748B; font-style: italic; font-size: 11px; margin: 6px 0 12px; }
    @media print {
      .toolbar { display: none; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Print / Save as PDF</button>
    <button class="btn btn-sec" onclick="window.close()">Close</button>
  </div>

  <div class="header">
    <div class="brand">
      <img src="${escapeHtml(logoUrl)}" alt="Creamies" onerror="this.style.display='none'" />
      <div>
        <h1 class="title">Creamies — Business Summary Report</h1>
        <div style="color:#64748B;font-size:11px;">Fresh &amp; Tasty · NGN (₦) Cash Flow, Stock &amp; Credit</div>
      </div>
    </div>
    <div class="meta">
      <div><strong>Generated:</strong> ${escapeHtml(generatedAt)}</div>
      <div><strong>Cutover Date:</strong> ${escapeHtml(input.settings?.cutover_date ?? '—')}</div>
    </div>
  </div>

  <div class="hero">
    <div>
      <div class="hero-label">Current Cash Balance</div>
      <div class="hero-val hero-main tabular">${escapeHtml(formatNgn(input.metrics.currentCashBalance))}</div>
    </div>
    <div>
      <div class="hero-label">Opening Cash B/F</div>
      <div class="hero-val tabular">${escapeHtml(formatNgn(input.metrics.openingCashBF))}</div>
    </div>
    <div>
      <div class="hero-label">Total Cash In</div>
      <div class="hero-val tabular">+${escapeHtml(formatNgn(input.metrics.totalCashIn))}</div>
    </div>
    <div>
      <div class="hero-label">Total Cash Out</div>
      <div class="hero-val tabular">−${escapeHtml(formatNgn(input.metrics.totalCashOut))}</div>
    </div>
  </div>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Total Sales Recorded</div>
      <div class="kpi-val tabular">${escapeHtml(formatNgn(input.metrics.totalSales))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Credit Owed</div>
      <div class="kpi-val amber tabular">${escapeHtml(formatNgn(input.metrics.totalCreditOwed))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Raw Materials Spend</div>
      <div class="kpi-val neg tabular">${escapeHtml(formatNgn(input.metrics.rawMaterialSpend))}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Operating Expenses</div>
      <div class="kpi-val tabular">${escapeHtml(formatNgn(input.metrics.operatingSpend))}</div>
    </div>
  </div>

  <h2>Chiller Inventory &amp; Flavor Sales</h2>
  <table>
    <thead>
      <tr>
        <th>Product</th>
        <th>Size</th>
        <th class="num">Retail (₦)</th>
        <th class="num">Wholesale (₦)</th>
        <th class="num">Available Stock</th>
        <th class="num">Units Sold</th>
        <th class="num">Sales Value</th>
      </tr>
    </thead>
    <tbody>
      ${input.products
        .filter((p) => p.is_active)
        .map((p) => {
          const stats = flavorMap.get(p.id);
          return `<tr>
            <td><strong>${escapeHtml(p.flavor)}</strong></td>
            <td>${escapeHtml(p.size_label)}</td>
            <td class="num">${escapeHtml(formatNgn(p.retail_price_ngn))}</td>
            <td class="num">${escapeHtml(formatNgn(p.wholesale_price_ngn))}</td>
            <td class="num"><strong>${p.stock_available}</strong></td>
            <td class="num">${stats?.unitsSold ?? 0}</td>
            <td class="num">${escapeHtml(formatNgn(stats?.revenueNgn ?? 0))}</td>
          </tr>`;
        })
        .join('')}
    </tbody>
  </table>

  <h2>Outstanding Customer Credit (${debtors.length} Debtor${debtors.length === 1 ? '' : 's'})</h2>
  ${
    debtors.length === 0
      ? '<p class="empty">No outstanding customer balances.</p>'
      : `<table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Type</th>
              <th>Phone</th>
              <th class="num">Opening B/F</th>
              <th class="num">Balance Owed</th>
            </tr>
          </thead>
          <tbody>
            ${debtors
              .map(
                (c) => `<tr>
                  <td><strong>${escapeHtml(c.name)}</strong></td>
                  <td>${escapeHtml(c.customer_type === 'wholesale' ? 'Wholesale' : 'Customer')}</td>
                  <td>${escapeHtml(c.phone ?? '—')}</td>
                  <td class="num">${escapeHtml(formatNgn(c.opening_debt_bf_ngn))}</td>
                  <td class="num amber">${escapeHtml(formatNgn(c.current_balance_ngn))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`
  }

  <h2>Recent Cash Inflow &amp; Outflow Ledger (Latest ${recentLedger.length})</h2>
  ${
    recentLedger.length === 0
      ? '<p class="empty">No cash movements recorded yet.</p>'
      : `<table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Description</th>
              <th>Category</th>
              <th>Method</th>
              <th class="num">Amount (₦)</th>
            </tr>
          </thead>
          <tbody>
            ${recentLedger
              .map(
                (e) => `<tr>
                  <td class="tabular">${escapeHtml(e.date)}</td>
                  <td><strong>${escapeHtml(e.title)}</strong><div style="color:#64748B;font-size:10px;">${escapeHtml(e.subtitle)}</div></td>
                  <td>${escapeHtml(e.categoryLabel)}</td>
                  <td>${escapeHtml(e.paymentMethod)}</td>
                  <td class="num ${e.direction === 'in' ? 'pos' : 'neg'}">${e.direction === 'in' ? '+' : '−'}${escapeHtml(formatNgn(e.amountNgn))}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`
  }

  <script>
    window.addEventListener('load', function () {
      setTimeout(function () { window.print(); }, 250);
    });
  </script>
</body>
</html>`;

  reportWindow.document.open();
  reportWindow.document.write(html);
  reportWindow.document.close();
  return true;
}
