import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CalendarClock, PencilLine, Plus } from 'lucide-react';
import { db } from '../db/dexieDb';
import { FlavorChip } from '../components/FlavorChip';
import { ModalSheet } from '../components/ModalSheet';
import {
  formatNgn,
  formatPromoTimeframe,
  getPromoLifecycleStatus,
  toIsoDate,
} from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type { Profile, PromoDeal, PromoLifecycleStatus } from '../types/domain';

interface PromosPageProps {
  activeProfile: Profile | undefined;
  onStartPromoSale: (promoId: string) => void;
  onNotify: (message: string) => void;
}

const STATUS_BADGE: Record<PromoLifecycleStatus, { label: string; className: string }> = {
  live: { label: 'Live', className: 'paid-soft' },
  scheduled: { label: 'Scheduled', className: 'promo-soft' },
  expired: { label: 'Expired', className: 'outflow-soft' },
  paused: { label: 'Paused', className: 'bg-slate-100 text-slate-500' },
};

export function PromosPage({
  activeProfile,
  onStartPromoSale,
  onNotify,
}: PromosPageProps) {
  const isOwner = activeProfile?.role === 'owner';
  const promos = useLiveQuery(() => db.promo_deals.toArray(), []) ?? [];
  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const orders = useLiveQuery(() => db.orders.toArray(), []) ?? [];
  const productMap = new Map(products.map((p) => [p.id, p]));

  const today = toIsoDate(new Date());

  // Automatically flip any past-end-date promos to inactive when opening this page
  useEffect(() => {
    void dataRepo.deactivateExpiredPromos();
  }, []);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPromo, setEditingPromo] = useState<PromoDeal | null>(null);
  const [name, setName] = useState('Weekend 6-Pack Sale');
  const [bundleQty, setBundleQty] = useState('6');
  const [promoPrice, setPromoPrice] = useState('7800');
  const [hasTimeframe, setHasTimeframe] = useState(false);
  const [startsAt, setStartsAt] = useState(today);
  const [endsAt, setEndsAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCreateModal = () => {
    setEditingPromo(null);
    setName('Weekend 6-Pack Sale');
    setBundleQty('6');
    setPromoPrice('7800');
    setHasTimeframe(false);
    setStartsAt(today);
    setEndsAt('');
    setError(null);
    setModalOpen(true);
  };

  const openEditModal = (promo: PromoDeal) => {
    const expired = getPromoLifecycleStatus(promo, today) === 'expired';
    setEditingPromo(promo);
    setName(promo.name);
    setBundleQty(String(promo.bundle_qty));
    setPromoPrice(String(promo.promo_price_ngn));
    const timed = Boolean(promo.starts_at || promo.ends_at);
    setHasTimeframe(timed);
    setStartsAt(promo.starts_at ?? today);
    setEndsAt(expired ? '' : (promo.ends_at ?? ''));
    setError(null);
    setModalOpen(true);
  };

  const handleToggle = async (promo: PromoDeal) => {
    const status = getPromoLifecycleStatus(promo, today);
    if (status === 'expired') {
      openEditModal(promo);
      return;
    }
    try {
      const updated = await dataRepo.togglePromoActive(promo.id);
      const nextStatus = getPromoLifecycleStatus(updated, today);
      onNotify(
        `${updated.name} is now ${STATUS_BADGE[nextStatus].label}.`
      );
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Could not update promo.');
    }
  };

  const handleSubmitPromo = async (event: React.FormEvent) => {
    event.preventDefault();
    const qty = Math.max(1, Math.round(Number(bundleQty || 0)));
    const price = Math.max(100, Math.round(Number(promoPrice || 0)));
    if (!name.trim()) {
      setError('Enter a promo name.');
      return;
    }

    const cleanStart = hasTimeframe && startsAt ? startsAt : undefined;
    const cleanEnd = hasTimeframe && endsAt ? endsAt : undefined;
    if (cleanStart && cleanEnd && cleanEnd < cleanStart) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    const baseRetail = products[0]?.retail_price_ngn ?? 1500;
    const regularPrice = Math.max(price, qty * baseRetail);

    setSaving(true);
    setError(null);
    try {
      if (editingPromo) {
        const updated = await dataRepo.updatePromoDeal({
          promoId: editingPromo.id,
          name,
          bundleQty: qty,
          promoPriceNgn: price,
          regularPriceNgn: regularPrice,
          startsAt: cleanStart,
          endsAt: cleanEnd,
          isActive: true,
        });
        setModalOpen(false);
        const st = getPromoLifecycleStatus(updated, today);
        onNotify(`Updated "${updated.name}" (${STATUS_BADGE[st].label}).`);
      } else {
        const created = await dataRepo.createPromoDeal({
          name,
          bundleQty: qty,
          promoPriceNgn: price,
          regularPriceNgn: regularPrice,
          eligibleProductIds: products.map((p) => p.id),
          startsAt: cleanStart,
          endsAt: cleanEnd,
        });
        setModalOpen(false);
        const st = getPromoLifecycleStatus(created, today);
        onNotify(`Promo "${created.name}" saved (${STATUS_BADGE[st].label}).`);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not save promo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Current Sales &amp; Promos</h1>
          <p className="text-[11px] text-slate-500">
            Time-framed deals with automatic expiry &amp; flavor mix tracking
          </p>
        </div>
        {isOwner ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl creamies-primary text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>New Promo</span>
          </button>
        ) : null}
      </div>

      <div className="rounded-2xl creamies-soft border border-sky-200 p-3 text-xs text-[#0B6FB5] leading-relaxed">
        <strong>Time-Framed Sales:</strong> Deals with an end date automatically become{' '}
        <strong>Inactive (Expired)</strong> after that date passes, while staff always pick exact{' '}
        <strong>Vanilla</strong>, <strong>Strawberry</strong> &amp; <strong>Coconut</strong> counts.
      </div>

      <section className="space-y-2.5">
        {promos.map((promo) => {
          const status = getPromoLifecycleStatus(promo, today);
          const badge = STATUS_BADGE[status];
          const isLive = status === 'live';
          const savings = Math.max(0, promo.regular_price_ngn - promo.promo_price_ngn);
          const usedCount = orders
            .filter((o) => !o.is_voided && o.promo_deal_id === promo.id)
            .reduce((sum, o) => sum + (o.bundle_count || 1), 0);

          return (
            <div
              key={promo.id}
              className={`creamies-card rounded-2xl p-3.5 space-y-2.5 ${
                isLive || status === 'scheduled' ? '' : 'opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs font-extrabold text-slate-900">{promo.name}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                  {promo.note ? (
                    <p className="text-[11px] text-slate-500 mt-0.5">{promo.note}</p>
                  ) : null}
                  <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 mt-1 tabular">
                    <CalendarClock className="w-3 h-3 creamies-sky-text" />
                    <span>{formatPromoTimeframe(promo)}</span>
                  </div>
                </div>

                {isOwner ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditModal(promo)}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-lg creamies-canvas border border-[#DCEEFB] text-slate-600 hover:bg-sky-50 transition cursor-pointer"
                      title="Edit promo & time frame"
                      aria-label={`Edit ${promo.name}`}
                    >
                      <PencilLine className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggle(promo)}
                      className="text-[11px] font-bold px-2.5 py-1 rounded-lg border border-sky-200 creamies-text hover:bg-sky-50 transition cursor-pointer"
                    >
                      {status === 'expired'
                        ? 'Extend'
                        : promo.is_active
                          ? 'Pause'
                          : 'Activate'}
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center justify-between bg-[#F2F9FE] rounded-xl px-3 py-2">
                <div>
                  <div className="text-[10px] text-slate-500 font-semibold">
                    {promo.bundle_qty} Yoghurts Bundle
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-base font-extrabold creamies-text tabular">
                      {formatNgn(promo.promo_price_ngn)}
                    </span>
                    <span className="text-xs line-through text-slate-400 tabular">
                      {formatNgn(promo.regular_price_ngn)}
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <span className="text-[10px] px-2 py-0.5 rounded-full promo-soft font-bold tabular">
                    Save {formatNgn(savings)}
                  </span>
                  <div className="text-[10px] text-slate-500 mt-1 tabular">
                    {usedCount} bundle{usedCount === 1 ? '' : 's'} sold
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1 flex-wrap">
                  {promo.eligible_product_ids.map((pid) => {
                    const prod = productMap.get(pid);
                    return prod ? <FlavorChip key={pid} flavor={prod.flavor} size="xs" /> : null;
                  })}
                </div>
                {isLive ? (
                  <button
                    type="button"
                    onClick={() => onStartPromoSale(promo.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-extrabold creamies-text hover:underline cursor-pointer"
                  >
                    <span>Take Order</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-400 font-semibold">
                    {status === 'scheduled'
                      ? `Starts ${promo.starts_at}`
                      : status === 'expired'
                        ? 'Ended · Inactive'
                        : 'Paused'}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Create / Edit Promo Modal */}
      <ModalSheet
        open={modalOpen}
        title={editingPromo ? `Edit Promo · ${editingPromo.name}` : 'Create Sales Promo Deal'}
        subtitle="Optionally set a start & end date so the sale becomes inactive automatically"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmitPromo} className="space-y-3">
          {error ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{error}</div>
          ) : null}

          <div>
            <label htmlFor="promo-name" className="text-xs font-bold text-slate-800 block mb-1">
              Promo Name
            </label>
            <input
              id="promo-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="promo-qty" className="text-xs font-bold text-slate-800 block mb-1">
                Bottles in Deal
              </label>
              <input
                id="promo-qty"
                type="number"
                min={1}
                inputMode="numeric"
                value={bundleQty}
                onChange={(e) => setBundleQty(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="promo-price" className="text-xs font-bold text-slate-800 block mb-1">
                Sale Price (₦)
              </label>
              <input
                id="promo-price"
                type="number"
                min={100}
                inputMode="numeric"
                value={promoPrice}
                onChange={(e) => setPromoPrice(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          </div>

          {/* Optional Time Frame */}
          <label className="flex items-start gap-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] p-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={hasTimeframe}
              onChange={(e) => setHasTimeframe(e.target.checked)}
              className="mt-0.5 accent-[#1698E8]"
            />
            <span className="text-[11px] text-slate-600 leading-snug">
              <strong className="text-slate-800 block">Limit to a specific time frame</strong>
              Automatically activates on the start date and becomes inactive after the end date.
            </span>
          </label>

          {hasTimeframe ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="promo-start"
                  className="text-[11px] font-bold text-slate-700 block mb-1"
                >
                  Start Date (optional)
                </label>
                <input
                  id="promo-start"
                  type="date"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
                />
              </div>
              <div>
                <label
                  htmlFor="promo-end"
                  className="text-[11px] font-bold text-slate-700 block mb-1"
                >
                  End Date (inclusive)
                </label>
                <input
                  id="promo-end"
                  type="date"
                  min={startsAt || undefined}
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
                />
              </div>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {saving
              ? 'Saving…'
              : editingPromo
                ? 'Save Promo Changes'
                : 'Publish Promo Deal'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
