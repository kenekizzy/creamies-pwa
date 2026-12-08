import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Cloud, Download, LogOut, PencilLine, Printer, RefreshCw, ShieldCheck } from 'lucide-react';
import { db } from '../db/dexieDb';
import { FlavorChip } from '../components/FlavorChip';
import { ModalSheet } from '../components/ModalSheet';
import {
  buildCashLedgerEntries,
  computeBusinessMetrics,
  computeFlavorSalesSummary,
  formatNgn,
} from '../services/calculations';
import {
  exportCashLedgerCsv,
  exportExpensesCsv,
  exportSalesCsv,
} from '../services/csvExport';
import { openPrintableBusinessReport } from '../services/pdfExport';
import { dataRepo } from '../services/dataRepo';
import type { Profile } from '../types/domain';

interface LedgerSetupPageProps {
  activeProfile: Profile | undefined;
  isCloudMode: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  onSelectProfile: (profileId: string) => void;
  onSyncNow: () => void;
  onSignOut?: () => void;
  onNotify: (message: string) => void;
}

export function LedgerSetupPage({
  activeProfile,
  isCloudMode,
  isOnline,
  isSyncing,
  pendingSyncCount,
  lastSyncedAt,
  lastSyncError,
  onSelectProfile,
  onSyncNow,
  onSignOut,
  onNotify,
}: LedgerSetupPageProps) {
  const isOwner = activeProfile?.role === 'owner';

  const settings = useLiveQuery(() => db.business_settings.toCollection().first(), []);
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];
  const orders = useLiveQuery(() => db.orders.toArray(), []) ?? [];
  const orderItems = useLiveQuery(() => db.order_items.toArray(), []) ?? [];
  const payments = useLiveQuery(() => db.payments.toArray(), []) ?? [];
  const expenses = useLiveQuery(() => db.expenses.toArray(), []) ?? [];
  const categories = useLiveQuery(() => db.expense_categories.toArray(), []) ?? [];
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const batches = useLiveQuery(() => db.production_batches.toArray(), []) ?? [];
  const promos = useLiveQuery(() => db.promo_deals.toArray(), []) ?? [];

  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'in' | 'out'>('all');
  const [openingModalOpen, setOpeningModalOpen] = useState(false);
  const [openingCashInput, setOpeningCashInput] = useState('0');
  const [cutoverDateInput, setCutoverDateInput] = useState('');
  const [openingStockInputs, setOpeningStockInputs] = useState<Record<string, string>>({});
  const [savingOpening, setSavingOpening] = useState(false);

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
      }),
    [settings, orders, payments, expenses, categories, customers, batches, promos]
  );

  const ledgerEntries = useMemo(
    () =>
      buildCashLedgerEntries({
        payments,
        expenses,
        orders,
        customers,
        categories,
        promos,
      }),
    [payments, expenses, orders, customers, categories, promos]
  );

  const filteredLedger =
    ledgerFilter === 'all'
      ? ledgerEntries
      : ledgerEntries.filter((entry) => entry.direction === ledgerFilter);

  const openOpeningModal = () => {
    setOpeningCashInput(String(settings?.opening_cash_ngn ?? 0));
    setCutoverDateInput(settings?.cutover_date ?? new Date().toISOString().slice(0, 10));
    const stockMap: Record<string, string> = {};
    for (const product of products) {
      stockMap[product.id] = String(product.opening_stock);
    }
    setOpeningStockInputs(stockMap);
    setOpeningModalOpen(true);
  };

  const handleSaveOpening = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingOpening(true);
    try {
      const openingStockByProductId: Record<string, number> = {};
      for (const product of products) {
        openingStockByProductId[product.id] = Math.max(
          0,
          Math.round(Number(openingStockInputs[product.id] || 0))
        );
      }

      const cashAmount = Math.max(0, Math.round(Number(openingCashInput || 0)));
      await dataRepo.saveOpeningBalances({
        openingCashNgn: cashAmount,
        cutoverDate: cutoverDateInput,
        openingStockByProductId,
      });
      setOpeningModalOpen(false);
      onNotify(`Opening balances updated (Cash B/F ${formatNgn(cashAmount)}).`);
    } finally {
      setSavingOpening(false);
    }
  };

  const handleExportSales = () => {
    const count = exportSalesCsv({
      orders,
      orderItems,
      customers,
      products,
      promos,
      profiles,
    });
    onNotify(`Exported ${count} sales record(s) to CSV.`);
  };

  const handleExportExpenses = () => {
    const count = exportExpensesCsv({
      expenses,
      categories,
      profiles,
    });
    onNotify(`Exported ${count} expense record(s) to CSV.`);
  };

  const handleExportLedger = () => {
    const count = exportCashLedgerCsv({
      entries: ledgerEntries,
      openingCashNgn: settings?.opening_cash_ngn ?? 0,
      cutoverDate: settings?.cutover_date ?? new Date().toISOString().slice(0, 10),
      currentCashBalance: metrics.currentCashBalance,
    });
    onNotify(`Exported Cash Ledger (${count} movement${count === 1 ? '' : 's'}) to CSV.`);
  };

  const handlePrintPdfReport = () => {
    const flavorSummary = computeFlavorSalesSummary({
      products: products.filter((p) => p.is_active),
      orders,
      orderItems,
    });
    const opened = openPrintableBusinessReport({
      settings,
      metrics,
      products,
      flavorSummary,
      customers,
      ledgerEntries,
    });
    if (!opened) {
      onNotify('Allow pop-ups to open the Printable PDF Summary Report.');
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Ledger, Setup &amp; Team</h1>
          <p className="text-[11px] text-slate-500">
            Existing business balances, cash ledger &amp; 3-seat team
          </p>
        </div>
        {isOwner ? (
          <button
            type="button"
            onClick={handleExportLedger}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card text-xs font-bold creamies-text hover:bg-sky-50 transition cursor-pointer shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Ledger CSV</span>
          </button>
        ) : null}
      </div>

      {/* Existing Business Opening Setup */}
      <section
        className="creamies-card rounded-2xl p-3.5 space-y-2.5"
        style={{ borderColor: '#7DD3FC' }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold creamies-text">
            Existing Business Opening Balances
          </span>
          {isOwner ? (
            <button
              type="button"
              onClick={openOpeningModal}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg creamies-soft creamies-text hover:bg-sky-200/70 transition cursor-pointer"
            >
              <PencilLine className="w-3 h-3" />
              <span>Edit</span>
            </button>
          ) : null}
        </div>

        {isOwner ? (
          <>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl creamies-canvas p-2.5">
                <div className="text-[10px] text-slate-500">Opening Cash B/F</div>
                <div className="font-extrabold tabular text-slate-900 mt-0.5">
                  {formatNgn(settings?.opening_cash_ngn ?? 0)}
                </div>
              </div>
              <div className="rounded-xl creamies-canvas p-2.5">
                <div className="text-[10px] text-slate-500">Cutover Date</div>
                <div className="font-extrabold tabular text-slate-900 mt-0.5">
                  {settings?.cutover_date ?? '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {products.map((product) => (
                <div
                  key={product.id}
                  className="rounded-xl creamies-canvas p-2 text-center space-y-0.5"
                >
                  <FlavorChip flavor={product.flavor} size="xs" />
                  <div className="text-xs font-extrabold tabular text-slate-900">
                    {product.opening_stock}
                  </div>
                  <div className="text-[10px] text-slate-400">opening B/F</div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="rounded-xl creamies-canvas p-2.5 text-xs text-slate-600">
            Opening Cash B/F, CSV exports, and full cash ledger totals are Owner-only.
          </div>
        )}
      </section>

      {/* Owner Cash Inflow & Outflow Ledger */}
      {isOwner ? (
        <>
          <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-xs font-extrabold text-slate-900">
                  Cash Inflow &amp; Outflow Ledger
                </h2>
                <p className="text-[10px] text-slate-400 tabular">
                  Opening {formatNgn(metrics.openingCashBF)} + In {formatNgn(metrics.totalCashIn)} −
                  Out {formatNgn(metrics.totalCashOut)}
                </p>
              </div>
              <span className="text-sm font-extrabold tabular creamies-text shrink-0">
                {formatNgn(metrics.currentCashBalance)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-sky-100/70">
              <button
                type="button"
                onClick={() => setLedgerFilter('all')}
                className={`py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  ledgerFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                All ({ledgerEntries.length})
              </button>
              <button
                type="button"
                onClick={() => setLedgerFilter('in')}
                className={`py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  ledgerFilter === 'in' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Cash In
              </button>
              <button
                type="button"
                onClick={() => setLedgerFilter('out')}
                className={`py-1 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                  ledgerFilter === 'out' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                Cash Out
              </button>
            </div>

            {filteredLedger.length === 0 ? (
              <p className="text-xs text-slate-400 py-2 text-center">
                No cash movements recorded yet. Paid sales, credit repayments, and expenses appear
                here automatically.
              </p>
            ) : (
              <div className="divide-y divide-sky-50 max-h-72 overflow-y-auto">
                {filteredLedger.map((entry) => (
                  <div
                    key={entry.id}
                    className="py-2 flex items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 truncate">{entry.title}</div>
                      <div className="text-[10px] text-slate-400 truncate">
                        {entry.date} · {entry.subtitle}
                      </div>
                    </div>
                    <div
                      className={`text-xs font-extrabold tabular shrink-0 ${
                        entry.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {entry.direction === 'in' ? '+' : '−'}
                      {formatNgn(entry.amountNgn)}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {ledgerFilter === 'all' ? (
              <div className="pt-2 border-t border-sky-100 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-slate-500">
                  Opening Cash B/F ({settings?.cutover_date ?? 'Cutover'})
                </span>
                <span className="font-extrabold tabular text-slate-700">
                  {formatNgn(metrics.openingCashBF)}
                </span>
              </div>
            ) : null}
          </section>

          {/* CSV & PDF Bookkeeping Exports */}
          <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
            <div>
              <h2 className="text-xs font-extrabold text-slate-900">Export Reports (CSV &amp; PDF)</h2>
              <p className="text-[11px] text-slate-500">
                Download NGN spreadsheets or print/save a formatted PDF business summary.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleExportSales}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] text-[11px] font-bold creamies-text hover:bg-sky-50 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Sales CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportExpenses}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] text-[11px] font-bold text-rose-700 hover:bg-rose-50/50 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Expenses CSV</span>
              </button>
              <button
                type="button"
                onClick={handleExportLedger}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] text-[11px] font-bold text-emerald-700 hover:bg-emerald-50/50 transition cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Cash Ledger CSV</span>
              </button>
              <button
                type="button"
                onClick={handlePrintPdfReport}
                className="flex items-center justify-center gap-1.5 py-2.5 px-2.5 rounded-xl creamies-primary text-white text-[11px] font-bold hover:opacity-95 transition cursor-pointer shadow-xs"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Print / PDF Report</span>
              </button>
            </div>
          </section>
        </>
      ) : null}

      {/* Creamies Team (1 Owner + 2 Staff) */}
      <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-extrabold text-slate-900">
            Creamies Team ({profiles.length}/3)
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] creamies-text font-bold">
            <ShieldCheck className="w-3.5 h-3.5" />
            Owner + 2 Staff
          </span>
        </div>
        <p className="text-[11px] text-slate-500">
          {isCloudMode
            ? 'Managed via Supabase Authentication. Add your 2 Staff accounts in Supabase Auth.'
            : 'Tap any team member below to preview Owner vs Staff permissions locally before connecting Supabase.'}
        </p>

        <div className="divide-y divide-sky-50">
          {profiles.map((member) => {
            const isCurrent = member.id === activeProfile?.id;
            const isMemberOwner = member.role === 'owner';
            return (
              <button
                key={member.id}
                type="button"
                disabled={isCloudMode}
                onClick={() => {
                  if (!isCloudMode) onSelectProfile(member.id);
                }}
                className={`w-full py-2 flex items-center justify-between gap-2 text-left rounded-xl px-1.5 transition ${
                  isCloudMode ? 'cursor-default' : 'hover:bg-sky-50/50 cursor-pointer'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                      isMemberOwner
                        ? 'creamies-primary text-white'
                        : 'bg-sky-100 creamies-text'
                    }`}
                  >
                    {member.full_name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {member.full_name}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      {isMemberOwner
                        ? 'Full access, promos & cash ledger'
                        : 'Orders, active promos, repayments & spoilage'}
                    </div>
                  </div>
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                    isCurrent ? 'creamies-primary text-white' : 'paid-soft'
                  }`}
                >
                  {isCurrent ? (isCloudMode ? 'You' : 'Viewing') : isCloudMode ? 'Active' : 'Switch'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Supabase Cloud Sync & Account Card */}
      <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Cloud className="w-4 h-4 creamies-sky-text" />
            <h2 className="text-xs font-extrabold text-slate-900">Supabase Cloud Sync</h2>
          </div>
          <span
            className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
              isCloudMode ? 'paid-soft' : 'credit-soft'
            }`}
          >
            {isCloudMode ? 'Connected' : 'Local Only'}
          </span>
        </div>

        {isCloudMode ? (
          <div className="space-y-2">
            <div className="text-[11px] text-slate-500 tabular">
              Pending offline queue: <strong className="text-slate-800">{pendingSyncCount}</strong>
              {lastSyncedAt ? ` · Last synced: ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
            </div>
            {lastSyncError ? (
              <div className="rounded-xl outflow-soft px-2.5 py-1.5 text-[11px] font-bold">
                Sync error: {lastSyncError}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!isOnline || isSyncing}
                onClick={onSyncNow}
                className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl creamies-primary text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span>{isSyncing ? 'Syncing…' : 'Sync Now'}</span>
              </button>
              {onSignOut ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center justify-center gap-1.5 py-2 rounded-xl creamies-canvas border border-[#DCEEFB] text-slate-700 text-xs font-bold hover:bg-slate-100 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Running in local-only mode. Add <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
            <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to{' '}
            <code className="font-mono">.env.local</code> and restart Vite to enable live Supabase
            sync across Owner &amp; Staff phones.
          </p>
        )}
      </section>

      {/* Edit Opening Balances Modal */}
      <ModalSheet
        open={openingModalOpen}
        title="Edit Opening Balances"
        subtitle="Carry over your existing cash and chiller stock into Creamies"
        onClose={() => setOpeningModalOpen(false)}
      >
        <form onSubmit={handleSaveOpening} className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="open-cash" className="text-xs font-bold text-slate-800 block mb-1">
                Opening Cash B/F (₦)
              </label>
              <input
                id="open-cash"
                type="number"
                min={0}
                inputMode="numeric"
                value={openingCashInput}
                onChange={(e) => setOpeningCashInput(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="open-date" className="text-xs font-bold text-slate-800 block mb-1">
                Cutover Date
              </label>
              <input
                id="open-date"
                type="date"
                value={cutoverDateInput}
                onChange={(e) => setCutoverDateInput(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <div className="text-xs font-bold text-slate-800">
              Opening Chiller Stock per Flavor
            </div>
            {products.map((product) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-2 rounded-xl creamies-canvas border border-[#DCEEFB] px-3 py-2"
              >
                <div>
                  <FlavorChip flavor={product.flavor} />
                  <div className="text-[10px] text-slate-400 mt-0.5 tabular">
                    Available now: {product.stock_available}
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`${product.flavor} opening stock`}
                  value={openingStockInputs[product.id] ?? '0'}
                  onChange={(e) =>
                    setOpeningStockInputs((prev) => ({
                      ...prev,
                      [product.id]: e.target.value,
                    }))
                  }
                  className="w-24 text-right text-sm font-extrabold tabular bg-white border border-[#DCEEFB] rounded-xl px-3 py-1.5 text-slate-900"
                />
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={savingOpening}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {savingOpening ? 'Saving…' : 'Save Opening Setup'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
