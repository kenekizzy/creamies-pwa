import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, PencilLine, Plus, ReceiptText } from 'lucide-react';
import { db } from '../db/dexieDb';
import { EditSaleModal } from '../components/EditSaleModal';
import { FlavorChip } from '../components/FlavorChip';
import { ModalSheet } from '../components/ModalSheet';
import { formatNgn } from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type { Order, PaymentStatus, Profile, ScreenId } from '../types/domain';

interface OrdersPageProps {
  activeProfile: Profile | undefined;
  onNavigate: (screen: ScreenId) => void;
  onNotify: (message: string) => void;
}

export function OrdersPage({ activeProfile, onNavigate, onNotify }: OrdersPageProps) {
  const isOwner = activeProfile?.role === 'owner';
  const [filter, setFilter] = useState<'all' | PaymentStatus | 'voided'>('all');
  const [editTarget, setEditTarget] = useState<Order | null>(null);
  const [voidTarget, setVoidTarget] = useState<Order | null>(null);
  const [voiding, setVoiding] = useState(false);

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
  const customers = useLiveQuery(() => db.customers.toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const promos = useLiveQuery(() => db.promo_deals.toArray(), []) ?? [];
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];

  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const productMap = new Map(products.map((p) => [p.id, p]));
  const promoMap = new Map(promos.map((p) => [p.id, p]));
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  const activeOrders = orders.filter((o) => !o.is_voided);
  const voidedOrders = orders.filter((o) => o.is_voided);
  const filtered =
    filter === 'voided'
      ? voidedOrders
      : filter === 'all'
        ? activeOrders
        : activeOrders.filter((o) => o.payment_status === filter);

  const handleToggleDelivery = async (order: Order) => {
    if (order.is_voided) return;
    const nextStatus = order.delivery_status === 'Delivered' ? 'Pending' : 'Delivered';
    await dataRepo.updateOrderDeliveryStatus(order.id, nextStatus);
    onNotify(`${order.order_code} marked ${nextStatus}.`);
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setVoiding(true);
    try {
      await dataRepo.voidOrder(voidTarget.id);
      onNotify(`Cancelled ${voidTarget.order_code}. Bottles returned to stock & balances reversed.`);
      setVoidTarget(null);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Could not cancel order.');
    } finally {
      setVoiding(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Orders &amp; Sales</h1>
          <p className="text-[11px] text-slate-500">
            Per-sale revenue, flavor breakdown &amp; delivery status
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('new-sale')}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl creamies-primary text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Sale</span>
        </button>
      </div>

      {/* Filter Pills */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { value: 'all', label: `All (${activeOrders.length})` },
            { value: 'Paid', label: 'Paid' },
            { value: 'Partial', label: 'Part Paid' },
            { value: 'Credit', label: 'Unpaid' },
            ...(voidedOrders.length > 0
              ? [{ value: 'voided' as const, label: `Cancelled (${voidedOrders.length})` }]
              : []),
          ] as Array<{ value: 'all' | PaymentStatus | 'voided'; label: string }>
        ).map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setFilter(tab.value)}
            className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition ${
              filter === tab.value
                ? 'bg-[#0F172A] text-white'
                : 'creamies-card text-slate-600 hover:bg-sky-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <section className="creamies-card rounded-2xl p-5 text-center space-y-2.5">
          <div className="mx-auto w-11 h-11 rounded-2xl creamies-soft creamies-text flex items-center justify-center">
            <ReceiptText className="w-5 h-5" />
          </div>
          <h2 className="text-sm font-extrabold text-slate-900">No Matching Sales Yet</h2>
          <p className="text-xs text-slate-500 leading-relaxed">
            Sales recorded from the Sale tab or Credit section will appear here with flavor chips,
            promo savings, and delivery status.
          </p>
        </section>
      ) : (
        <section className="space-y-2.5">
          {filtered.map((order) => {
            const cust = order.customer_id ? customerMap.get(order.customer_id) : undefined;
            const promo = order.promo_deal_id ? promoMap.get(order.promo_deal_id) : undefined;
            const recorder = order.recorded_by ? profileMap.get(order.recorded_by)?.full_name : undefined;
            const items = orderItems.filter((it) => it.order_id === order.id);

            const statusCls =
              order.payment_status === 'Paid'
                ? 'paid-soft'
                : order.payment_status === 'Partial'
                  ? 'credit-soft'
                  : 'outflow-soft';

            return (
              <div
                key={order.id}
                className={`creamies-card rounded-2xl p-3.5 space-y-2 ${
                  order.is_voided ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-xs font-extrabold ${
                          order.is_voided ? 'line-through text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {cust?.name ?? 'Walk-in Customer'}
                      </span>
                      {order.pricing_mode === 'promo' ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded promo-soft font-bold">
                          {order.bundle_count > 1 ? `${order.bundle_count}× ` : ''}
                          {promo?.name ?? 'Promo'}
                        </span>
                      ) : order.pricing_mode === 'wholesale' ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded wholesale-soft font-bold">
                          Wholesale
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-bold">
                          Customer
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {order.order_code} · {order.order_date} · {order.channel}
                      {recorder ? ` · by ${recorder}` : ''}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold shrink-0 ${
                      order.is_voided ? 'bg-slate-200 text-slate-600' : statusCls
                    }`}
                  >
                    {order.is_voided
                      ? 'Cancelled'
                      : order.payment_status === 'Credit'
                        ? 'Unpaid'
                        : order.payment_status === 'Partial'
                          ? 'Part Paid'
                          : 'Paid'}
                  </span>
                </div>

                {/* Flavor Breakdown Chips */}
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

                <div className="flex items-center justify-between gap-2 text-xs pt-1.5 border-t border-sky-50">
                  <div className="tabular">
                    <span className="text-slate-500">Made: </span>
                    <strong className="text-slate-900">{formatNgn(order.total_amount_ngn)}</strong>
                    {order.discount_ngn > 0 ? (
                      <span className="text-[10px] line-through text-slate-400 ml-1">
                        {formatNgn(order.regular_total_ngn)}
                      </span>
                    ) : null}
                    {order.balance_due_ngn > 0 ? (
                      <span className="ml-1.5 text-amber-700 font-bold">
                        ({formatNgn(order.balance_due_ngn)} due)
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!order.is_voided ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleToggleDelivery(order)}
                          className={`text-[11px] font-bold px-2 py-1 rounded-lg cursor-pointer transition ${
                            order.delivery_status === 'Delivered'
                              ? 'paid-soft'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {order.delivery_status}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditTarget(order)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg creamies-soft creamies-text hover:bg-sky-200/70 transition cursor-pointer"
                          title="Edit customer name or payment"
                        >
                          <PencilLine className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      </>
                    ) : null}
                    {!order.is_voided && (isOwner || order.delivery_status === 'Pending') ? (
                      <button
                        type="button"
                        onClick={() => setVoidTarget(order)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg outflow-soft hover:brightness-95 transition cursor-pointer"
                        title="Cancel order if customer chooses not to buy"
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
        </section>
      )}

      {/* Edit Sale Modal (Customer Name & Payment) */}
      <EditSaleModal
        order={editTarget}
        activeProfile={activeProfile}
        onClose={() => setEditTarget(null)}
        onSaved={onNotify}
      />

      {/* Cancel Order Confirmation Modal */}
      <ModalSheet
        open={voidTarget !== null}
        title={voidTarget ? `Cancel Order ${voidTarget.order_code}?` : 'Cancel Order'}
        subtitle="Use when a customer chooses not to buy — keeps an audit trail as Cancelled"
        onClose={() => setVoidTarget(null)}
      >
        {voidTarget ? (
          <div className="space-y-3">
            <div className="rounded-xl creamies-canvas border border-[#DCEEFB] p-3 text-xs text-slate-700 space-y-1.5">
              <div>
                <strong>Order Amount:</strong>{' '}
                <span className="tabular">{formatNgn(voidTarget.total_amount_ngn)}</span>
              </div>
              <div>• Returns all yoghurt bottles from this order back to chiller stock.</div>
              {voidTarget.amount_paid_ngn > 0 ? (
                <div>
                  • Reverses <strong className="tabular">{formatNgn(voidTarget.amount_paid_ngn)}</strong>{' '}
                  from Cash Inflow.
                </div>
              ) : null}
              {voidTarget.balance_due_ngn > 0 ? (
                <div>
                  • Removes <strong className="tabular">{formatNgn(voidTarget.balance_due_ngn)}</strong>{' '}
                  from the customer&rsquo;s credit balance.
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={voiding}
                onClick={() => void handleConfirmVoid()}
                className="py-2.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {voiding ? 'Cancelling…' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        ) : null}
      </ModalSheet>
    </div>
  );
}
