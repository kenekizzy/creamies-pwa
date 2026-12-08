import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

// Force deterministic offline-first local mode in App UI tests so tests never touch live Supabase
vi.mock('../services/supabaseClient', () => ({
  isSupabaseConfigured: false,
  supabase: null,
  getCachedAuthProfile: () => null,
  setCachedAuthProfile: () => {},
  fetchAuthenticatedProfile: async () => ({ profile: null }),
}));

import { App } from '../App';
import { db } from '../db/dexieDb';
import { SEED_IDS } from '../db/seed';
import { dataRepo } from '../services/dataRepo';

describe('Creamies PWA end-to-end UI flows (all 8 screens + RBAC)', () => {
  it('supports Opening Balances, Stock Updates, Batches, Spoilage, and Custom SKU in Inventory', async () => {
    const user = userEvent.setup();
    render(<App />);

    // Dashboard loads with seeded Creamies flavors
    expect(await screen.findByText(/Current Cash Balance/i)).toBeInTheDocument();

    // 1. Setup: edit Opening Cash B/F & Opening Stock
    await user.click(screen.getByRole('button', { name: /Setup/i }));
    expect(
      await screen.findByRole('heading', { name: /Ledger, Setup & Team/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Edit$/i }));
    const openCashInput = await screen.findByLabelText(/Opening Cash B\/F/i);
    await user.clear(openCashInput);
    await user.type(openCashInput, '125000');

    const vanOpenInput = screen.getByLabelText(/Vanilla opening stock/i);
    await user.clear(vanOpenInput);
    await user.type(vanOpenInput, '20');
    await user.click(screen.getByRole('button', { name: /Save Opening Setup/i }));

    await waitFor(() => {
      expect(screen.getAllByText('₦125,000').length).toBeGreaterThan(0);
    });

    // 2. Inventory: add a batch and log spoilage
    await user.click(screen.getByRole('button', { name: 'Stock' }));
    expect(await screen.findByText(/Inventory & Batches/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Batch$/i }));
    const qtyInput = await screen.findByLabelText(/Quantity Produced/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '30');
    await user.click(screen.getByRole('button', { name: /Add Batch to Chiller Stock/i }));

    // Vanilla stock is now 20 + 30 = 50
    await waitFor(async () => {
      expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(50);
    });

    // Log 2 spoilt bottles on that batch
    const spoilBtn = await screen.findByRole('button', { name: /Log Spoilage/i });
    await user.click(spoilBtn);
    const spoilQty = await screen.findByLabelText(/Units Spoilt/i);
    await user.clear(spoilQty);
    await user.type(spoilQty, '2');
    await user.click(screen.getByRole('button', { name: /Save Spoilage & Deduct Stock/i }));

    await waitFor(async () => {
      expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(48);
    });

    // Add a custom 1L flavor SKU
    await user.click(screen.getByRole('button', { name: /Flavor \/ Size/i }));
    await user.type(await screen.findByLabelText(/Flavor Name/i), 'Mango');
    await user.click(screen.getByRole('button', { name: /Add to Creamies Catalog/i }));

    expect(await screen.findByText('Mango')).toBeInTheDocument();
  });

  it('supports Credit Debt B/F, logging sales under Credit, editing customer/payment, repayments, and cancelling orders', async () => {
    const user = userEvent.setup();
    await dataRepo.init();
    await dataRepo.saveOpeningBalances({
      openingCashNgn: 100000,
      cutoverDate: '2026-12-01',
      openingStockByProductId: {
        [SEED_IDS.products.vanilla]: 25,
        [SEED_IDS.products.strawberry]: 25,
        [SEED_IDS.products.coconut]: 25,
      },
    });

    render(<App />);
    expect(await screen.findByText(/Current Cash Balance/i)).toBeInTheDocument();

    // Navigate to Credit tab
    await user.click(screen.getByRole('button', { name: 'Credit' }));
    expect(await screen.findByText(/Customers & Credit/i)).toBeInTheDocument();

    // Add customer with Debt B/F = ₦14,000
    await user.click(screen.getByRole('button', { name: /\+ Debt B\/F/i }));
    await user.type(await screen.findByLabelText(/Customer Name/i), 'Kemi Okafor');
    const debtInput = screen.getByLabelText(/Existing Unpaid Debt B\/F/i);
    await user.clear(debtInput);
    await user.type(debtInput, '14000');
    await user.click(screen.getByRole('button', { name: /Save Customer/i }));

    expect(await screen.findByText('Kemi Okafor')).toBeInTheDocument();
    expect(screen.getAllByText('₦14,000').length).toBeGreaterThan(0);

    // Log an Unpaid (Credit) sale directly from Kemi's customer card under Credit
    const logSaleButtons = screen.getAllByRole('button', { name: /^Log Sale$/i });
    await user.click(logSaleButtons[1]);
    const dialog = await screen.findByRole('dialog');
    const dialogScope = within(dialog);
    const plusButtons = dialogScope.getAllByRole('button', { name: '+' });
    await user.click(plusButtons[0]); // 1 Vanilla = ₦1,500
    await user.click(plusButtons[0]); // 2 Vanilla = ₦3,000
    await user.click(dialogScope.getByRole('button', { name: /Save Sale/i }));

    // Customer owes 14000 + 3000 = ₦17,000 and Vanilla dropped 25 -> 23
    await waitFor(async () => {
      expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(23);
    });
    expect((await screen.findAllByText('₦17,000')).length).toBeGreaterThan(0);

    // Edit the logged sale: rename Kemi Okafor -> Kemi Ade and record ₦1,000 partial payment
    await user.click(screen.getByRole('button', { name: /^Edit$/i }));
    const editDialog = await screen.findByRole('dialog');
    const editScope = within(editDialog);
    const nameInput = editScope.getByRole('textbox', { name: /Customer Name/i });
    await user.clear(nameInput);
    await user.type(nameInput, 'Kemi Ade');
    await user.click(editScope.getByRole('button', { name: 'Part Payment' }));
    const amtPaidInput = editScope.getByLabelText(/Amount Paid/i);
    await user.clear(amtPaidInput);
    await user.type(amtPaidInput, '1000');
    await user.click(editScope.getByRole('button', { name: /Save Sale Changes/i }));

    // Customer is now renamed to Kemi Ade and owes 14000 + 2000 = ₦16,000
    await waitFor(() => {
      expect(screen.getAllByText('Kemi Ade').length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText('₦16,000').length).toBeGreaterThan(0);

    // Cancel the order -> returns 2 Vanilla bottles (23 -> 25) and removes ₦2,000 due (16000 -> 14000)
    await user.click(screen.getByRole('button', { name: /^Cancel$/i }));
    const cancelDialog = await screen.findByRole('dialog');
    await user.click(within(cancelDialog).getByRole('button', { name: /Confirm Cancel/i }));

    await waitFor(async () => {
      expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(25);
    });
    expect((await screen.findAllByText('₦14,000')).length).toBeGreaterThan(0);

    // Collect ₦4,000 repayment on Debt B/F -> balance drops to ₦10,000
    await user.click(screen.getByRole('button', { name: /Collect ₦/i }));
    const repayDialog = await screen.findByRole('dialog');
    const repayAmt = within(repayDialog).getByLabelText(/Amount Paid/i);
    await user.clear(repayAmt);
    await user.type(repayAmt, '4000');
    await user.click(within(repayDialog).getByRole('button', { name: /Save Repayment/i }));

    expect((await screen.findAllByText('₦10,000')).length).toBeGreaterThan(0);
  });

  it('supports editing ongoing promo deals, logging/voiding expenses, and enforcing Staff RBAC', async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(await screen.findByText(/Current Cash Balance/i)).toBeInTheDocument();

    // 1. Edit ongoing 5-Pack Flash Sale pricing & note
    await user.click(await screen.findByRole('button', { name: /Promos \(2\)/i }));
    expect(await screen.findByText(/Current Sales & Promos/i)).toBeInTheDocument();

    const editBtns = screen.getAllByRole('button', { name: /^Edit$/i });
    await user.click(editBtns[0]);
    const promoDialog = await screen.findByRole('dialog');
    const priceInput = within(promoDialog).getByLabelText(/Sale Price/i);
    await user.clear(priceInput);
    await user.type(priceInput, '6200');
    await user.click(within(promoDialog).getByRole('button', { name: /Save Deal Changes/i }));

    expect(await screen.findByText('₦6,200')).toBeInTheDocument();

    // 2. Log an expense & void it as Owner
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    expect(await screen.findByText(/Expenses & Outflow/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Expense$/i }));
    const expDialog = await screen.findByRole('dialog');
    await user.type(within(expDialog).getByLabelText(/Amount \(₦\)/i), '18000');
    await user.click(within(expDialog).getByRole('button', { name: /Save Cash Outflow/i }));

    expect(await screen.findByText('−₦18,000')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Void expense/i }));
    const voidDialog = await screen.findByRole('dialog');
    await user.click(within(voidDialog).getByRole('button', { name: /Confirm Void/i }));

    expect(await screen.findByRole('button', { name: /Voided \(1\)/i })).toBeInTheDocument();

    // 3. Switch to Staff 1 (Chidi) and verify Owner-only controls/totals are hidden
    await user.click(screen.getByRole('button', { name: /Setup/i }));
    await user.click(await screen.findByRole('button', { name: /Chidi/i }));

    // Go Home as Staff: Cash Balance hero is replaced by Staff Access card
    await user.click(screen.getByRole('button', { name: 'Home' }));
    expect(await screen.findByText(/Staff Access/i)).toBeInTheDocument();
    expect(screen.queryByText(/Current Cash Balance/i)).not.toBeInTheDocument();

    // Promos as Staff: cannot create or edit promos
    await user.click(await screen.findByRole('button', { name: /Promos \(2\)/i }));
    expect(screen.queryByRole('button', { name: /New Promo/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Edit$/i })).not.toBeInTheDocument();

    // Spend as Staff: Total Cash Outflow hidden
    await user.click(screen.getByRole('button', { name: 'Spend' }));
    expect(screen.queryByText(/Total Cash Outflow/i)).not.toBeInTheDocument();
  });
});
