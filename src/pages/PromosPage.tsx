import { useEffect, useMemo, useState } from 'react';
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
  const allProducts = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const activeProducts = useMemo(() => allProducts.filter((p) => p.is_active), [allProducts]);
  const orders = useLiveQuery(() => db.orders.toArray(), []) ?? [];
  const productMap = new Map(allProducts.map((p) => [p.id, p]));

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
  const [regularPrice, setRegularPrice] = useState('9000');
  const [note, setNote] = useState('');
  const [eligibleIds, setEligibleIds] = useState<string[]>([]);
  const [hasTimeframe, setHasTimeframe] = useState(false);
  const [startsAt, setStartsAt] = useState(today);
  const [endsAt, setEndsAt] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openCreateModal = () => {
    const baseRetail = activeProducts[0]?.retail_price_ngn ?? 1500;
    setEditingPromo(null);
    setName('Weekend 6-Pack Sale');
    setBundleQty('6');
    setPromoPrice('7800');
    setRegularPrice(String(6 * baseRetail));
    setNote('Mix any 6 bottles — Save ₦1,200');
    setEligibleIds(activeProducts.map((p) => p.id));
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
    setRegularPrice(String(promo.regular_price_ngn));
    setNote(promo.note ?? '');
    setEligibleIds(
      promo.eligible_product_ids.length > 0
        ? promo.eligible_product_ids
        : activeProducts.map((p) => p.id)
    );
    const timed = Boolean(promo.starts_at || promo.ends_at);
    setHasTimeframe(timed);
    setStartsAt(promo.starts_at ?? today);
    setEndsAt(expired ? '' : (promo.ends_at ?? ''));
    setError(null);
    setModalOpen(true);
  };

  const handleQtyChange = (nextVal: string) => {
    setBundleQty(nextVal);
    const numQty = Number(nextVal);
    if (Number.isFinite(numQty) && numQty > 0) {
      const baseRetail = activeProducts[0]?.retail_price_ngn ?? 1500;
      setRegularPrice(String(Math.round(numQty) * baseRetail));
    }
  };

  const toggleEligibleProduct = (productId: string) => {
    setEligibleIds((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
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
      onNotify(`${updated.name} is now ${STATUS_BADGE[nextStatus].label}.`);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Could not update promo.');
    }
  };

  const handleSubmitPromo = async (event: React.FormEvent) => {
    event.preventDefault();
    const qty = Math.max(1, Math.round(Number(bundleQty || 0)));
    const price = Math.max(100, Math.round(Number(promoPrice || 0)));
    const regPrice = Math.max(price, Math.round(Number(regularPrice || price)));

    if (!name.trim()) {
      setError('Enter a promo name.');
      return;
    }
    if (eligibleIds.length === 0) {
      setError('Select at least one eligible flavor/product.');
      return;
    }

    const cleanStart = hasTimeframe && startsAt ? startsAt : undefined;
    const cleanEnd = hasTimeframe && endsAt ? endsAt : undefined;
    if (cleanStart && cleanEnd && cleanEnd < cleanStart) {
      setError('End date cannot be earlier than start date.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      if (editingPromo) {
        const wasExpired = getPromoLifecycleStatus(editingPromo, today) === 'expired';
        const updated = await dataRepo.updatePromoDeal({
          promoId: editingPromo.id,
          name,
          bundleQty: qty,
          promoPriceNgn: price,
          regularPriceNgn: regPrice,
          eligibleProductIds: eligibleIds,
          note,
          startsAt: cleanStart,
          endsAt: cleanEnd,
          isActive: wasExpired ? true : editingPromo.is_active,
        });
        setModalOpen(false);
        const st = getPromoLifecycleStatus(updated, today);
        onNotify(`Updated "${updated.name}" (${formatNgn(updated.promo_price_ngn)} · ${STATUS_BADGE[st].label}).`);
      } else {
        const created = await dataRepo.createPromoDeal({
          name,
          bundleQty: qty,
          promoPriceNgn: price,
          regularPriceNgn: regPrice,
          eligibleProductIds: eligibleIds,
          note: note.trim() || undefined,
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

  const previewSavings = Math.max(
    0,
    Math.round(Number(regularPrice || 0)) - Math.round(Number(promoPrice || 0))
  );

  return (
    <div className="space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Current Sales &amp; Promos</h1>
          <p className="text-[11px] text-slate-500">
            Edit ongoing deal prices, details, flavors &amp; time frames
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
        <strong>Time-Framed Sales:</strong> Tap <strong>Edit</strong> on any deal to update its
        price, bottle count, note, eligible flavors, or start/end dates. Deals with an end date
        automatically become <strong>Expired</strong> after that date passes.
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
                      className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg creamies-soft creamies-text hover:bg-sky-200/70 transition cursor-pointer"
                      title="Edit deal pricing, details & time frame"
                    >
                      <PencilLine className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggle(promo)}
                      className="text-[11px] font-bold px-2 py-1 rounded-lg border border-sky-200 creamies-text hover:bg-sky-50 transition cursor-pointer"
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
                    return prod ? (
                      <FlavorChip
                        key={pid}
                        flavor={
                          prod.size_label !== '500ml'
                            ? `${prod.flavor} (${prod.size_label})`
                            : prod.flavor
                        }
                        size="xs"
                      />
                    ) : null;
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
        title={editingPromo ? `Edit Sale Deal · ${editingPromo.name}` : 'Create Sales Promo Deal'}
        subtitle="Update deal pricing, description, eligible flavors, or active time frame"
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

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label htmlFor="promo-qty" className="text-[11px] font-bold text-slate-800 block mb-1">
                Bottles
              </label>
              <input
                id="promo-qty"
                type="number"
                min={1}
                inputMode="numeric"
                value={bundleQty}
                onChange={(e) => handleQtyChange(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="promo-price" className="text-[11px] font-bold text-slate-800 block mb-1">
                Sale Price (₦)
              </label>
              <input
                id="promo-price"
                type="number"
                min={100}
                inputMode="numeric"
                value={promoPrice}
                onChange={(e) => setPromoPrice(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="promo-regular" className="text-[11px] font-bold text-slate-800 block mb-1">
                Regular (₦)
              </label>
              <input
                id="promo-regular"
                type="number"
                min={100}
                inputMode="numeric"
                value={regularPrice}
                onChange={(e) => setRegularPrice(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
          </div>

          <div className="text-[11px] creamies-text font-semibold tabular">
            Customer saves: <strong>{formatNgn(previewSavings)}</strong> per bundle
          </div>

          <div>
            <label htmlFor="promo-note" className="text-xs font-bold text-slate-800 block mb-1">
              Deal Details / Description
            </label>
            <input
              id="promo-note"
              type="text"
              placeholder="e.g. Mix any 5 bottles (Vanilla, Strawberry, Coconut)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />
          </div>

          {/* Eligible Flavors / SKUs */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-slate-800">Eligible Flavors / Sizes</div>
            <div className="flex flex-wrap gap-1.5">
              {activeProducts.map((prod) => {
                const checked = eligibleIds.includes(prod.id);
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => toggleEligibleProduct(prod.id)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                      checked
                        ? 'creamies-primary text-white border-transparent'
                        : 'bg-white text-slate-600 border-slate-200'
                    }`}
                  >
                    {prod.flavor} ({prod.size_label})
                  </button>
                );
              })}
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
                ? 'Save Deal Changes'
                : 'Publish Promo Deal'}
          </button>
        </form>
      </ModalSheet>
    </div>
  );
}
