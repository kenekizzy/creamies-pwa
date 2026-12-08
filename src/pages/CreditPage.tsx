import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Ban,
  Banknote,
  BookOpen,
  PencilLine,
  Plus,
  ShoppingBag,
  UserPlus,
  Users,
} from 'lucide-react';
import { db } from '../db/dexieDb';
import { EditSaleModal } from '../components/EditSaleModal';
import { FlavorChip } from '../components/FlavorChip';
import { LogSaleForm } from '../components/LogSaleForm';
import { ModalSheet } from '../components/ModalSheet';
import { formatNgn } from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type {
  Customer,
  CustomerType,
  Order,
  PaymentMethod,
  Profile,
  ScreenId,
} from '../types/domain';

interface CreditPageProps {
  activeProfile: Profile | undefined;
  onNavigate: (screen: ScreenId) => void;
  onNotify: (message: string) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Bank Transfer', 'Cash', 'POS'];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function CreditPage({ activeProfile, onNavigate, onNotify }: CreditPageProps) {
  const isOwner = activeProfile?.role === 'owner';

  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []) ?? [];
  const orders =
    useLiveQuery(
      () =>
        db.orders
          .toArray()
          .then((rows) =>
            rows.sort(
              (a, b) =>
                b.order_date.localeCompare(a.order_date) ||
                b.created_at.localeCompare(a.created_at)
            )
          ),
      []
    ) ?? [];
  const orderItems = useLiveQuery(() => db.order_items.toArray(), []) ?? [];
  const payments =
    useLiveQuery(() => db.payments.orderBy('paid_at').reverse().toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];

  const productMap = new Map(products.map((p) => [p.id, p]));
  const customerMap = new Map(customers.map((c) => [c.id, c]));

  const [filter, setFilter] = useState<'all' | 'debtors'>('all');

  // --- Log Sale Modal State ---
  const [saleModalOpen, setSaleModalOpen] = useState(false);
  const [saleForCustomer, setSaleForCustomer] = useState<Customer | null>(null);

  // --- Add Customer / Debt B/F Modal State ---
  const [customerModalOpen, setCustomerModalOpen] = useState(false);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custType, setCustType] = useState<CustomerType>('retail');
  const [custDebtBF, setCustDebtBF] = useState('0');
  const [custError, setCustError] = useState<string | null>(null);
  const [savingCust, setSavingCust] = useState(false);

  // --- Collect Repayment Modal State ---
  const [repayCustomer, setRepayCustomer] = useState<Customer | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMethod, setRepayMethod] = useState<PaymentMethod>('Bank Transfer');
  const [repayDate, setRepayDate] = useState(todayIsoDate());
  const [repayNote, setRepayNote] = useState('');
  const [repayError, setRepayError] = useState<string | null>(null);
  const [savingRepay, setSavingRepay] = useState(false);

  // --- Edit / Cancel Logged Sale State ---
  const [editOrderTarget, setEditOrderTarget] = useState<Order | null>(null);
  const [cancelOrderTarget, setCancelOrderTarget] = useState<Order | null>(null);
  const [cancellingOrder, setCancellingOrder] = useState(false);

  // --- Customer Credit Ledger Drawer State ---
  const [ledgerCustomerId, setLedgerCustomerId] = useState<string | null>(null);
  const ledgerCustomer = ledgerCustomerId ? customerMap.get(ledgerCustomerId) ?? null : null;

  const debtors = customers.filter((c) => c.current_balance_ngn > 0);
  const visibleCustomers = filter === 'debtors' ? debtors : customers;
  const totalOwed = customers.reduce((sum, c) => sum + c.current_balance_ngn, 0);
  const totalDebtBF = customers.reduce((sum, c) => sum + c.opening_debt_bf_ngn, 0);

  const recentOrders = orders.filter((o) => !o.is_voided).slice(0, 5);

  const openSaleModal = (customer: Customer | null) => {
    setSaleForCustomer(customer);
    setSaleModalOpen(true);
  };

  const handleSaleSaved = (order: Order, customerName?: string) => {
    setSaleModalOpen(false);
    setSaleForCustomer(null);
    const who = customerName ? ` for ${customerName}` : '';
    const creditNote =
      order.balance_due_ngn > 0
        ? ` · +${formatNgn(order.balance_due_ngn)} credit`
        : ' · Paid in full';
    onNotify(`Saved ${order.order_code} (${formatNgn(order.total_amount_ngn)})${who}${creditNote}. Stock deducted!`);
  };

  const handleConfirmCancelOrder = async () => {
    if (!cancelOrderTarget) return;
    setCancellingOrder(true);
    try {
      await dataRepo.voidOrder(cancelOrderTarget.id);
      onNotify(
        `Cancelled ${cancelOrderTarget.order_code}. Bottles returned to stock & credit reversed.`
      );
      setCancelOrderTarget(null);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Could not cancel order.');
    } finally {
      setCancellingOrder(false);
    }
  };

  const openCustomerModal = () => {
    setCustName('');
    setCustPhone('');
    setCustType('retail');
    setCustDebtBF('0');
    setCustError(null);
    setCustomerModalOpen(true);
  };

  const handleCreateCustomer = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!custName.trim()) {
      setCustError('Please enter the customer name.');
      return;
    }
    const debt = isOwner ? Math.max(0, Math.round(Number(custDebtBF || 0))) : 0;

    setSavingCust(true);
    setCustError(null);
    try {
      const created = await dataRepo.createCustomer({
        name: custName,
        phone: custPhone,
        customerType: custType,
        openingDebtBfNgn: debt,
      });
      setCustomerModalOpen(false);
      onNotify(
        debt > 0
          ? `Added ${created.name} with Debt B/F of ${formatNgn(debt)}.`
          : `Added customer ${created.name}.`
      );
    } catch (err: unknown) {
      setCustError(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setSavingCust(false);
    }
  };

  const openRepayModal = (customer: Customer) => {
    setRepayCustomer(customer);
    setRepayAmount(String(customer.current_balance_ngn));
    setRepayMethod('Bank Transfer');
    setRepayDate(todayIsoDate());
    setRepayNote('');
    setRepayError(null);
  };

  const handleSaveRepayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repayCustomer) return;
    const amt = Number(repayAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setRepayError('Enter a repayment amount greater than ₦0.');
      return;
    }

    setSavingRepay(true);
    setRepayError(null);
    try {
      const payment = await dataRepo.recordCreditRepayment({
        customerId: repayCustomer.id,
        amountNgn: amt,
        paymentMethod: repayMethod,
        paidDate: repayDate,
        note: repayNote,
        recordedBy: activeProfile?.id,
      });
      setRepayCustomer(null);
      onNotify(
        `Collected ${formatNgn(payment.amount_ngn)} from ${repayCustomer.name}. Cash Inflow updated!`
      );
    } catch (err: unknown) {
      setRepayError(err instanceof Error ? err.message : 'Could not record repayment.');
    } finally {
      setSavingRepay(false);
    }
  };

  // Ledger entries for selected customer
  const ledgerOrders = ledgerCustomer
    ? orders.filter((o) => o.customer_id === ledgerCustomer.id && !o.is_voided)
    : [];
  const ledgerRepayments = ledgerCustomer
    ? payments.filter(
        (p) => p.customer_id === ledgerCustomer.id && p.payment_type === 'credit_repayment'
      )
    : [];

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Customers &amp; Credit</h1>
          <p className="text-[11px] text-slate-500">
            Log paid, partial or unpaid sales &amp; collect repayments
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={openCustomerModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card creamies-text text-[11px] font-bold hover:bg-sky-50 transition cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" />
            <span>{isOwner ? '+ Debt B/F' : '+ Customer'}</span>
          </button>
          <button
            type="button"
            onClick={() => openSaleModal(null)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl creamies-primary text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Log Sale</span>
          </button>
        </div>
      </div>

      {/* Total Credit Owed Card */}
      <section className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5 flex items-center justify-between gap-3">
        <div>
          <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wide">
            Total Credit Owed
          </div>
          <div className="text-xl font-extrabold tabular text-amber-950 mt-0.5">
            {formatNgn(totalOwed)}
          </div>
        </div>
        <div className="text-right text-[11px] text-amber-900 font-semibold">
          <div>
            {debtors.length} debtor{debtors.length === 1 ? '' : 's'}
          </div>
          <div className="text-[10px] opacity-80 tabular">
            Incl. {formatNgn(totalDebtBF)} B/F
          </div>
        </div>
      </section>

      {/* Filter Toggle */}
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-sky-100/70">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
            filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          All Customers ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('debtors')}
          className={`py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
            filter === 'debtors' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
          }`}
        >
          Owing Money ({debtors.length})
        </button>
      </div>

      {/* Customer List */}
      {visibleCustomers.length === 0 ? (
        <section className="creamies-card rounded-2xl p-5 text-center space-y-3">
          <div className="mx-auto w-11 h-11 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900">
              {filter === 'debtors' ? 'No Unpaid Balances' : 'No Customers Added Yet'}
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              {filter === 'debtors'
                ? 'All customers are currently settled at ₦0.'
                : 'Add a customer (or existing debtor with Debt B/F) or tap Log Sale to record a paid, part-payment, or unpaid sale.'}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={openCustomerModal}
              className="px-3 py-2 rounded-xl creamies-soft creamies-text text-xs font-bold cursor-pointer"
            >
              {isOwner ? '+ Add Customer / Debt B/F' : '+ Add Customer'}
            </button>
            <button
              type="button"
              onClick={() => openSaleModal(null)}
              className="px-3 py-2 rounded-xl creamies-primary text-white text-xs font-bold cursor-pointer"
            >
              + Log Sale
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-2.5">
          {visibleCustomers.map((customer) => {
            const owesMoney = customer.current_balance_ngn > 0;
            return (
              <div key={customer.id} className="creamies-card rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900 truncate">
                        {customer.name}
                      </span>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                          customer.customer_type === 'wholesale'
                            ? 'wholesale-soft'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {customer.customer_type === 'wholesale' ? 'Wholesale' : 'Customer'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {customer.phone || 'No phone'}
                      {customer.opening_debt_bf_ngn > 0 ? (
                        <>
                          {' '}
                          ·{' '}
                          <span className="text-amber-700 font-semibold tabular">
                            B/F {formatNgn(customer.opening_debt_bf_ngn)}
                          </span>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-extrabold tabular ${
                        owesMoney ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {owesMoney ? formatNgn(customer.current_balance_ngn) : '₦0'}
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400">
                      {owesMoney ? 'Balance owed' : 'Settled'}
                    </div>
                  </div>
                </div>

                {/* Per-Customer Quick Actions */}
                <div className="flex items-center gap-1.5 pt-2 border-t border-sky-50">
                  <button
                    type="button"
                    onClick={() => openSaleModal(customer)}
                    className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl creamies-soft creamies-text text-[11px] font-extrabold hover:bg-sky-200/70 transition cursor-pointer"
                  >
                    <ShoppingBag className="w-3.5 h-3.5" />
                    <span>Log Sale</span>
                  </button>

                  {owesMoney ? (
                    <button
                      type="button"
                      onClick={() => openRepayModal(customer)}
                      className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-xl creamies-primary text-white text-[11px] font-extrabold hover:opacity-95 transition cursor-pointer"
                    >
                      <Banknote className="w-3.5 h-3.5" />
                      <span>Collect ₦</span>
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={() => setLedgerCustomerId(customer.id)}
                    className="inline-flex items-center justify-center gap-1 py-1.5 px-2.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-bold hover:bg-slate-200 transition cursor-pointer"
                    title="View customer credit ledger"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Ledger</span>
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Recent Sales Activity Logged */}
      {recentOrders.length > 0 ? (
        <section className="space-y-2 pt-1">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-extrabold text-slate-800">Recent Sales Logged</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="text-[11px] font-bold creamies-text hover:underline cursor-pointer"
            >
              View All Orders →
            </button>
          </div>

          <div className="space-y-2">
            {recentOrders.map((order) => {
              const cust = order.customer_id ? customerMap.get(order.customer_id) : undefined;
              const items = orderItems.filter((it) => it.order_id === order.id);
              const statusCls =
                order.payment_status === 'Paid'
                  ? 'paid-soft'
                  : order.payment_status === 'Partial'
                    ? 'credit-soft'
                    : 'outflow-soft';

              return (
                <div key={order.id} className="creamies-card rounded-2xl p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {cust?.name ?? 'Walk-in Customer'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        {order.order_code} · {order.order_date} · {order.channel}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${statusCls}`}
                    >
                      {order.payment_status === 'Credit'
                        ? 'Unpaid'
                        : order.payment_status === 'Partial'
                          ? 'Part Paid'
                          : 'Paid'}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {items.map((it) => {
                      const prod = productMap.get(it.product_id);
                      return prod ? (
                        <FlavorChip key={it.id} flavor={prod.flavor} quantity={it.quantity} size="xs" />
                      ) : null;
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] pt-1.5 border-t border-sky-50 tabular">
                    <div className="text-slate-600 min-w-0">
                      Total: <strong className="text-slate-900">{formatNgn(order.total_amount_ngn)}</strong>
                      {order.balance_due_ngn > 0 ? (
                        <span className="font-extrabold text-amber-700 ml-1.5">
                          ({formatNgn(order.balance_due_ngn)} due)
                        </span>
                      ) : (
                        <span className="font-bold text-emerald-700 ml-1.5">Settled</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditOrderTarget(order)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg creamies-soft creamies-text text-[10px] font-bold hover:bg-sky-200/70 transition cursor-pointer"
                      >
                        <PencilLine className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      {isOwner || order.delivery_status === 'Pending' ? (
                        <button
                          type="button"
                          onClick={() => setCancelOrderTarget(order)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg outflow-soft text-[10px] font-bold hover:brightness-95 transition cursor-pointer"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Cancel</span>
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Modal 1: Log Sale (Paid / Part Payment / Unpaid) */}
      <ModalSheet
        open={saleModalOpen}
        title={saleForCustomer ? `Log Sale · ${saleForCustomer.name}` : 'Log Sale (Paid / Part / Unpaid)'}
        subtitle="Automatically updates credit balance & deducts chiller stock"
        onClose={() => {
          setSaleModalOpen(false);
          setSaleForCustomer(null);
        }}
      >
        <LogSaleForm
          activeProfile={activeProfile}
          initialCustomerId={saleForCustomer?.id}
          initialPaymentStatus="Credit"
          onSaved={handleSaleSaved}
          onGoToInventory={() => {
            setSaleModalOpen(false);
            setSaleForCustomer(null);
            onNavigate('inventory');
          }}
        />
      </ModalSheet>

      {/* Modal 2: Add Customer / Existing Debt B/F */}
      <ModalSheet
        open={customerModalOpen}
        title={isOwner ? 'Add Customer / Existing Debt (B/F)' : 'Add Customer'}
        subtitle={
          isOwner
            ? 'Add a retail/wholesale customer and optional pre-existing unpaid balance'
            : 'Add a customer profile for orders and credit tracking'
        }
        onClose={() => setCustomerModalOpen(false)}
      >
        <form onSubmit={handleCreateCustomer} className="space-y-3">
          {custError ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{custError}</div>
          ) : null}

          <div>
            <label htmlFor="cust-name" className="text-xs font-bold text-slate-800 block mb-1">
              Customer Name
            </label>
            <input
              id="cust-name"
              type="text"
              placeholder="e.g. Mama Tunde Mini-Mart"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="cust-phone" className="text-xs font-bold text-slate-800 block mb-1">
                Phone (optional)
              </label>
              <input
                id="cust-phone"
                type="tel"
                placeholder="0803 000 0000"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="cust-type" className="text-xs font-bold text-slate-800 block mb-1">
                Type
              </label>
              <select
                id="cust-type"
                value={custType}
                onChange={(e) => setCustType(e.target.value as CustomerType)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              >
                <option value="retail">Customer (Retail)</option>
                <option value="wholesale">Wholesale</option>
              </select>
            </div>
          </div>

          {isOwner ? (
            <div>
              <label htmlFor="cust-debt-bf" className="text-xs font-bold text-slate-800 block mb-1">
                Existing Unpaid Debt B/F (₦) — leave 0 if none
              </label>
              <input
                id="cust-debt-bf"
                type="number"
                min={0}
                inputMode="numeric"
                value={custDebtBF}
                onChange={(e) => setCustDebtBF(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          ) : null}

          <button
            type="submit"
            disabled={savingCust}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {savingCust ? 'Saving…' : 'Save Customer'}
          </button>
        </form>
      </ModalSheet>

      {/* Modal 3: Collect Credit Repayment */}
      <ModalSheet
        open={repayCustomer !== null}
        title="Collect Credit Repayment"
        subtitle={
          repayCustomer
            ? `${repayCustomer.name} · Owes ${formatNgn(repayCustomer.current_balance_ngn)}`
            : undefined
        }
        onClose={() => setRepayCustomer(null)}
      >
        {repayCustomer ? (
          <form onSubmit={handleSaveRepayment} className="space-y-3">
            {repayError ? (
              <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{repayError}</div>
            ) : null}

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="repay-amt" className="text-xs font-bold text-slate-800 block mb-1">
                  Amount Paid (₦)
                </label>
                <input
                  id="repay-amt"
                  type="number"
                  min={1}
                  max={repayCustomer.current_balance_ngn}
                  inputMode="numeric"
                  value={repayAmount}
                  onChange={(e) => setRepayAmount(e.target.value)}
                  className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
                />
              </div>
              <div>
                <label htmlFor="repay-date" className="text-xs font-bold text-slate-800 block mb-1">
                  Payment Date
                </label>
                <input
                  id="repay-date"
                  type="date"
                  value={repayDate}
                  onChange={(e) => setRepayDate(e.target.value)}
                  className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
                />
              </div>
            </div>

            <div>
              <div className="text-xs font-bold text-slate-800 mb-1">Payment Method</div>
              <div className="grid grid-cols-3 gap-1.5">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setRepayMethod(pm)}
                    className={`py-2 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      repayMethod === pm
                        ? 'bg-[#0F172A] text-white border-transparent'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="repay-note" className="text-xs font-bold text-slate-800 block mb-1">
                Note (optional)
              </label>
              <input
                id="repay-note"
                type="text"
                placeholder="e.g. Part payment on Debt B/F"
                value={repayNote}
                onChange={(e) => setRepayNote(e.target.value)}
                className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>

            <button
              type="submit"
              disabled={savingRepay}
              className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
            >
              {savingRepay ? 'Recording…' : 'Save Repayment → Cash Inflow'}
            </button>
          </form>
        ) : null}
      </ModalSheet>

      {/* Modal 4: Customer Credit Ledger Drawer */}
      <ModalSheet
        open={ledgerCustomer !== null}
        title={ledgerCustomer ? `${ledgerCustomer.name} · Credit Ledger` : 'Credit Ledger'}
        subtitle={
          ledgerCustomer
            ? `Current Balance Owed: ${formatNgn(ledgerCustomer.current_balance_ngn)}`
            : undefined
        }
        onClose={() => setLedgerCustomerId(null)}
      >
        {ledgerCustomer ? (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl creamies-canvas p-2.5">
                <div className="text-[10px] text-slate-500">Opening Debt B/F</div>
                <div className="font-extrabold tabular text-slate-900 mt-0.5">
                  {formatNgn(ledgerCustomer.opening_debt_bf_ngn)}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5">
                <div className="text-[10px] text-amber-800">Current Balance</div>
                <div className="font-extrabold tabular text-amber-950 mt-0.5">
                  {formatNgn(ledgerCustomer.current_balance_ngn)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-slate-800">
                Sales History ({ledgerOrders.length})
              </div>
              {ledgerOrders.length === 0 ? (
                <p className="text-xs text-slate-400">No sales logged for this customer yet.</p>
              ) : (
                <div className="space-y-2">
                  {ledgerOrders.map((order) => {
                    const items = orderItems.filter((it) => it.order_id === order.id);
                    return (
                      <div
                        key={order.id}
                        className="rounded-xl creamies-canvas border border-[#DCEEFB] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-extrabold text-slate-900">
                            {order.order_code} · {order.order_date}
                          </span>
                          <span className="font-extrabold tabular text-slate-900">
                            {formatNgn(order.total_amount_ngn)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {items.map((it) => {
                            const prod = productMap.get(it.product_id);
                            return prod ? (
                              <FlavorChip
                                key={it.id}
                                flavor={prod.flavor}
                                quantity={it.quantity}
                                size="xs"
                              />
                            ) : null;
                          })}
                        </div>
                        <div className="flex items-center justify-between text-[11px] tabular">
                          <span className="text-emerald-700 font-semibold">
                            Paid: {formatNgn(order.amount_paid_ngn)}
                          </span>
                          <span className="text-amber-700 font-bold">
                            Credit: {formatNgn(order.balance_due_ngn)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold text-slate-800">
                Repayments Collected ({ledgerRepayments.length})
              </div>
              {ledgerRepayments.length === 0 ? (
                <p className="text-xs text-slate-400">No repayments collected yet.</p>
              ) : (
                <div className="divide-y divide-sky-100 rounded-xl creamies-canvas border border-[#DCEEFB] px-3">
                  {ledgerRepayments.map((rep) => (
                    <div
                      key={rep.id}
                      className="py-2 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 truncate">
                          {rep.note || 'Credit repayment'}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {rep.payment_method} · {rep.paid_at.slice(0, 10)}
                        </div>
                      </div>
                      <span className="font-extrabold tabular text-emerald-700 shrink-0">
                        −{formatNgn(rep.amount_ngn)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </ModalSheet>

      {/* Modal 5: Edit Logged Sale */}
      <EditSaleModal
        order={editOrderTarget}
        activeProfile={activeProfile}
        onClose={() => setEditOrderTarget(null)}
        onSaved={onNotify}
      />

      {/* Modal 6: Cancel Logged Sale Confirmation */}
      <ModalSheet
        open={cancelOrderTarget !== null}
        title={cancelOrderTarget ? `Cancel Order ${cancelOrderTarget.order_code}?` : 'Cancel Order'}
        subtitle="Customer chose not to buy — returns bottles to stock & reverses credit"
        onClose={() => setCancelOrderTarget(null)}
      >
        {cancelOrderTarget ? (
          <div className="space-y-3">
            <div className="rounded-xl creamies-canvas border border-[#DCEEFB] p-3 text-xs text-slate-700 space-y-1">
              <div>
                <strong>Order Amount:</strong>{' '}
                <span className="tabular">{formatNgn(cancelOrderTarget.total_amount_ngn)}</span>
              </div>
              <div>• Restores bottles back to available chiller stock.</div>
              {cancelOrderTarget.amount_paid_ngn > 0 ? (
                <div>
                  • Reverses <strong className="tabular">{formatNgn(cancelOrderTarget.amount_paid_ngn)}</strong>{' '}
                  from Cash Inflow.
                </div>
              ) : null}
              {cancelOrderTarget.balance_due_ngn > 0 ? (
                <div>
                  • Removes <strong className="tabular">{formatNgn(cancelOrderTarget.balance_due_ngn)}</strong>{' '}
                  from customer credit balance.
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCancelOrderTarget(null)}
                className="py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancellingOrder}
                onClick={() => void handleConfirmCancelOrder()}
                className="py-2.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {cancellingOrder ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        ) : null}
      </ModalSheet>
    </div>
  );
}
