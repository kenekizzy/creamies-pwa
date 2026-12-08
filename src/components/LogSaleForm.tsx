import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { AlertCircle, CheckCircle2, Search, UserPlus, X } from 'lucide-react';
import { db } from '../db/dexieDb';
import { FlavorChip } from './FlavorChip';
import { formatNgn, isPromoLiveOnDate } from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type {
  Customer,
  CustomerType,
  Order,
  OrderChannel,
  PaymentMethod,
  PaymentStatus,
  PricingMode,
  Profile,
} from '../types/domain';

interface LogSaleFormProps {
  activeProfile: Profile | undefined;
  initialCustomerId?: string;
  initialPricingMode?: PricingMode;
  initialPromoId?: string;
  initialPaymentStatus?: PaymentStatus;
  onSaved: (order: Order, customerName?: string) => void;
  onGoToInventory?: () => void;
}

const CHANNELS: OrderChannel[] = ['WhatsApp', 'Walk-in', 'Phone', 'Wholesale Shop'];
const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'Bank Transfer', 'POS'];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function LogSaleForm({
  activeProfile,
  initialCustomerId,
  initialPricingMode,
  initialPromoId,
  initialPaymentStatus = 'Paid',
  onSaved,
  onGoToInventory,
}: LogSaleFormProps) {
  const allProducts = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const products = useMemo(() => allProducts.filter((p) => p.is_active), [allProducts]);
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), []) ?? [];
  const rawPromos = useLiveQuery(() => db.promo_deals.toArray(), []);
  const promos = useMemo(() => rawPromos ?? [], [rawPromos]);

  const [customerId, setCustomerId] = useState<string>(initialCustomerId ?? '');
  const [customerQuery, setCustomerQuery] = useState<string>('');
  const [dropdownOpen, setDropdownOpen] = useState<boolean>(false);
  const comboRef = useRef<HTMLDivElement | null>(null);
  const prefilledCustomerRef = useRef<string | undefined>(undefined);
  const [pricingMode, setPricingMode] = useState<PricingMode>(
    initialPricingMode ?? (initialPromoId ? 'promo' : 'retail')
  );
  const [promoId, setPromoId] = useState<string>(initialPromoId ?? '');
  const [bundleCount, setBundleCount] = useState<number>(1);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [promoFlavors, setPromoFlavors] = useState<Record<string, number>>({});
  const [channel, setChannel] = useState<OrderChannel>('WhatsApp');
  const [orderDate, setOrderDate] = useState<string>(todayIsoDate());
  const activePromos = useMemo(
    () => promos.filter((p) => isPromoLiveOnDate(p, orderDate)),
    [promos, orderDate]
  );
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(initialPaymentStatus);
  const [partialAmount, setPartialAmount] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Bank Transfer');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Inline quick-add customer state
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustType, setNewCustType] = useState<CustomerType>('retail');
  const [creatingCust, setCreatingCust] = useState(false);

  // Sync initialCustomerId once when launched for a specific customer (never fight user typing)
  useEffect(() => {
    if (!initialCustomerId) {
      prefilledCustomerRef.current = undefined;
      return;
    }
    if (prefilledCustomerRef.current === initialCustomerId) return;

    const match = customers.find((c) => c.id === initialCustomerId);
    if (match) {
      prefilledCustomerRef.current = initialCustomerId;
      setCustomerId(match.id);
      setCustomerQuery(match.name);
      if (!initialPricingMode && !initialPromoId) {
        setPricingMode(match.customer_type === 'wholesale' ? 'wholesale' : 'retail');
        setChannel(match.customer_type === 'wholesale' ? 'Wholesale Shop' : 'WhatsApp');
      }
    }
  }, [initialCustomerId, customers, initialPricingMode, initialPromoId]);

  // Close customer suggestions dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Keep selected promo valid once promo_deals have loaded from IndexedDB
  useEffect(() => {
    if (rawPromos === undefined) return;
    if (activePromos.length === 0) {
      if (pricingMode === 'promo') {
        setPricingMode('retail');
      }
      if (promoId) setPromoId('');
      return;
    }
    if (!promoId || !activePromos.some((p) => p.id === promoId)) {
      setPromoId(activePromos[0].id);
    }
  }, [rawPromos, promoId, activePromos, pricingMode]);

  const selectedCustomer = customers.find((c) => c.id === customerId);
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

  const exactCustomerMatch = useMemo(() => {
    if (!trimmedQuery) return undefined;
    const q = trimmedQuery.toLowerCase();
    return customers.find((c) => c.name.trim().toLowerCase() === q);
  }, [customers, trimmedQuery]);

  const hasCustomerSpecified = Boolean(customerId || trimmedQuery);

  const selectedPromo =
    activePromos.find((p) => p.id === promoId) ?? activePromos[0] ?? undefined;

  const promoEligibleProducts = useMemo(() => {
    if (!selectedPromo || selectedPromo.eligible_product_ids.length === 0) return products;
    const allowed = new Set(selectedPromo.eligible_product_ids);
    const filtered = products.filter((p) => allowed.has(p.id));
    return filtered.length > 0 ? filtered : products;
  }, [products, selectedPromo]);

  const totalStockAll = products.reduce((sum, p) => sum + p.stock_available, 0);

  const handleSelectCustomer = (cust: Customer) => {
    setCustomerId(cust.id);
    setCustomerQuery(cust.name);
    setDropdownOpen(false);
    setAddingCustomer(false);
    setError(null);
    if (pricingMode !== 'promo') {
      setPricingMode(cust.customer_type === 'wholesale' ? 'wholesale' : 'retail');
    }
    setChannel(cust.customer_type === 'wholesale' ? 'Wholesale Shop' : 'WhatsApp');
  };

  const handleCustomerInputChange = (value: string) => {
    setCustomerQuery(value);
    setDropdownOpen(true);
    setError(null);
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) {
      setCustomerId('');
      return;
    }
    const exact = customers.find((c) => c.name.trim().toLowerCase() === trimmed);
    if (exact) {
      setCustomerId(exact.id);
      if (pricingMode !== 'promo') {
        setPricingMode(exact.customer_type === 'wholesale' ? 'wholesale' : 'retail');
      }
      setChannel(exact.customer_type === 'wholesale' ? 'Wholesale Shop' : 'WhatsApp');
    } else {
      setCustomerId('');
    }
  };

  const handleQuickAddCustomer = async () => {
    if (!newCustName.trim()) {
      setError('Enter a name for the new customer.');
      return;
    }
    setCreatingCust(true);
    setError(null);
    try {
      const created = await dataRepo.createCustomer({
        name: newCustName,
        phone: newCustPhone,
        customerType: newCustType,
      });
      handleSelectCustomer(created);
      setNewCustName('');
      setNewCustPhone('');
      setAddingCustomer(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not add customer.');
    } finally {
      setCreatingCust(false);
    }
  };

  // Calculations
  const promoRequired = selectedPromo ? selectedPromo.bundle_qty * bundleCount : 0;
  const promoPicked = promoEligibleProducts.reduce(
    (sum, p) => sum + (promoFlavors[p.id] || 0),
    0
  );

  let regularTotal = 0;
  let totalAmount = 0;

  if (pricingMode === 'promo' && selectedPromo) {
    regularTotal = selectedPromo.regular_price_ngn * bundleCount;
    totalAmount = selectedPromo.promo_price_ngn * bundleCount;
  } else {
    totalAmount = products.reduce((sum, p) => {
      const qty = cart[p.id] || 0;
      const unit = pricingMode === 'wholesale' ? p.wholesale_price_ngn : p.retail_price_ngn;
      return sum + qty * unit;
    }, 0);
    regularTotal = totalAmount;
  }

  const savings = Math.max(0, regularTotal - totalAmount);
  const selectedItems = (pricingMode === 'promo' ? promoEligibleProducts : products)
    .map((p) => ({
      product: p,
      quantity: pricingMode === 'promo' ? promoFlavors[p.id] || 0 : cart[p.id] || 0,
    }))
    .filter((entry) => entry.quantity > 0);

  const totalSelectedBottles = selectedItems.reduce((sum, item) => sum + item.quantity, 0);

  const paidNow =
    paymentStatus === 'Paid'
      ? totalAmount
      : paymentStatus === 'Credit'
        ? 0
        : Math.min(totalAmount, Math.max(0, Math.round(Number(partialAmount || 0))));
  const creditAdded = Math.max(0, totalAmount - paidNow);

  const isPromoReady =
    pricingMode !== 'promo' || (Boolean(selectedPromo) && promoPicked === promoRequired);
  const canSubmit =
    !saving &&
    totalSelectedBottles > 0 &&
    isPromoReady &&
    (creditAdded === 0 || hasCustomerSpecified);

  const adjustCart = (productId: string, delta: number, maxStock: number) => {
    setError(null);
    setCart((prev) => {
      const cur = prev[productId] || 0;
      const next = Math.max(0, Math.min(maxStock, cur + delta));
      return { ...prev, [productId]: next };
    });
  };

  const adjustPromoFlavor = (productId: string, delta: number, maxStock: number) => {
    setError(null);
    setPromoFlavors((prev) => {
      const cur = prev[productId] || 0;
      if (delta > 0 && promoPicked >= promoRequired) return prev;
      const next = Math.max(0, Math.min(maxStock, cur + delta));
      return { ...prev, [productId]: next };
    });
  };

  const handleAdjustBundles = (delta: number) => {
    const nextCount = Math.max(1, Math.min(20, bundleCount + delta));
    setBundleCount(nextCount);
    if (selectedPromo) {
      const nextReq = selectedPromo.bundle_qty * nextCount;
      if (promoPicked > nextReq) {
        setPromoFlavors({});
      }
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    if (totalSelectedBottles === 0) {
      setError('Add at least 1 yoghurt bottle to record this sale.');
      return;
    }
    if (pricingMode === 'promo' && (!selectedPromo || promoPicked !== promoRequired)) {
      setError(`Select exactly ${promoRequired} bottle(s) across flavors (${promoPicked}/${promoRequired}).`);
      return;
    }
    if (creditAdded > 0 && !hasCustomerSpecified) {
      setError('Type or select a customer name for Part Payment or Unpaid (Credit) sales.');
      return;
    }

    setSaving(true);
    try {
      let resolvedCustomerId = customerId || exactCustomerMatch?.id;
      let resolvedCustomerName = selectedCustomer?.name ?? exactCustomerMatch?.name;

      // If user typed a brand-new customer name directly, create the customer seamlessly
      if (!resolvedCustomerId && trimmedQuery) {
        const created = await dataRepo.createCustomer({
          name: trimmedQuery,
          customerType: pricingMode === 'wholesale' ? 'wholesale' : 'retail',
        });
        resolvedCustomerId = created.id;
        resolvedCustomerName = created.name;
      }

      const order = await dataRepo.createOrder({
        customerId: resolvedCustomerId,
        pricingMode,
        promoDealId: pricingMode === 'promo' ? selectedPromo?.id : undefined,
        bundleCount: pricingMode === 'promo' ? bundleCount : 1,
        channel,
        orderDate,
        items: selectedItems.map((entry) => ({
          productId: entry.product.id,
          quantity: entry.quantity,
        })),
        paymentStatus,
        partialAmountNgn: paymentStatus === 'Partial' ? Number(partialAmount || 0) : undefined,
        paymentMethod: paidNow > 0 ? paymentMethod : undefined,
        recordedBy: activeProfile?.id,
      });

      // Reset cart counts so subsequent entries start clean
      setCart({});
      setPromoFlavors({});
      setPartialAmount('');
      if (!initialCustomerId) {
        setCustomerId('');
        setCustomerQuery('');
      }
      onSaved(order, resolvedCustomerName);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save order.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      {/* Zero Stock Warning */}
      {totalStockAll === 0 ? (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 text-xs text-amber-900">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
            <span>
              <strong>Chiller stock is currently 0.</strong> Update your available stock first so
              sales can deduct bottles accurately.
            </span>
          </div>
          {onGoToInventory ? (
            <button
              type="button"
              onClick={onGoToInventory}
              className="px-2.5 py-1.5 rounded-xl bg-amber-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
            >
              Update Stock
            </button>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{error}</div>
      ) : null}

      {/* Customer, Date, Channel & Pricing Mode */}
      <div className="creamies-card rounded-2xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="sale-customer" className="text-[11px] font-bold text-slate-600">
            Customer Name {paymentStatus !== 'Paid' ? '(Required for Credit)' : '(Optional)'}
          </label>
          <button
            type="button"
            onClick={() => {
              setAddingCustomer((prev) => {
                const next = !prev;
                if (next && trimmedQuery && !selectedCustomer) {
                  setNewCustName(trimmedQuery);
                }
                return next;
              });
              setDropdownOpen(false);
            }}
            className="inline-flex items-center gap-1 text-[11px] font-bold creamies-text hover:underline cursor-pointer"
          >
            <UserPlus className="w-3 h-3" />
            <span>{addingCustomer ? 'Cancel' : '+ Details'}</span>
          </button>
        </div>

        {addingCustomer ? (
          <div className="rounded-xl creamies-canvas border border-sky-200 p-2.5 space-y-2">
            <input
              type="text"
              placeholder="Customer name (e.g. Tola Adeyemi)"
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              className="w-full text-xs font-semibold bg-white border border-[#DCEEFB] rounded-lg px-2.5 py-1.5 text-slate-900"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                placeholder="Phone (optional)"
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                className="w-full text-xs bg-white border border-[#DCEEFB] rounded-lg px-2.5 py-1.5 text-slate-900"
              />
              <select
                value={newCustType}
                onChange={(e) => setNewCustType(e.target.value as CustomerType)}
                className="w-full text-xs font-semibold bg-white border border-[#DCEEFB] rounded-lg px-2 py-1.5 text-slate-900"
              >
                <option value="retail">Customer (Retail)</option>
                <option value="wholesale">Wholesale</option>
              </select>
            </div>
            <button
              type="button"
              disabled={creatingCust}
              onClick={handleQuickAddCustomer}
              className="w-full py-1.5 rounded-lg creamies-primary text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {creatingCust ? 'Adding…' : 'Save & Select Customer'}
            </button>
          </div>
        ) : (
          <div ref={comboRef} className="relative">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 pointer-events-none" />
              <input
                id="sale-customer"
                type="text"
                autoComplete="off"
                placeholder="Type name or pick existing (blank = Walk-in)"
                value={customerQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => handleCustomerInputChange(e.target.value)}
                className="w-full pl-8 pr-8 py-2 text-xs font-bold creamies-canvas border border-[#DCEEFB] rounded-xl text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />
              {customerQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setCustomerQuery('');
                    setCustomerId('');
                    setDropdownOpen(true);
                  }}
                  className="absolute right-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Clear customer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              ) : null}
            </div>

            {/* Selected / New Customer Status Hint */}
            {selectedCustomer ? (
              <div className="mt-1 flex items-center justify-between text-[10px] px-1">
                <span className="text-emerald-700 font-bold">
                  Existing {selectedCustomer.customer_type === 'wholesale' ? 'Wholesale' : 'Customer'} selected
                </span>
                {selectedCustomer.current_balance_ngn > 0 ? (
                  <span className="text-amber-700 font-bold tabular">
                    Owes {formatNgn(selectedCustomer.current_balance_ngn)}
                  </span>
                ) : null}
              </div>
            ) : trimmedQuery ? (
              <div className="mt-1 text-[10px] px-1 creamies-text font-semibold">
                New customer &ldquo;{trimmedQuery}&rdquo; — will be saved automatically with this sale
              </div>
            ) : null}

            {/* Matching Existing Customers Dropdown */}
            {dropdownOpen ? (
              <div className="absolute left-0 right-0 top-full mt-1 z-30 rounded-xl bg-white border border-[#DCEEFB] shadow-lg max-h-48 overflow-y-auto divide-y divide-sky-50">
                {matchingCustomers.map((c) => {
                  const isSelected = c.id === customerId;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => handleSelectCustomer(c)}
                      className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition cursor-pointer ${
                        isSelected ? 'creamies-soft' : 'hover:bg-sky-50/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-extrabold text-slate-900 truncate">{c.name}</div>
                        <div className="text-[10px] text-slate-400">
                          {c.customer_type === 'wholesale' ? 'Wholesale' : 'Customer'}
                          {c.phone ? ` · ${c.phone}` : ''}
                        </div>
                      </div>
                      {c.current_balance_ngn > 0 ? (
                        <span className="text-[10px] font-bold text-amber-700 tabular shrink-0">
                          Owes {formatNgn(c.current_balance_ngn)}
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                          Select
                        </span>
                      )}
                    </button>
                  );
                })}

                {trimmedQuery && !exactCustomerMatch ? (
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setNewCustName(trimmedQuery);
                      setAddingCustomer(true);
                      setDropdownOpen(false);
                    }}
                    className="w-full px-3 py-2 flex items-center gap-1.5 text-left text-xs font-bold creamies-text hover:bg-sky-50 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Add &ldquo;{trimmedQuery}&rdquo; with phone/type…</span>
                  </button>
                ) : null}

                {matchingCustomers.length === 0 && !trimmedQuery ? (
                  <div className="px-3 py-2.5 text-[11px] text-slate-400">
                    No saved customers yet — just type a name above!
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {/* Date & Channel */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="sale-date" className="text-[10px] font-bold text-slate-500 block mb-0.5">
              Sale Date
            </label>
            <input
              id="sale-date"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-1.5 text-slate-800"
            />
          </div>
          <div>
            <label htmlFor="sale-channel" className="text-[10px] font-bold text-slate-500 block mb-0.5">
              Channel
            </label>
            <select
              id="sale-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as OrderChannel)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-1.5 text-slate-800"
            >
              {CHANNELS.map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 3-Way Pricing Mode */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-sky-100/70">
          <button
            type="button"
            onClick={() => setPricingMode('retail')}
            className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
              pricingMode === 'retail' ? 'bg-white creamies-text shadow-xs' : 'text-slate-600'
            }`}
          >
            Customer
          </button>
          <button
            type="button"
            onClick={() => setPricingMode('wholesale')}
            className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
              pricingMode === 'wholesale' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600'
            }`}
          >
            Wholesale
          </button>
          <button
            type="button"
            disabled={activePromos.length === 0}
            onClick={() => setPricingMode('promo')}
            className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
              activePromos.length === 0
                ? 'text-slate-400 cursor-not-allowed'
                : pricingMode === 'promo'
                  ? 'creamies-primary text-white shadow-xs cursor-pointer'
                  : 'text-slate-600 cursor-pointer'
            }`}
          >
            Promo Sale
          </button>
        </div>
      </div>

      {/* Flavor Picker: Promo Mode vs Regular/Wholesale Mode */}
      {pricingMode === 'promo' && selectedPromo ? (
        <div
          className="creamies-card rounded-2xl p-3 space-y-2.5"
          style={{ borderColor: '#7DD3FC' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase creamies-text">
              Active Sale Deal
              {selectedPromo.ends_at ? ` · Ends ${selectedPromo.ends_at}` : ''}
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full promo-soft tabular">
              Save {formatNgn(savings)}
            </span>
          </div>

          <select
            value={selectedPromo.id}
            onChange={(e) => {
              setPromoId(e.target.value);
              setBundleCount(1);
              setPromoFlavors({});
            }}
            className="w-full text-xs font-bold creamies-soft border border-sky-200 rounded-xl px-3 py-2 text-[#0B6FB5]"
          >
            {activePromos.map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.name} — {pr.bundle_qty} for {formatNgn(pr.promo_price_ngn)} (Reg{' '}
                {formatNgn(pr.regular_price_ngn)})
              </option>
            ))}
          </select>

          <div className="flex items-center justify-between bg-[#F2F9FE] rounded-xl px-3 py-2">
            <span className="text-xs font-semibold text-slate-700">Number of Bundles</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleAdjustBundles(-1)}
                className="w-7 h-7 rounded-lg bg-white border border-sky-200 font-bold text-xs cursor-pointer"
              >
                −
              </button>
              <span className="text-xs font-extrabold tabular">
                {bundleCount}× ({promoRequired} bottles)
              </span>
              <button
                type="button"
                onClick={() => handleAdjustBundles(1)}
                className="w-7 h-7 rounded-lg creamies-primary text-white font-bold text-xs cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="pt-1 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">Choose Flavors in Promo</span>
              <span
                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full tabular ${
                  isPromoReady ? 'paid-soft' : 'credit-soft'
                }`}
              >
                {isPromoReady ? <CheckCircle2 className="w-3 h-3" /> : null}
                {promoPicked} / {promoRequired} {isPromoReady ? 'Ready' : 'needed'}
              </span>
            </div>

            {promoEligibleProducts.map((product) => {
              const qty = promoFlavors[product.id] || 0;
              const outOfStock = product.stock_available === 0;
              return (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-2 py-1.5 border-b border-sky-50 last:border-0"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FlavorChip
                      flavor={
                        product.size_label !== '500ml'
                          ? `${product.flavor} (${product.size_label})`
                          : product.flavor
                      }
                    />
                    <span
                      className={`text-[11px] tabular ${
                        outOfStock ? 'text-rose-600 font-bold' : 'text-slate-400'
                      }`}
                    >
                      {product.stock_available} left
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={qty === 0}
                      onClick={() => adjustPromoFlavor(product.id, -1, product.stock_available)}
                      className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 font-bold text-sm disabled:opacity-40 cursor-pointer"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-xs font-extrabold tabular">{qty}</span>
                    <button
                      type="button"
                      disabled={qty >= product.stock_available || promoPicked >= promoRequired}
                      onClick={() => adjustPromoFlavor(product.id, 1, product.stock_available)}
                      className="w-7 h-7 rounded-lg creamies-soft creamies-text font-bold text-sm disabled:opacity-40 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="creamies-card rounded-2xl p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">Select Flavors</span>
            <span
              className={`text-[11px] font-bold ${
                pricingMode === 'wholesale' ? 'text-indigo-700' : 'creamies-text'
              }`}
            >
              {pricingMode === 'wholesale' ? 'Wholesale Rate' : 'Customer Rate'}
            </span>
          </div>

          {products.map((product) => {
            const qty = cart[product.id] || 0;
            const unitPrice =
              pricingMode === 'wholesale'
                ? product.wholesale_price_ngn
                : product.retail_price_ngn;
            const outOfStock = product.stock_available === 0;

            return (
              <div
                key={product.id}
                className="flex items-center justify-between gap-2 py-1.5 border-b border-sky-50 last:border-0"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <FlavorChip flavor={product.flavor} />
                    <span className="text-[11px] text-slate-400">{product.size_label}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular mt-0.5">
                    {formatNgn(unitPrice)} ·{' '}
                    <span className={outOfStock ? 'text-rose-600 font-bold' : ''}>
                      {product.stock_available} in stock
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={qty === 0}
                    onClick={() => adjustCart(product.id, -1, product.stock_available)}
                    className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 font-bold text-sm disabled:opacity-40 cursor-pointer"
                  >
                    −
                  </button>
                  <span className="w-6 text-center text-xs font-extrabold tabular">{qty}</span>
                  <button
                    type="button"
                    disabled={qty >= product.stock_available}
                    onClick={() => adjustCart(product.id, 1, product.stock_available)}
                    className="w-7 h-7 rounded-lg creamies-soft creamies-text font-bold text-sm disabled:opacity-40 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Payment Status: Paid / Part Payment / Unpaid (Credit) */}
      <div className="creamies-card rounded-2xl p-3 space-y-2.5">
        <div className="text-[11px] font-bold text-slate-600">Payment Status</div>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { value: 'Paid', label: 'Paid' },
              { value: 'Partial', label: 'Part Payment' },
              { value: 'Credit', label: 'Unpaid (Credit)' },
            ] as Array<{ value: PaymentStatus; label: string }>
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => {
                setPaymentStatus(option.value);
                setError(null);
              }}
              className={`py-2 px-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                paymentStatus === option.value
                  ? 'creamies-primary text-white border-transparent shadow-xs'
                  : 'creamies-canvas text-slate-700 border-[#DCEEFB]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {paymentStatus === 'Partial' ? (
          <div className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
            <div>
              <label htmlFor="partial-paid-input" className="text-xs font-bold text-amber-900 block">
                Paid Now (₦)
              </label>
              <span className="text-[10px] text-amber-700 tabular">
                Max {formatNgn(totalAmount)}
              </span>
            </div>
            <input
              id="partial-paid-input"
              type="number"
              min={0}
              max={totalAmount}
              inputMode="numeric"
              placeholder="0"
              value={partialAmount}
              onChange={(e) => setPartialAmount(e.target.value)}
              className="w-28 text-right text-sm font-extrabold tabular bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-slate-900"
            />
          </div>
        ) : null}

        {paymentStatus !== 'Credit' ? (
          <div className="grid grid-cols-3 gap-1.5">
            {PAYMENT_METHODS.map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setPaymentMethod(method)}
                className={`py-1.5 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                  paymentMethod === method
                    ? 'bg-[#0F172A] text-white border-transparent'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {method}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {/* Live Summary & Save */}
      <div className="rounded-2xl bg-[#0F172A] text-white p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-300">
            Amount Made
            {savings > 0 ? (
              <span className="line-through text-slate-400 ml-1.5 tabular">
                {formatNgn(regularTotal)}
              </span>
            ) : null}
          </span>
          <span className="text-base font-extrabold tabular">{formatNgn(totalAmount)}</span>
        </div>

        <div className="flex items-center justify-between text-[11px] text-slate-300">
          <span>
            Cash In:{' '}
            <strong className="text-emerald-300 tabular">{formatNgn(paidNow)}</strong>
          </span>
          <span>
            Added to Credit:{' '}
            <strong className="text-amber-300 tabular">{formatNgn(creditAdded)}</strong>
          </span>
        </div>

        {selectedItems.length > 0 ? (
          <div className="text-[11px] text-sky-200 border-t border-white/10 pt-2">
            Deducts stock:{' '}
            <strong className="text-white">
              {selectedItems.map((i) => `${i.quantity}× ${i.product.flavor}`).join(', ')}
            </strong>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={!canSubmit}
          className={`w-full py-2.5 rounded-xl font-extrabold text-xs transition ${
            canSubmit
              ? 'creamies-primary text-white hover:opacity-95 cursor-pointer'
              : 'bg-slate-700 text-slate-300 cursor-not-allowed'
          }`}
        >
          {saving
            ? 'Saving Sale…'
            : pricingMode === 'promo' && !isPromoReady
              ? `Select ${promoRequired - promoPicked} more flavor(s) to save`
              : totalSelectedBottles === 0
                ? 'Select yoghurt bottles to save'
                : creditAdded > 0 && !hasCustomerSpecified
                  ? 'Type or select a customer for credit sale'
                  : `Save Sale (${formatNgn(totalAmount)})`}
        </button>
      </div>
    </form>
  );
}
