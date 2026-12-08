import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  AlertTriangle,
  Boxes,
  PackagePlus,
  PencilLine,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { db } from '../db/dexieDb';
import { FlavorChip } from '../components/FlavorChip';
import { ModalSheet } from '../components/ModalSheet';
import { formatNgn } from '../services/calculations';
import { dataRepo, generateBatchCode } from '../services/dataRepo';
import type { Product, ProductionBatch, Profile } from '../types/domain';

interface InventoryPageProps {
  activeProfile: Profile | undefined;
  onNotify: (message: string) => void;
}

const SPOILAGE_REASONS = [
  'Soured / Fermented',
  'Leaking bottle / seal',
  'Cooling issue',
  'Spilled',
];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function InventoryPage({ activeProfile, onNotify }: InventoryPageProps) {
  const isOwner = activeProfile?.role === 'owner';

  const products = useLiveQuery(() => db.products.toArray(), []) ?? [];
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];
  const batches =
    useLiveQuery(
      () => db.production_batches.orderBy('production_date').reverse().toArray(),
      []
    ) ?? [];
  const spoilageLogs =
    useLiveQuery(() => db.spoilage_logs.orderBy('logged_at').reverse().limit(8).toArray(), []) ??
    [];

  const productMap = new Map(products.map((p) => [p.id, p]));
  const profileMap = new Map(profiles.map((p) => [p.id, p]));

  // --- Add New Flavor / Size SKU Modal State ---
  const [newSkuModalOpen, setNewSkuModalOpen] = useState(false);
  const [skuFlavor, setSkuFlavor] = useState('');
  const [skuSize, setSkuSize] = useState('1L');
  const [skuRetail, setSkuRetail] = useState('2800');
  const [skuWholesale, setSkuWholesale] = useState('2300');
  const [skuOpening, setSkuOpening] = useState('0');
  const [skuThreshold, setSkuThreshold] = useState('10');
  const [skuError, setSkuError] = useState<string | null>(null);
  const [savingSku, setSavingSku] = useState(false);
  const [showArchivedSkus, setShowArchivedSkus] = useState(false);

  const activeProducts = products.filter((p) => p.is_active);
  const archivedProducts = products.filter((p) => !p.is_active);
  const visibleProducts = showArchivedSkus ? products : activeProducts;

  const totalAvailable = activeProducts.reduce((sum, p) => sum + p.stock_available, 0);
  const lowStockCount = activeProducts.filter(
    (p) => p.stock_available <= p.low_stock_threshold
  ).length;
  const totalSpoilt = batches.reduce((sum, b) => sum + b.qty_spoilt, 0);

  // --- Update Single Flavor Stock Modal State ---
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [stockInput, setStockInput] = useState('0');
  const [countAsOpening, setCountAsOpening] = useState(false);
  const [stockNote, setStockNote] = useState('');
  const [showPricingFields, setShowPricingFields] = useState(false);
  const [retailInput, setRetailInput] = useState('1500');
  const [wholesaleInput, setWholesaleInput] = useState('1200');
  const [thresholdInput, setThresholdInput] = useState('15');
  const [stockError, setStockError] = useState<string | null>(null);
  const [savingStock, setSavingStock] = useState(false);

  // --- Bulk Set Existing Stock Modal State ---
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkCounts, setBulkCounts] = useState<Record<string, string>>({});
  const [bulkAsOpening, setBulkAsOpening] = useState(true);
  const [savingBulk, setSavingBulk] = useState(false);

  // --- New Batch Modal State ---
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [batchProductId, setBatchProductId] = useState('');
  const [batchCode, setBatchCode] = useState('');
  const [batchQty, setBatchQty] = useState('30');
  const [batchDate, setBatchDate] = useState(todayIsoDate());
  const [batchNotes, setBatchNotes] = useState('');
  const [batchError, setBatchError] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState(false);

  // --- Log Spoilage Modal State ---
  const [spoilageBatch, setSpoilageBatch] = useState<ProductionBatch | null>(null);
  const [spoilQty, setSpoilQty] = useState('1');
  const [spoilReason, setSpoilReason] = useState(SPOILAGE_REASONS[0]);
  const [spoilError, setSpoilError] = useState<string | null>(null);
  const [savingSpoil, setSavingSpoil] = useState(false);

  const openStockModal = (product: Product) => {
    setEditingProduct(product);
    setStockInput(String(product.stock_available));
    setCountAsOpening(product.opening_stock === 0 && batches.length === 0);
    setStockNote('');
    setShowPricingFields(false);
    setRetailInput(String(product.retail_price_ngn));
    setWholesaleInput(String(product.wholesale_price_ngn));
    setThresholdInput(String(product.low_stock_threshold));
    setStockError(null);
  };

  const adjustStockDraft = (delta: number) => {
    const current = Number(stockInput || 0);
    const next = Math.max(0, (Number.isFinite(current) ? current : 0) + delta);
    setStockInput(String(next));
  };

  const handleSaveProductStock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingProduct) return;

    const parsedStock = Number(stockInput);
    const parsedRetail = Number(retailInput);
    const parsedWholesale = Number(wholesaleInput);
    const parsedThreshold = Number(thresholdInput);

    if (!Number.isFinite(parsedStock) || parsedStock < 0) {
      setStockError('Enter a valid non-negative bottle count.');
      return;
    }

    setSavingStock(true);
    setStockError(null);
    try {
      const updated = await dataRepo.updateProductStock({
        productId: editingProduct.id,
        newStockAvailable: parsedStock,
        updateOpeningStock: countAsOpening,
        retailPriceNgn: showPricingFields ? parsedRetail : undefined,
        wholesalePriceNgn: showPricingFields ? parsedWholesale : undefined,
        lowStockThreshold: showPricingFields ? parsedThreshold : undefined,
        note: stockNote,
      });
      setEditingProduct(null);
      onNotify(`${updated.flavor} stock updated to ${updated.stock_available} bottles.`);
    } catch (err: unknown) {
      setStockError(err instanceof Error ? err.message : 'Could not update stock.');
    } finally {
      setSavingStock(false);
    }
  };

  const openNewSkuModal = () => {
    setSkuFlavor('');
    setSkuSize('1L');
    setSkuRetail('2800');
    setSkuWholesale('2300');
    setSkuOpening('0');
    setSkuThreshold('10');
    setSkuError(null);
    setNewSkuModalOpen(true);
  };

  const handleCreateSku = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!skuFlavor.trim()) {
      setSkuError('Enter a flavor name (e.g. Vanilla, Mango, Greek).');
      return;
    }
    setSavingSku(true);
    setSkuError(null);
    try {
      const created = await dataRepo.createProduct({
        flavor: skuFlavor,
        sizeLabel: skuSize,
        retailPriceNgn: Number(skuRetail || 1500),
        wholesalePriceNgn: Number(skuWholesale || 1200),
        openingStock: Number(skuOpening || 0),
        lowStockThreshold: Number(skuThreshold || 12),
      });
      setNewSkuModalOpen(false);
      onNotify(`Added ${created.flavor} (${created.size_label}) to catalog.`);
    } catch (err: unknown) {
      setSkuError(err instanceof Error ? err.message : 'Could not add product.');
    } finally {
      setSavingSku(false);
    }
  };

  const handleToggleArchiveSku = async (product: Product) => {
    const updated = await dataRepo.toggleProductActive(product.id);
    setEditingProduct(null);
    onNotify(
      `${updated.flavor} (${updated.size_label}) ${updated.is_active ? 'restored to active catalog' : 'archived'}.`
    );
  };

  const openBulkStockModal = () => {
    const initial: Record<string, string> = {};
    for (const product of activeProducts) {
      initial[product.id] = String(product.stock_available);
    }
    setBulkCounts(initial);
    setBulkAsOpening(batches.length === 0);
    setBulkModalOpen(true);
  };

  const handleSaveBulkStock = async (event: React.FormEvent) => {
    event.preventDefault();
    setSavingBulk(true);
    try {
      for (const product of activeProducts) {
        const nextVal = Math.max(0, Math.round(Number(bulkCounts[product.id] || 0)));
        if (nextVal !== product.stock_available || (bulkAsOpening && nextVal !== product.opening_stock)) {
          await dataRepo.updateProductStock({
            productId: product.id,
            newStockAvailable: nextVal,
            updateOpeningStock: bulkAsOpening,
            note: bulkAsOpening ? 'Existing chiller stock (Opening B/F)' : 'Chiller stock count update',
          });
        }
      }
      setBulkModalOpen(false);
      onNotify('Chiller stock counts updated for all active flavors.');
    } finally {
      setSavingBulk(false);
    }
  };

  const openBatchModal = () => {
    const today = todayIsoDate();
    const defaultProduct = activeProducts[0]?.id ?? '';
    setBatchProductId(defaultProduct);
    setBatchDate(today);
    setBatchCode(generateBatchCode(today, batches.map((b) => b.batch_code)));
    setBatchQty('30');
    setBatchNotes('');
    setBatchError(null);
    setBatchModalOpen(true);
  };

  const handleBatchDateChange = (nextDate: string) => {
    setBatchDate(nextDate);
    setBatchCode(generateBatchCode(nextDate, batches.map((b) => b.batch_code)));
  };

  const handleCreateBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    const qty = Number(batchQty);
    if (!batchProductId) {
      setBatchError('Please select a yoghurt flavor.');
      return;
    }
    if (!Number.isFinite(qty) || qty < 1) {
      setBatchError('Quantity produced must be at least 1 bottle.');
      return;
    }

    setSavingBatch(true);
    setBatchError(null);
    try {
      const created = await dataRepo.addProductionBatch({
        productId: batchProductId,
        batchCode,
        qtyProduced: qty,
        productionDate: batchDate,
        notes: batchNotes,
        recordedBy: activeProfile?.id,
      });
      const flavorName = productMap.get(created.product_id)?.flavor ?? 'Yoghurt';
      setBatchModalOpen(false);
      onNotify(`Added +${created.qty_produced} ${flavorName} bottles (${created.batch_code}).`);
    } catch (err: unknown) {
      setBatchError(err instanceof Error ? err.message : 'Could not save batch.');
    } finally {
      setSavingBatch(false);
    }
  };

  const openSpoilageModal = (batch: ProductionBatch) => {
    setSpoilageBatch(batch);
    setSpoilQty('1');
    setSpoilReason(SPOILAGE_REASONS[0]);
    setSpoilError(null);
  };

  const handleSaveSpoilage = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!spoilageBatch) return;

    const qty = Number(spoilQty);
    if (!Number.isFinite(qty) || qty < 1) {
      setSpoilError('Enter at least 1 spoilt bottle.');
      return;
    }

    setSavingSpoil(true);
    setSpoilError(null);
    try {
      const log = await dataRepo.logBatchSpoilage({
        batchId: spoilageBatch.id,
        qtySpoilt: qty,
        reason: spoilReason,
        recordedBy: activeProfile?.id,
      });
      const flavorName = productMap.get(log.product_id)?.flavor ?? 'Yoghurt';
      setSpoilageBatch(null);
      onNotify(`Logged ${log.qty_spoilt} spoilt ${flavorName} from ${spoilageBatch.batch_code}.`);
    } catch (err: unknown) {
      setSpoilError(err instanceof Error ? err.message : 'Could not log spoilage.');
    } finally {
      setSavingSpoil(false);
    }
  };

  const stockDelta = editingProduct
    ? Math.max(0, Math.round(Number(stockInput || 0))) - editingProduct.stock_available
    : 0;

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Inventory &amp; Batches</h1>
          <p className="text-[11px] text-slate-500">
            Available chiller stock, updates, batches &amp; spoilage
          </p>
        </div>
        <button
          type="button"
          onClick={openBatchModal}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl creamies-primary text-white text-xs font-bold shadow-xs hover:opacity-95 transition cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Batch</span>
        </button>
      </div>

      {/* Live Chiller Stock Summary */}
      <section className="rounded-2xl creamies-primary-deep text-white p-4 space-y-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Boxes className="w-4 h-4 text-sky-100" />
            <span className="text-xs font-semibold text-sky-100">Total Existing Stock</span>
          </div>
          {lowStockCount > 0 ? (
            <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-rose-500/90 text-white font-bold">
              <AlertTriangle className="w-3 h-3" />
              {lowStockCount} Low
            </span>
          ) : (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20 font-semibold">
              All Flavors Healthy
            </span>
          )}
        </div>

        <div className="flex items-end justify-between gap-2">
          <div>
            <div className="text-2xl font-extrabold tabular tracking-tight leading-none">
              {totalAvailable}{' '}
              <span className="text-sm font-semibold text-sky-100">bottles</span>
            </div>
            <div className="text-[11px] text-sky-100 mt-1 tabular">
              {batches.length} batch{batches.length === 1 ? '' : 'es'} built · {totalSpoilt} spoilt
            </div>
          </div>

          {isOwner ? (
            <button
              type="button"
              onClick={openBulkStockModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white text-[#0B6FB5] text-xs font-extrabold shadow-xs hover:bg-sky-50 transition cursor-pointer shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Update All Stock</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* Flavor Stock Cards */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-extrabold text-slate-800">Available Stock by Flavor</h2>
          <div className="flex items-center gap-2">
            {archivedProducts.length > 0 ? (
              <button
                type="button"
                onClick={() => setShowArchivedSkus((prev) => !prev)}
                className="text-[11px] font-bold text-slate-500 hover:underline cursor-pointer"
              >
                {showArchivedSkus
                  ? 'Hide Archived'
                  : `Archived (${archivedProducts.length})`}
              </button>
            ) : null}
            {isOwner ? (
              <button
                type="button"
                onClick={openNewSkuModal}
                className="inline-flex items-center gap-1 text-[11px] font-bold creamies-text hover:underline cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Flavor / Size</span>
              </button>
            ) : null}
          </div>
        </div>

        {visibleProducts.map((product) => {
          const isLow = product.is_active && product.stock_available <= product.low_stock_threshold;
          return (
            <div
              key={product.id}
              className={`creamies-card rounded-2xl p-3.5 flex items-center justify-between gap-3 ${
                product.is_active ? '' : 'opacity-65'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <FlavorChip flavor={product.flavor} />
                  <span className="text-[11px] text-slate-400 font-medium">
                    {product.size_label}
                  </span>
                  {!product.is_active ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-500 font-bold">
                      Archived
                    </span>
                  ) : isLow ? (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-md outflow-soft font-bold">
                      Low Stock
                    </span>
                  ) : null}
                </div>
                <div className="text-[11px] text-slate-500 tabular">
                  Cust {formatNgn(product.retail_price_ngn)} · Whs{' '}
                  {formatNgn(product.wholesale_price_ngn)}
                </div>
                <div className="text-[10px] text-slate-400 tabular">
                  Opening B/F: <strong className="text-slate-600">{product.opening_stock}</strong>{' '}
                  · Alert ≤ {product.low_stock_threshold}
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <div className="text-right">
                  <div
                    className={`text-xl font-extrabold tabular leading-none ${
                      isLow ? 'text-rose-600' : 'creamies-text'
                    }`}
                  >
                    {product.stock_available}
                  </div>
                  <div className="text-[10px] font-semibold text-slate-400 mt-0.5">available</div>
                </div>

                {isOwner ? (
                  <button
                    type="button"
                    onClick={() => openStockModal(product)}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl creamies-soft creamies-text text-[11px] font-extrabold hover:bg-sky-200/70 transition cursor-pointer"
                  >
                    <PencilLine className="w-3.5 h-3.5" />
                    <span>Update</span>
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </section>

      {/* Production Batches & Spoilage */}
      <section className="space-y-2 pt-1">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-extrabold text-slate-800">
            Batches Built (Spoilage Log)
          </h2>
          <span className="text-[10px] text-slate-400 font-medium">Simple · No expiry</span>
        </div>

        {batches.length === 0 ? (
          <div className="creamies-card rounded-2xl p-4 text-center space-y-2.5">
            <div className="mx-auto w-10 h-10 rounded-2xl creamies-soft creamies-text flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-extrabold text-slate-900">
                No Production Batches Logged Yet
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Already have bottles in your chiller? Use <strong>Update</strong> above for
                existing stock, or log a newly produced batch below.
              </p>
            </div>
            <button
              type="button"
              onClick={openBatchModal}
              className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl creamies-primary text-white text-xs font-bold cursor-pointer hover:opacity-95 transition"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Log Production Batch</span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {batches.map((batch) => {
              const prod = productMap.get(batch.product_id);
              const recorder = batch.recorded_by
                ? profileMap.get(batch.recorded_by)?.full_name
                : undefined;
              const remaining = Math.max(0, batch.qty_produced - batch.qty_spoilt);

              return (
                <div
                  key={batch.id}
                  className="creamies-card rounded-2xl p-3 flex items-center justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-extrabold text-slate-900">
                        {batch.batch_code}
                      </span>
                      {prod ? <FlavorChip flavor={prod.flavor} size="xs" /> : null}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {batch.production_date}
                      {recorder ? ` · by ${recorder}` : ''}
                    </div>
                    {batch.notes ? (
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {batch.notes}
                      </div>
                    ) : null}
                    <div className="flex items-center gap-1.5 mt-1.5 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 tabular">
                        Built: {batch.qty_produced}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md tabular ${
                          batch.qty_spoilt > 0
                            ? 'outflow-soft'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        Spoilt: {batch.qty_spoilt}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={remaining === 0}
                    onClick={() => openSpoilageModal(batch)}
                    className={`px-2.5 py-2 rounded-xl text-[11px] font-extrabold shrink-0 transition ${
                      remaining === 0
                        ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        : 'outflow-soft hover:brightness-95 cursor-pointer'
                    }`}
                  >
                    Log Spoilage
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Spoilage Activity */}
      {spoilageLogs.length > 0 ? (
        <section className="creamies-card rounded-2xl p-3.5 space-y-2">
          <h2 className="text-xs font-extrabold text-slate-800">Recent Spoilage Entries</h2>
          <div className="divide-y divide-sky-50">
            {spoilageLogs.map((entry) => {
              const prod = productMap.get(entry.product_id);
              const batch = batches.find((b) => b.id === entry.batch_id);
              return (
                <div
                  key={entry.id}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-800 truncate">
                      {prod?.flavor ?? 'Yoghurt'} · {entry.reason}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {batch?.batch_code ?? 'Batch'} · {entry.logged_at.slice(0, 10)}
                    </div>
                  </div>
                  <span className="text-xs font-extrabold tabular text-rose-600 shrink-0">
                    −{entry.qty_spoilt}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* Modal 1: Update Single Flavor Stock */}
      <ModalSheet
        open={editingProduct !== null}
        title={editingProduct ? `Update ${editingProduct.flavor} Stock` : 'Update Stock'}
        subtitle={
          editingProduct
            ? `Currently ${editingProduct.stock_available} bottles available (${editingProduct.size_label})`
            : undefined
        }
        onClose={() => setEditingProduct(null)}
      >
        {editingProduct ? (
          <form onSubmit={handleSaveProductStock} className="space-y-3.5">
            {stockError ? (
              <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">
                {stockError}
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="flavor-stock-input" className="text-xs font-bold text-slate-800">
                  Available Bottles in Chiller
                </label>
                <span
                  className={`text-[11px] font-bold tabular ${
                    stockDelta > 0
                      ? 'text-emerald-700'
                      : stockDelta < 0
                        ? 'text-rose-600'
                        : 'text-slate-400'
                  }`}
                >
                  {stockDelta > 0
                    ? `+${stockDelta} bottles`
                    : stockDelta < 0
                      ? `${stockDelta} bottles`
                      : 'No change'}
                </span>
              </div>

              <input
                id="flavor-stock-input"
                type="number"
                min={0}
                inputMode="numeric"
                value={stockInput}
                onChange={(e) => setStockInput(e.target.value)}
                className="w-full text-lg font-extrabold tabular text-center creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2.5 text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />

              {/* Quick Adjustment Steppers */}
              <div className="grid grid-cols-6 gap-1.5">
                {[-5, -1, 1, 5, 10, 20].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => adjustStockDraft(step)}
                    className={`py-1.5 rounded-lg text-xs font-extrabold tabular cursor-pointer transition ${
                      step < 0
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        : 'creamies-soft creamies-text hover:bg-sky-200/70'
                    }`}
                  >
                    {step > 0 ? `+${step}` : step}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-start gap-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] p-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={countAsOpening}
                onChange={(e) => setCountAsOpening(e.target.checked)}
                className="mt-0.5 accent-[#1698E8]"
              />
              <span className="text-[11px] text-slate-600 leading-snug">
                <strong className="text-slate-800 block">Count as Opening Stock (B/F)</strong>
                Keep checked when recording existing bottles already in stock before using the app.
              </span>
            </label>

            <div>
              <label htmlFor="stock-note-input" className="text-xs font-bold text-slate-700 block mb-1">
                Adjustment Note (optional)
              </label>
              <input
                id="stock-note-input"
                type="text"
                placeholder="e.g. Morning chiller count or opening stock"
                value={stockNote}
                onChange={(e) => setStockNote(e.target.value)}
                className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:border-[#1698E8]"
              />
            </div>

            {/* Optional Pricing & Threshold Drawer */}
            <div className="pt-1 border-t border-sky-100">
              <button
                type="button"
                onClick={() => setShowPricingFields((prev) => !prev)}
                className="text-xs font-bold creamies-text hover:underline cursor-pointer"
              >
                {showPricingFields
                  ? 'Hide price & low-stock alert settings'
                  : 'Edit retail/wholesale price & low-stock alert →'}
              </button>

              {showPricingFields ? (
                <div className="grid grid-cols-3 gap-2 mt-2.5">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      Retail (₦)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={retailInput}
                      onChange={(e) => setRetailInput(e.target.value)}
                      className="w-full text-xs font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      Wholesale (₦)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={wholesaleInput}
                      onChange={(e) => setWholesaleInput(e.target.value)}
                      className="w-full text-xs font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 block mb-1">
                      Low Alert
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={thresholdInput}
                      onChange={(e) => setThresholdInput(e.target.value)}
                      className="w-full text-xs font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2"
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={savingStock}
                className="flex-1 py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
              >
                {savingStock ? 'Saving…' : 'Save Stock Update'}
              </button>
              <button
                type="button"
                onClick={() => void handleToggleArchiveSku(editingProduct)}
                className="px-3 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200 transition cursor-pointer"
              >
                {editingProduct.is_active ? 'Archive' : 'Restore'}
              </button>
            </div>
          </form>
        ) : null}
      </ModalSheet>

      {/* Modal 1B: Add New Flavor / Size SKU */}
      <ModalSheet
        open={newSkuModalOpen}
        title="Add New Flavor or Size"
        subtitle="Expand your Creamies catalog (e.g. Vanilla 1L, Mango 500ml)"
        onClose={() => setNewSkuModalOpen(false)}
      >
        <form onSubmit={handleCreateSku} className="space-y-3">
          {skuError ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{skuError}</div>
          ) : null}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sku-flavor" className="text-xs font-bold text-slate-800 block mb-1">
                Flavor Name
              </label>
              <input
                id="sku-flavor"
                type="text"
                placeholder="e.g. Vanilla or Mango"
                value={skuFlavor}
                onChange={(e) => setSkuFlavor(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sku-size" className="text-xs font-bold text-slate-800 block mb-1">
                Size Label
              </label>
              <input
                id="sku-size"
                type="text"
                placeholder="e.g. 500ml or 1L"
                value={skuSize}
                onChange={(e) => setSkuSize(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sku-retail" className="text-xs font-bold text-slate-800 block mb-1">
                Customer Price (₦)
              </label>
              <input
                id="sku-retail"
                type="number"
                min={100}
                inputMode="numeric"
                value={skuRetail}
                onChange={(e) => setSkuRetail(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sku-wholesale" className="text-xs font-bold text-slate-800 block mb-1">
                Wholesale Price (₦)
              </label>
              <input
                id="sku-wholesale"
                type="number"
                min={100}
                inputMode="numeric"
                value={skuWholesale}
                onChange={(e) => setSkuWholesale(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="sku-opening" className="text-xs font-bold text-slate-800 block mb-1">
                Opening Stock
              </label>
              <input
                id="sku-opening"
                type="number"
                min={0}
                inputMode="numeric"
                value={skuOpening}
                onChange={(e) => setSkuOpening(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="sku-threshold" className="text-xs font-bold text-slate-800 block mb-1">
                Low-Stock Alert
              </label>
              <input
                id="sku-threshold"
                type="number"
                min={0}
                inputMode="numeric"
                value={skuThreshold}
                onChange={(e) => setSkuThreshold(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingSku}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {savingSku ? 'Adding…' : 'Add to Creamies Catalog'}
          </button>
        </form>
      </ModalSheet>

      {/* Modal 2: Bulk Update All Flavors */}
      <ModalSheet
        open={bulkModalOpen}
        title="Update All Chiller Stock"
        subtitle="Enter existing available bottles for each flavor"
        onClose={() => setBulkModalOpen(false)}
      >
        <form onSubmit={handleSaveBulkStock} className="space-y-3">
          <div className="space-y-2">
            {activeProducts.map((product) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 rounded-xl creamies-canvas border border-[#DCEEFB] px-3 py-2"
              >
                <div className="min-w-0">
                  <FlavorChip flavor={product.flavor} />
                  <div className="text-[10px] text-slate-400 mt-0.5 tabular">
                    Current: {product.stock_available} bottles
                  </div>
                </div>
                <input
                  type="number"
                  min={0}
                  inputMode="numeric"
                  aria-label={`${product.flavor} available bottles`}
                  value={bulkCounts[product.id] ?? '0'}
                  onChange={(e) =>
                    setBulkCounts((prev) => ({ ...prev, [product.id]: e.target.value }))
                  }
                  className="w-24 text-right text-sm font-extrabold tabular bg-white border border-[#DCEEFB] rounded-xl px-3 py-1.5 text-slate-900 focus:outline-none focus:border-[#1698E8]"
                />
              </div>
            ))}
          </div>

          <label className="flex items-start gap-2.5 rounded-xl creamies-canvas border border-[#DCEEFB] p-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkAsOpening}
              onChange={(e) => setBulkAsOpening(e.target.checked)}
              className="mt-0.5 accent-[#1698E8]"
            />
            <span className="text-[11px] text-slate-600 leading-snug">
              <strong className="text-slate-800 block">Save as Opening Stock (B/F)</strong>
              Tracks these counts as your existing stock brought forward.
            </span>
          </label>

          <button
            type="submit"
            disabled={savingBulk}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {savingBulk ? 'Updating…' : 'Save All Chiller Stock'}
          </button>
        </form>
      </ModalSheet>

      {/* Modal 3: Log New Production Batch */}
      <ModalSheet
        open={batchModalOpen}
        title="Log New Batch Built"
        subtitle="Immediately adds newly produced bottles to chiller stock"
        onClose={() => setBatchModalOpen(false)}
      >
        <form onSubmit={handleCreateBatch} className="space-y-3">
          {batchError ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{batchError}</div>
          ) : null}

          <div>
            <label htmlFor="batch-flavor" className="text-xs font-bold text-slate-800 block mb-1">
              Flavor
            </label>
            <select
              id="batch-flavor"
              value={batchProductId}
              onChange={(e) => setBatchProductId(e.target.value)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2.5 text-slate-900"
            >
              {activeProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.flavor} Yoghurt ({p.size_label}) — {p.stock_available} in stock
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="batch-qty" className="text-xs font-bold text-slate-800 block mb-1">
                Quantity Produced
              </label>
              <input
                id="batch-qty"
                type="number"
                min={1}
                inputMode="numeric"
                value={batchQty}
                onChange={(e) => setBatchQty(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="batch-date" className="text-xs font-bold text-slate-800 block mb-1">
                Production Date
              </label>
              <input
                id="batch-date"
                type="date"
                value={batchDate}
                onChange={(e) => handleBatchDateChange(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="batch-code" className="text-xs font-bold text-slate-800 block mb-1">
              Batch Code
            </label>
            <input
              id="batch-code"
              type="text"
              value={batchCode}
              onChange={(e) => setBatchCode(e.target.value)}
              className="w-full text-xs font-bold uppercase creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />
          </div>

          <div>
            <label htmlFor="batch-notes" className="text-xs font-bold text-slate-800 block mb-1">
              Note (optional)
            </label>
            <input
              id="batch-notes"
              type="text"
              placeholder="e.g. Morning batch"
              value={batchNotes}
              onChange={(e) => setBatchNotes(e.target.value)}
              className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={savingBatch}
            className="w-full py-2.5 rounded-xl creamies-primary text-white text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {savingBatch ? 'Adding Batch…' : 'Add Batch to Chiller Stock'}
          </button>
        </form>
      </ModalSheet>

      {/* Modal 4: Log Per-Batch Spoilage */}
      <ModalSheet
        open={spoilageBatch !== null}
        title={spoilageBatch ? `Log Spoilage · ${spoilageBatch.batch_code}` : 'Log Spoilage'}
        subtitle={
          spoilageBatch
            ? `${productMap.get(spoilageBatch.product_id)?.flavor ?? 'Yoghurt'} · Built: ${spoilageBatch.qty_produced} · Spoilt so far: ${spoilageBatch.qty_spoilt}`
            : undefined
        }
        onClose={() => setSpoilageBatch(null)}
      >
        {spoilageBatch ? (
          <form onSubmit={handleSaveSpoilage} className="space-y-3">
            {spoilError ? (
              <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{spoilError}</div>
            ) : null}

            <div>
              <label htmlFor="spoil-qty" className="text-xs font-bold text-slate-800 block mb-1">
                Units Spoilt from this Batch
              </label>
              <input
                id="spoil-qty"
                type="number"
                min={1}
                max={Math.max(1, spoilageBatch.qty_produced - spoilageBatch.qty_spoilt)}
                inputMode="numeric"
                value={spoilQty}
                onChange={(e) => setSpoilQty(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="spoil-reason" className="text-xs font-bold text-slate-800 block mb-1">
                Reason
              </label>
              <select
                id="spoil-reason"
                value={spoilReason}
                onChange={(e) => setSpoilReason(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2.5 text-slate-900"
              >
                {SPOILAGE_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={savingSpoil}
              className="w-full py-2.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold shadow-xs hover:bg-rose-700 disabled:opacity-60 transition cursor-pointer"
            >
              {savingSpoil ? 'Saving…' : 'Save Spoilage & Deduct Stock'}
            </button>
          </form>
        ) : null}
      </ModalSheet>
    </div>
  );
}
