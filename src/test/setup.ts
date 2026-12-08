import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { db } from '../db/dexieDb';

// Ensure browser APIs used by components/exports exist in jsdom
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

afterEach(async () => {
  cleanup();
  localStorage.clear();
  await db.transaction(
    'rw',
    [
      db.business_settings,
      db.profiles,
      db.products,
      db.production_batches,
      db.spoilage_logs,
      db.promo_deals,
      db.customers,
      db.orders,
      db.order_items,
      db.payments,
      db.expense_categories,
      db.expenses,
      db.sync_queue,
    ],
    async () => {
      await Promise.all([
        db.business_settings.clear(),
        db.profiles.clear(),
        db.products.clear(),
        db.production_batches.clear(),
        db.spoilage_logs.clear(),
        db.promo_deals.clear(),
        db.customers.clear(),
        db.orders.clear(),
        db.order_items.clear(),
        db.payments.clear(),
        db.expense_categories.clear(),
        db.expenses.clear(),
        db.sync_queue.clear(),
      ]);
    }
  );
});
