import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LogSaleForm } from '../LogSaleForm';
import { db } from '../../db/dexieDb';
import { SEED_IDS } from '../../db/seed';
import { dataRepo } from '../../services/dataRepo';
import type { Profile } from '../../types/domain';

const ownerProfile: Profile = {
  id: SEED_IDS.profiles.owner,
  full_name: 'Owner (Admin)',
  role: 'owner',
  is_active: true,
  created_at: '2026-12-01T00:00:00Z',
};

describe('LogSaleForm component', () => {
  beforeEach(async () => {
    await dataRepo.init();
    await dataRepo.saveOpeningBalances({
      openingCashNgn: 50000,
      cutoverDate: '2026-12-01',
      openingStockByProductId: {
        [SEED_IDS.products.vanilla]: 15,
        [SEED_IDS.products.strawberry]: 15,
        [SEED_IDS.products.coconut]: 15,
      },
    });
  });

  it('allows typing a customer name, selecting an existing wholesale customer, and clearing freely', async () => {
    const user = userEvent.setup();
    const existing = await dataRepo.createCustomer({
      name: 'Mama Tunde Mini-Mart',
      phone: '0809 221 4401',
      customerType: 'wholesale',
      openingDebtBfNgn: 14000,
    });

    const onSaved = vi.fn();
    render(<LogSaleForm activeProfile={ownerProfile} onSaved={onSaved} />);

    const input = await screen.findByLabelText(/Customer Name/i);
    await user.click(input);
    await user.type(input, 'Mama');

    const matchButton = await screen.findByRole('button', { name: /Mama Tunde Mini-Mart/i });
    await user.click(matchButton);

    expect(input).toHaveValue('Mama Tunde Mini-Mart');
    expect(await screen.findByText(/Existing Wholesale selected/i)).toBeInTheDocument();

    // Clear button resets input without snapping back
    await user.click(screen.getByRole('button', { name: /Clear customer/i }));
    expect(input).toHaveValue('');

    // Type a brand-new customer name and save a Part Payment order
    await user.type(input, 'Amina Bello');
    expect(await screen.findByText(/New customer “Amina Bello”/i)).toBeInTheDocument();

    // Add 2 Vanilla bottles (first '+' button in the flavor list)
    const plusButtons = screen.getAllByRole('button', { name: '+' });
    await user.click(plusButtons[0]);
    await user.click(plusButtons[0]);

    // Select Part Payment and pay ₦1,000 of ₦2,400 wholesale (since mode switched to wholesale)
    await user.click(screen.getByRole('button', { name: 'Part Payment' }));
    const partialInput = screen.getByLabelText(/Paid Now/i);
    await user.clear(partialInput);
    await user.type(partialInput, '1000');

    await user.click(screen.getByRole('button', { name: /Save Sale/i }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    const savedCustomers = await db.customers.toArray();
    const amina = savedCustomers.find((c) => c.name === 'Amina Bello');
    expect(amina).toBeDefined();
    expect(amina!.current_balance_ngn).toBeGreaterThan(0);
    // Original existing customer untouched
    expect((await db.customers.get(existing.id))?.current_balance_ngn).toBe(14000);
  });

  it('enforces exact 5/5 flavor allocation on 5-Pack Flash Sale and deducts each flavor stock', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    render(
      <LogSaleForm
        activeProfile={ownerProfile}
        initialPricingMode="promo"
        initialPromoId={SEED_IDS.promos.fivePack}
        onSaved={onSaved}
      />
    );

    // Wait for promo picker to render
    expect(await screen.findByText(/0 \/ 5 needed/i)).toBeInTheDocument();

    // Buttons with '+' are: [0] Bundle +, [1] Vanilla +, [2] Strawberry +, [3] Coconut +
    const plusButtons = screen.getAllByRole('button', { name: '+' });
    // Pick 2 Vanilla + 2 Strawberry = 4/5 -> Save must remain disabled
    await user.click(plusButtons[1]);
    await user.click(plusButtons[1]);
    await user.click(plusButtons[2]);
    await user.click(plusButtons[2]);

    const blockedBtn = screen.getByRole('button', { name: /Select 1 more flavor/i });
    expect(blockedBtn).toBeDisabled();

    // Pick 1 Coconut -> 5/5 Ready -> Save enabled
    await user.click(plusButtons[3]);
    expect(screen.getByText(/5 \/ 5 Ready/i)).toBeInTheDocument();

    const saveBtn = screen.getByRole('button', { name: /Save Sale \(₦6,500\)/i });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(13);
    expect((await db.products.get(SEED_IDS.products.strawberry))?.stock_available).toBe(13);
    expect((await db.products.get(SEED_IDS.products.coconut))?.stock_available).toBe(14);
  });
});
