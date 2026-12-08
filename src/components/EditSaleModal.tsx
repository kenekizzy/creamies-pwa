import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, X } from 'lucide-react';
import { db } from '../db/dexieDb';
import { FlavorChip } from './FlavorChip';
import { ModalSheet } from './ModalSheet';
import { formatNgn } from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type {
  Customer,
  Order,
  PaymentMethod,
  PaymentStatus,
  Profile,
} from '../types/domain';

interface EditSaleModalProps {
  order: Order | null;
  activeProfile: Profile | undefined;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'Bank Transfer', 'POS'];

export function EditSaleModal({
  order,
  activeProfile,
  onClose,
  onSaved,
}: EditSaleModalProps) {
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const orderItems =
    useLiveQuery(
      () => (order ? db.order_items.where('order_id').equals(order.id).toArray() : []),
      [order?.id]
    ) ?? [];

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const originalCustomer = useMemo(
    () => (order?.customer_id ? customers.find((c) => c.id === order.customer_id) : undefined),
    [customers, order?.customer_id]
  );

  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedExistingId, setSelectedExistingId] = useState<string>('');
  const [renameExisting, setRenameExisting] = useState<boolean>(true);
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const comboRef = useRef<HTMLDivElement | null>(null);
  const prefilledOrderIdRef = useRef<string | null>(null);

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Paid');
  const [partialAmount, setPartialAmount] = useState<string>('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  // Initialize form once per opened order (never overwrite while user is typing/clearing)
  useEffect(() => {
    if (!order) {
      prefilledOrderIdRef.current = null;
      return;
    }
    if (prefilledOrderIdRef.current !== order.id) {
      const orig = order.customer_id
        ? customers.find((c) => c.id === order.customer_id)
        : undefined;
      setCustomerQuery(orig?.name ?? '');
      setSelectedExistingId(orig?.id ?? '');
      setRenameExisting(true);
      setDropdownOpen(false);
      setPaymentStatus(order.payment_status);
      setPartialAmount(String(order.amount_paid_ngn));
      setPaymentMethod(order.payment_method ?? 'Bank Transfer');
      setError(null);
      if (!order.customer_id || orig) {
        prefilledOrderIdRef.current = order.id;
      }
    }
  }, [order, customers]);

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const trimmedQuery = customerQuery.trim();
  const matchingCustomers = useMemo(() => {
    if (!trimmedQuery) return customers.slice(0, 8);
    const q = trimmedQuery.toLowerCase();
    return customers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) || (c.phone && c.phone.toLowerCase().includes(q))
      )
      .slice(0, 8);
  }, [customers, trimmedQuery]);

  const exactMatch = useMemo(() => {
    if (!trimmedQuery) return undefined;
    const q = trimmedQuery.toLowerCase();
    return customers.find((c) => c.name.trim().toLowerCase() === q);
  }, [customers, trimmedQuery]);

  if (!order) return null;

  const isEditingOriginalName =
    Boolean(originalCustomer) &&
    Boolean(trimmedQuery) &&
    !exactMatch &&
    selectedExistingId !== originalCustomer?.id &&
    trimmedQuery.toLowerCase() !== originalCustomer?.name.trim().toLowerCase();

  const totalAmount = order.total_amount_ngn;
  const paidNow =
    paymentStatus === 'Paid'
      ? totalAmount
      : paymentStatus === 'Credit'
        ? 0
        : Math.min(totalAmount, Math.max(0, Math.round(Number(partialAmount || 0))));
  const balanceDue = Math.max(0, totalAmount - paidNow);

  const handleSelectCustomer = (cust: Customer) => {
    setSelectedExistingId(cust.id);
    setCustomerQuery(cust.name);
    setDropdownOpen(false);
    setError(null);
  };

  const handleInputChange = (val: string) => {
    setCustomerQuery(val);
    setDropdownOpen(true);
    setError(null);
    const trimmed = val.trim().toLowerCase();
    if (!trimmed) {
      setSelectedExistingId('');
      return;
    }
    const found = customers.find((c) => c.name.trim().toLowerCase() === trimmed);
    setSelectedExistingId(found?.id ?? '');
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (balanceDue > 0 && !trimmedQuery) {
      setError('Enter or select a customer name for Part Payment or Unpaid sales.');
      return;
    }

    let customerMode: 'keep' | 'rename' | 'switch' | 'clear' = 'keep';
    let targetCustomerId: string | undefined;
    let targetCustomerName: string | undefined;

    if (!trimmedQuery) {
      customerMode = 'clear';
    } else if (originalCustomer && selectedExistingId === originalCustomer.id) {
      customerMode = 'keep';
    } else if (selectedExistingId) {
      customerMode = 'switch';
      targetCustomerId = selectedExistingId;
    } else if (exactMatch) {
      customerMode = exactMatch.id === originalCustomer?.id ? 'keep' : 'switch';
      targetCustomerId = exactMatch.id;
    } else if (originalCustomer && renameExisting) {
      customerMode = 'rename';
      targetCustomerName = trimmedQuery;
    } else {
      customerMode = 'switch';
      targetCustomerName = trimmedQuery;
    }

    setSaving(true);
    try {
      const result = await dataRepo.updateOrder({
        orderId: order.id,
        customerMode,
        customerId: targetCustomerId,
        customerName: targetCustomerName,
        paymentStatus,
        partialAmountNgn: paymentStatus === 'Partial' ? Number(partialAmount || 0) : undefined,
        paymentMethod: paidNow > 0 ? paymentMethod : undefined,
        recordedBy: activeProfile?.id,
      });

      const who = result.customerName ? ` (${result.customerName})` : '';
      const statusSummary =
        result.order.balance_due_ngn === 0
          ? 'Paid in full'
          : `Paid ${formatNgn(result.order.amount_paid_ngn)} · ${formatNgn(result.order.balance_due_ngn)} due`;
      onSaved(`Updated ${result.order.order_code}${who} — ${statusSummary}.`);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update sale.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalSheet
      open={order !== null}
      title={`Edit Sale · ${order.order_code}`}
      subtitle={`${order.order_date} · Total ${formatNgn(order.total_amount_ngn)}`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-3">
        {error ? (
          <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{error}</div>
        ) : null}

        {/* Flavor Items Recap */}
        <div className="flex flex-wrap gap-1">
          {orderItems.map((it) => {
            const prod = productMap.get(it.product_id);
            return prod ? (
              <FlavorChip key={it.id} flavor={prod.flavor} quantity={it.quantity} size="xs" />
            ) : null;
          })}
        </div>

        {/* Customer Name Combobox */}
        <div className="space-y-1.5">
          <label htmlFor="edit-sale-customer" className="text-xs font-bold text-slate-800 block">
            Customer Name {balanceDue > 0 ? '(Required for Credit)' : '(Optional)'}
          </label>
          <div ref={comboRef} className="relative">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                id="edit-sale-customer"
                type="text"
                autoComplete="off"
                placeholder="Type customer name or pick existing…"
                value={customerQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => handleInputChange(e.target.value)}
                className="w-full pl-8 pr-8 py-2 text-xs font-bold creamies-canvas border border-[#DCEEFB] rounded-xl text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />
              {customerQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerQuery('');
                    setSelectedExistingId('');
                    setDropdownOpen(true);
                  }}
                  className="absolute right-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear customer name"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {dropdownOpen && matchingCustomers.length > 0 ? (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-white border border-[#DCEEFB] shadow-lg max-h-40 overflow-y-auto divide-y divide-sky-50">
                {matchingCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleSelectCustomer(c)}
                    className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition cursor-pointer ${
                      c.id === selectedExistingId ? 'creamies-soft' : 'hover:bg-sky-50/70'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-extrabold text-slate-900 truncate">{c.name}</div>
                      <div className="text-[10px] text-slate-400">
                        {c.customer_type === 'wholesale' ? 'Wholesale' : 'Customer'}
                        {c.phone ? ` · ${c.phone}` : ''}
                      </div>
                    </div>
                    <span className="text-[10px] font-bold creamies-text shrink-0">Select</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {/* When editing an existing customer's name text, choose Rename vs Switch */}
          {isEditingOriginalName && originalCustomer ? (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setRenameExisting(true)}
                className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                  renameExisting
                    ? 'creamies-soft border-sky-300 creamies-text'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                Rename &ldquo;{originalCustomer.name}&rdquo;
              </button>
              <button
                type="button"
                onClick={() => setRenameExisting(false)}
                className={`py-1.5 px-2 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                  !renameExisting
                    ? 'creamies-soft border-sky-300 creamies-text'
                    : 'bg-white border-slate-200 text-slate-600'
                }`}
              >
                New customer &ldquo;{trimmedQuery}&rdquo;
              </button>
            </div>
          ) : null}
        </div>

        {/* Payment Status */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-slate-800">Payment Status</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: 'Paid', label: 'Paid' },
                { value: 'Partial', label: 'Part Payment' },
                { value: 'Credit', label: 'Unpaid' },
              ] as Array<{ value: PaymentStatus; label: string }>
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setPaymentStatus(opt.value);
                  if (opt.value === 'Partial' && Number(partialAmount || 0) >= totalAmount) {
                    setPartialAmount(String(Math.floor(totalAmount / 2)));
                  }
                }}
                className={`py-2 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                  paymentStatus === opt.value
                    ? 'creamies-primary text-white border-transparent'
                    : 'creamies-canvas text-slate-700 border-[#DCEEFB]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {paymentStatus === 'Partial' ? (
            <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              <div>
                <label htmlFor="edit-partial-amt" className="text-xs font-bold text-amber-900 block">
                  Amount Paid (₦)
                </label>
                <span className="text-[10px] text-amber-700 tabular">
                  Total sale: {formatNgn(totalAmount)}
                </span>
              </div>
              <input
                id="edit-partial-amt"
                type="number"
                min={0}
                max={totalAmount}
                inputMode="numeric"
                value={partialAmount}
                onChange={(e) => setPartialAmount(e.target.value)}
                className="w-28 text-right text-sm font-extrabold tabular bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-slate-900"
              />
            </div>
          ) : null}

          {paymentStatus !== 'Credit' ? (
            <div className="grid grid-cols-3 gap-1.5">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setPaymentMethod(pm)}
                  className={`py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    paymentMethod === pm
                      ? 'bg-[#0F172A] text-white border-transparent'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/* Reconciliation Summary */}
        <div className="rounded-xl bg-[#0F172A] text-white p-3 text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-300">Cash In (Paid)</span>
            <strong className="text-emerald-300 tabular">{formatNgn(paidNow)}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-300">Credit Balance on Order</span>
            <strong className="text-amber-300 tabular">{formatNgn(balanceDue)}</strong>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
        >
          {saving ? 'Saving Changes…' : 'Save Sale Changes'}
        </button>
      </form>
    </ModalSheet>
  );
}
