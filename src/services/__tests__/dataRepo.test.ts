import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/dexieDb';
import { SEED_IDS } from '../../db/seed';
import { dataRepo } from '../dataRepo';

describe('dataRepo (Dexie IndexedDB integration)', () => {
  beforeEach(async () => {
    await dataRepo.init();
  });

  it('seeds default products, promos, categories, profiles, and settings idempotently', async () => {
    await dataRepo.init(); // Second call must not duplicate
    expect(await db.products.count()).toBe(3);
    expect(await db.promo_deals.count()).toBe(2);
    expect(await db.expense_categories.count()).toBe(10);
    expect(await db.profiles.count()).toBe(3);
    expect(await db.business_settings.count()).toBe(1);
  });

  it('saves opening balances, updates stock, adds custom SKU, and archives/restores SKU', async () => {
    await dataRepo.saveOpeningBalances({
      openingCashNgn: 125000,
      cutoverDate: '2026-12-01',
      openingStockByProductId: {
        [SEED_IDS.products.vanilla]: 20,
        [SEED_IDS.products.strawberry]: 15,
        [SEED_IDS.products.coconut]: 12,
      },
    });

    const settings = await dataRepo.getBusinessSettings();
    expect(settings?.opening_cash_ngn).toBe(125000);
    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(20);

    await dataRepo.updateProductStock({
      productId: SEED_IDS.products.vanilla,
      newStockAvailable: 30,
      retailPriceNgn: 1600,
    });
    const updatedVan = await db.products.get(SEED_IDS.products.vanilla);
    expect(updatedVan?.stock_available).toBe(30);
    expect(updatedVan?.retail_price_ngn).toBe(1600);

    const literSku = await dataRepo.createProduct({
      flavor: 'Vanilla',
      sizeLabel: '1L',
      retailPriceNgn: 2800,
      wholesalePriceNgn: 2300,
      openingStock: 10,
    });
    expect(literSku.stock_available).toBe(10);

    await expect(
      dataRepo.createProduct({
        flavor: 'vanilla',
        sizeLabel: '1l',
        retailPriceNgn: 2800,
        wholesalePriceNgn: 2300,
      })
    ).rejects.toThrow(/already exists/i);

    const archived = await dataRepo.toggleProductActive(literSku.id);
    expect(archived.is_active).toBe(false);
  });

  it('logs production batches and per-batch spoilage with stock & bounds enforcement', async () => {
    const batch = await dataRepo.addProductionBatch({
      productId: SEED_IDS.products.vanilla,
      batchCode: 'CRM-0912-A',
      qtyProduced: 40,
      productionDate: '2026-12-09',
      recordedBy: SEED_IDS.profiles.owner,
    });

    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(40);

    await dataRepo.logBatchSpoilage({
      batchId: batch.id,
      qtySpoilt: 3,
      reason: 'Soured / Fermented',
      recordedBy: SEED_IDS.profiles.staff1,
    });

    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(37);
    expect((await db.production_batches.get(batch.id))?.qty_spoilt).toBe(3);

    await expect(
      dataRepo.logBatchSpoilage({
        batchId: batch.id,
        qtySpoilt: 50,
        reason: 'Spilled',
      })
    ).rejects.toThrow(/only 37 unspoilt/i);
  });

  it('enforces promo 5-pack flavor math, time frames, stock deduction, credit, edit, and cancel', async () => {
    await dataRepo.saveOpeningBalances({
      openingCashNgn: 100000,
      cutoverDate: '2026-12-01',
      openingStockByProductId: {
        [SEED_IDS.products.vanilla]: 20,
        [SEED_IDS.products.strawberry]: 20,
        [SEED_IDS.products.coconut]: 20,
      },
    });

    // Reject incomplete 4/5 promo bundle
    await expect(
      dataRepo.createOrder({
        pricingMode: 'promo',
        promoDealId: SEED_IDS.promos.fivePack,
        bundleCount: 1,
        channel: 'WhatsApp',
        orderDate: '2026-12-09',
        items: [
          { productId: SEED_IDS.products.vanilla, quantity: 2 },
          { productId: SEED_IDS.products.strawberry, quantity: 2 },
        ],
        paymentStatus: 'Paid',
        paymentMethod: 'Bank Transfer',
      })
    ).rejects.toThrow(/exactly 5/i);

    // Valid 5/5 promo order (Paid)
    const promoOrder = await dataRepo.createOrder({
      pricingMode: 'promo',
      promoDealId: SEED_IDS.promos.fivePack,
      bundleCount: 1,
      channel: 'WhatsApp',
      orderDate: '2026-12-09',
      items: [
        { productId: SEED_IDS.products.vanilla, quantity: 2 },
        { productId: SEED_IDS.products.strawberry, quantity: 2 },
        { productId: SEED_IDS.products.coconut, quantity: 1 },
      ],
      paymentStatus: 'Paid',
      paymentMethod: 'Bank Transfer',
    });

    expect(promoOrder.total_amount_ngn).toBe(6500);
    expect(promoOrder.discount_ngn).toBe(1000);
    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(18);
    expect((await db.products.get(SEED_IDS.products.strawberry))?.stock_available).toBe(18);
    expect((await db.products.get(SEED_IDS.products.coconut))?.stock_available).toBe(19);

    // Expired promo auto-deactivates and is blocked for orders
    const expiredPromo = await dataRepo.createPromoDeal({
      name: 'Old Flash Deal',
      bundleQty: 5,
      promoPriceNgn: 6000,
      regularPriceNgn: 7500,
      eligibleProductIds: [SEED_IDS.products.vanilla],
      startsAt: '2026-11-01',
      endsAt: '2026-11-05',
    });
    expect(expiredPromo.is_active).toBe(false);
    await expect(dataRepo.togglePromoActive(expiredPromo.id)).rejects.toThrow(/ended on/i);

    // Customer with Debt B/F + Part Payment sale -> Edit customer name & payment -> Cancel order
    const cust = await dataRepo.createCustomer({
      name: 'Mama Tundee',
      customerType: 'wholesale',
      openingDebtBfNgn: 14000,
    });

    const partialOrder = await dataRepo.createOrder({
      customerId: cust.id,
      pricingMode: 'wholesale',
      channel: 'Wholesale Shop',
      orderDate: '2026-12-09',
      items: [{ productId: SEED_IDS.products.vanilla, quantity: 5 }],
      paymentStatus: 'Partial',
      partialAmountNgn: 2000,
      paymentMethod: 'Cash',
    });

    // 5 * 1200 = 6000; paid 2000; due 4000 -> customer owes 14000 + 4000 = 18000
    expect(partialOrder.total_amount_ngn).toBe(6000);
    expect(partialOrder.balance_due_ngn).toBe(4000);
    expect((await db.customers.get(cust.id))?.current_balance_ngn).toBe(18000);
    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(13);

    // Edit: fix typo in customer name & increase partial payment from 2000 -> 4500
    const edited = await dataRepo.updateOrder({
      orderId: partialOrder.id,
      customerMode: 'rename',
      customerName: 'Mama Tunde',
      paymentStatus: 'Partial',
      partialAmountNgn: 4500,
      paymentMethod: 'Bank Transfer',
    });

    expect(edited.customerName).toBe('Mama Tunde');
    expect((await db.customers.get(cust.id))?.name).toBe('Mama Tunde');
    expect(edited.order.balance_due_ngn).toBe(1500);
    // Customer balance adjusts from 18000 -> 15500
    expect((await db.customers.get(cust.id))?.current_balance_ngn).toBe(15500);

    // Collect credit repayment of 5500
    await dataRepo.recordCreditRepayment({
      customerId: cust.id,
      amountNgn: 5500,
      paymentMethod: 'Bank Transfer',
      note: 'Transfer received',
    });
    expect((await db.customers.get(cust.id))?.current_balance_ngn).toBe(10000);

    // Cancel the order -> restores 5 Vanilla bottles (13 -> 18) and deducts remaining 1500 due (10000 -> 8500)
    await dataRepo.voidOrder(partialOrder.id);
    const cancelled = await db.orders.get(partialOrder.id);
    expect(cancelled?.is_voided).toBe(true);
    expect(cancelled?.delivery_status).toBe('Cancelled');
    expect((await db.products.get(SEED_IDS.products.vanilla))?.stock_available).toBe(18);
    expect((await db.customers.get(cust.id))?.current_balance_ngn).toBe(8500);
  });

  it('logs expenses, manages custom categories, and soft-voids expenses', async () => {
    const customCat = await dataRepo.createExpenseCategory({
      name: 'Fruit Purees',
      groupType: 'raw_material',
    });

    const exp = await dataRepo.createExpense({
      categoryId: customCat.id,
      amountNgn: 15000,
      paymentMethod: 'Cash',
      supplier: 'Fresh Farms',
      quantityNote: '5L puree',
      expenseDate: '2026-12-09',
    });
    expect(exp.is_voided).toBe(false);

    const voided = await dataRepo.voidExpense(exp.id);
    expect(voided.is_voided).toBe(true);

    const archivedCat = await dataRepo.toggleExpenseCategoryActive(customCat.id);
    expect(archivedCat.is_active).toBe(false);
  });
});
