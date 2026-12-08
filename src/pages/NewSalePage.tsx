import { LogSaleForm } from '../components/LogSaleForm';
import { formatNgn } from '../services/calculations';
import type { Order, Profile, ScreenId } from '../types/domain';

interface NewSalePageProps {
  activeProfile: Profile | undefined;
  initialPromoId?: string;
  onNavigate: (screen: ScreenId) => void;
  onNotify: (message: string) => void;
  onClearInitialPromo: () => void;
}

export function NewSalePage({
  activeProfile,
  initialPromoId,
  onNavigate,
  onNotify,
  onClearInitialPromo,
}: NewSalePageProps) {
  const handleSaved = (order: Order, customerName?: string) => {
    onClearInitialPromo();
    const who = customerName ? ` (${customerName})` : '';
    const suffix =
      order.balance_due_ngn > 0
        ? ` · +${formatNgn(order.balance_due_ngn)} credit`
        : ' · Paid';
    onNotify(
      `Saved ${order.order_code} · ${formatNgn(order.total_amount_ngn)}${who}${suffix}. Stock deducted!`
    );
    onNavigate('orders');
  };

  return (
    <div className="space-y-3.5">
      <div>
        <h1 className="text-base font-extrabold text-slate-900">New Offline Sale</h1>
        <p className="text-[11px] text-slate-500">
          Customer, Wholesale, or Active Promo · Paid, Part Payment, or Unpaid
        </p>
      </div>

      <LogSaleForm
        key={initialPromoId ?? 'default-sale'}
        activeProfile={activeProfile}
        initialPromoId={initialPromoId}
        initialPricingMode={initialPromoId ? 'promo' : 'retail'}
        onSaved={handleSaved}
        onGoToInventory={() => onNavigate('inventory')}
      />
    </div>
  );
}
