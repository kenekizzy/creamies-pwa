import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CalendarRange, Plus, Tag, TriangleAlert } from 'lucide-react';
import { db } from '../db/dexieDb';
import {
  computeBusinessMetrics,
  computeFlavorSalesSummary,
  formatNgn,
  getFlavorChipClass,
  isPromoLiveOnDate,
  resolvePeriodRange,
  toIsoDate,
  type PeriodPreset,
} from '../services/calculations';
import type { Profile, ScreenId } from '../types/domain';

interface DashboardPageProps {
  activeProfile: Profile | undefined;
  onNavigate: (screen: ScreenId) => void;
  onStartPromoSale: (promoId: string) => void;
}

const PERIOD_OPTIONS: Array<{ value: PeriodPreset; label: string }> = [
  { value: 'all', label: 'All Time' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'custom', label: 'Custom' },
];

export function DashboardPage({
  activeProfile,
  onNavigate,
  onStartPromoSale,
}: DashboardPageProps) {
  const isOwner = activeProfile?.role === 'owner';

  const [period, setPeriod] = useState<PeriodPreset>('all');
  const [customStart, setCustomStart] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    return toIsoDate(d);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => toIsoDate(new Date()));

  const settings = useLiveQuery(() => db.business_settings.toCollection().first(), []);
  const allProducts = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const products = useMemo(() => allProducts.filter((p) => p.is_active), [allProducts]);
  const promos = useLiveQuery(() => db.promo_deals.toArray(), []) ?? [];
  const orders = useLiveQuery(() => db.orders.toArray(), []) ?? [];
  const orderItems = useLiveQuery(() => db.order_items.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.expense_categories.toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const batches = useLiveQuery(() => db.production_batches.toArray(), []) ?? [];

  const dateRange = useMemo(
    () => resolvePeriodRange(period, customStart, customEnd),
    [period, customStart, customEnd]
  );

  const metrics = useMemo(
    () =>
      computeBusinessMetrics({
        settings,
        orders,
        payments,
        expenses,
        categories,
        customers,
        batches,
        promos,
        range: dateRange,
      }),
    [settings, orders, payments, expenses, categories, customers, batches, promos, dateRange]
  );

  const flavorSummary = useMemo(
    () =>
      computeFlavorSalesSummary({
        products,
        orders,
        orderItems,
        range: dateRange,
      }),
    [products, orders, orderItems, dateRange]
  );

  const totalUnitsSold = flavorSummary.reduce((sum, f) => sum + f.unitsSold, 0);
  const today = toIsoDate(new Date());
  const activePromos = promos.filter((p) => isPromoLiveOnDate(p, today));
  const topPromo = activePromos[0];
  const periodLabel =
    period === 'all'
      ? 'All Time'
      : period === 'today'
        ? 'Today'
        : period === 'week'
          ? 'This Week'
          : period === 'month'
            ? 'This Month'
            : `${customStart} → ${customEnd}`;

  return (
    <div className="space-y-3.5">
      {/* Period Filter Pills (Owner & Insights) */}
      <section className="space-y-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {PERIOD_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setPeriod(opt.value)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold whitespace-nowrap transition cursor-pointer ${
                period === opt.value
                  ? 'creamies-primary text-white shadow-xs'
                  : 'creamies-card text-slate-600 hover:bg-sky-50'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {period === 'custom' ? (
          <div className="creamies-card rounded-xl p-2 flex items-center gap-2 text-xs">
            <CalendarRange className="w-3.5 h-3.5 creamies-text shrink-0" />
            <input
              type="date"
              aria-label="Start date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="flex-1 min-w-0 text-[11px] font-semibold creamies-canvas border border-[#DCEEFB] rounded-lg px-2 py-1"
            />
            <span className="text-[11px] text-slate-400 font-bold">to</span>
            <input
              type="date"
              aria-label="End date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="flex-1 min-w-0 text-[11px] font-semibold creamies-canvas border border-[#DCEEFB] rounded-lg px-2 py-1"
            />
          </div>
        ) : null}
      </section>

      {/* Hero Card: Owner True Cash Position vs Staff Summary */}
      {isOwner ? (
        <>
          <section className="rounded-2xl creamies-primary-deep text-white p-4 space-y-2.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-sky-100 font-medium">Current Cash Balance</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 font-semibold tabular">
                Incl. Opening {formatNgn(metrics.openingCashBF)}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <div className="text-2xl font-extrabold tabular tracking-tight">
                {formatNgn(metrics.currentCashBalance)}
              </div>
              {period !== 'all' ? (
                <span className="text-[11px] text-sky-100 font-semibold tabular">
                  Net ({periodLabel}):{' '}
                  <strong>
                    {metrics.netPeriodFlow >= 0 ? '+' : ''}
                    {formatNgn(metrics.netPeriodFlow)}
                  </strong>
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-white/20">
              <div>
                <div className="text-[10px] text-sky-100">
                  {period === 'all' ? 'Cash In (Sales + Repaid)' : `Cash In (${periodLabel})`}
                </div>
                <div className="text-sm font-bold tabular">+{formatNgn(metrics.totalCashIn)}</div>
              </div>
              <div>
                <div className="text-[10px] text-sky-100">
                  {period === 'all' ? 'Cash Out (Raw + Ops)' : `Cash Out (${periodLabel})`}
                </div>
                <div className="text-sm font-bold tabular text-rose-200">
                  −{formatNgn(metrics.totalCashOut)}
                </div>
              </div>
            </div>
          </section>

          {/* 2x2 KPI Grid */}
          <section className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="creamies-card rounded-2xl p-3 text-left hover:border-sky-300 transition cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 font-medium">Sales Recorded</div>
              <div className="text-base font-extrabold tabular text-slate-900 mt-0.5">
                {formatNgn(metrics.totalSales)}
              </div>
              <div className="text-[10px] creamies-text font-semibold mt-0.5 tabular">
                {metrics.periodOrderCount} order{metrics.periodOrderCount === 1 ? '' : 's'} ·{' '}
                {totalUnitsSold} bottles
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('credit')}
              className="creamies-card rounded-2xl p-3 text-left hover:border-sky-300 transition cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 font-medium">Total Credit Owed</div>
              <div className="text-base font-extrabold tabular text-amber-700 mt-0.5">
                {formatNgn(metrics.totalCreditOwed)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5 tabular">
                Incl. {formatNgn(metrics.totalDebtBF)} Debt B/F
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="creamies-card rounded-2xl p-3 text-left hover:border-sky-300 transition cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 font-medium">Raw Materials Spend</div>
              <div className="text-base font-extrabold tabular text-rose-700 mt-0.5">
                {formatNgn(metrics.rawMaterialSpend)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Milk, flavors, bottles</div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="creamies-card rounded-2xl p-3 text-left hover:border-sky-300 transition cursor-pointer"
            >
              <div className="text-[11px] text-slate-500 font-medium">Other Expenses</div>
              <div className="text-base font-extrabold tabular text-slate-800 mt-0.5">
                {formatNgn(metrics.operatingSpend)}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">Fuel, chiller, delivery</div>
            </button>
          </section>
        </>
      ) : (
        <section className="rounded-2xl creamies-primary-deep text-white p-4 space-y-1.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-sky-100 font-semibold">
              {activeProfile?.full_name ?? 'Staff'}
            </span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 font-semibold">
              Staff Access
            </span>
          </div>
          <div className="text-lg font-extrabold tabular">
            {metrics.periodOrderCount} Orders · {metrics.activePromosCount} Active Promos
          </div>
          <p className="text-xs text-sky-100 leading-relaxed">
            Take Customer, Wholesale, or Promo orders with flavor splits, collect repayments, and
            log batches &amp; spoilage.
          </p>
        </section>
      )}

      {/* Active Promo Banner */}
      {topPromo ? (
        <section
          className="creamies-card rounded-2xl p-3.5 flex items-center justify-between gap-3"
          style={{ background: 'linear-gradient(90deg, #E8F6FE 0%, #FFFFFF 100%)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] px-2 py-0.5 rounded-full creamies-primary text-white font-bold">
                ACTIVE SALE
              </span>
              <span className="text-xs font-extrabold text-slate-900 truncate">
                {topPromo.name}
              </span>
            </div>
            <div className="text-xs text-slate-600 mt-1">
              <strong className="creamies-text tabular">
                {formatNgn(topPromo.promo_price_ngn)}
              </strong>{' '}
              for {topPromo.bundle_qty}
              <span className="line-through text-slate-400 ml-1.5 tabular">
                {formatNgn(topPromo.regular_price_ngn)}
              </span>
              {topPromo.ends_at ? (
                <span className="text-[10px] font-semibold text-amber-700 ml-1.5 tabular">
                  · Ends {topPromo.ends_at}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onStartPromoSale(topPromo.id)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl creamies-primary text-white text-xs font-bold shrink-0 hover:opacity-95 transition cursor-pointer shadow-xs"
          >
            <span>Sell Deal</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>
      ) : null}

      {/* Chiller Stock by Flavor */}
      <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold text-slate-800">
            Chiller Stock ({products.reduce((s, p) => s + p.stock_available, 0)} bottles)
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-[11px] font-bold creamies-text hover:underline cursor-pointer"
          >
            Update Stock →
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {products.map((product) => {
            const isLow = product.stock_available <= product.low_stock_threshold;
            return (
              <button
                key={product.id}
                type="button"
                onClick={() => onNavigate('inventory')}
                className={`rounded-xl p-2.5 text-center transition hover:brightness-98 cursor-pointer ${getFlavorChipClass(product.flavor)}`}
              >
                <div className="text-[11px] font-bold truncate">{product.flavor}</div>
                <div className="text-base font-extrabold tabular mt-0.5">
                  {product.stock_available}
                </div>
                <div className="text-[10px] opacity-85 font-medium">
                  {product.stock_available === 0
                    ? 'Tap to set'
                    : isLow
                      ? 'Low stock'
                      : 'bottles'}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Flavor Sales & Promo Insights */}
      <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-slate-800">
            Flavor Sales ({periodLabel})
          </h2>
          <span className="text-[10px] px-2 py-0.5 rounded-full promo-soft font-bold tabular">
            {metrics.promoOrdersCount} promo · {formatNgn(metrics.totalPromoDiscounts)} saved
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {flavorSummary.map((item) => (
            <div
              key={item.productId}
              className="rounded-xl creamies-canvas border border-[#DCEEFB] p-2 text-center"
            >
              <div className="text-[11px] font-bold text-slate-700 truncate">{item.flavor}</div>
              <div className="text-sm font-extrabold tabular text-slate-900 mt-0.5">
                {item.unitsSold} <span className="text-[10px] font-semibold text-slate-400">sold</span>
              </div>
              {isOwner ? (
                <div className="text-[10px] font-bold creamies-text tabular mt-0.5">
                  {formatNgn(item.revenueNgn)}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </section>

      {/* Quick Actions */}
      <section className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => onNavigate('new-sale')}
          className="flex items-center justify-center gap-1 py-2.5 rounded-xl creamies-primary text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>New Sale</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('promos')}
          className="flex items-center justify-center gap-1 py-2.5 rounded-xl creamies-card creamies-text text-xs font-bold hover:bg-sky-50 transition cursor-pointer"
        >
          <Tag className="w-3.5 h-3.5" />
          <span>Promos ({metrics.activePromosCount})</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className="flex items-center justify-center gap-1 py-2.5 rounded-xl creamies-card text-slate-800 text-xs font-bold hover:bg-sky-50 transition cursor-pointer"
        >
          <TriangleAlert className="w-3.5 h-3.5 text-rose-600" />
          <span>Spoilage ({metrics.totalSpoilt})</span>
        </button>
      </section>
    </div>
  );
}
