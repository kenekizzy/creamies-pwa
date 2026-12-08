import { db } from './dexieDb';
import type {
  BusinessSettings,
  ExpenseCategory,
  Product,
  Profile,
  PromoDeal,
} from '../types/domain';

export const SEED_IDS = {
  settings: '00000000-0000-4000-8000-000000000001',
  profiles: {
    owner: '00000000-0000-4000-8000-000000000101',
    staff1: '00000000-0000-4000-8000-000000000102',
    staff2: '00000000-0000-4000-8000-000000000103',
  },
  products: {
    vanilla: '00000000-0000-4000-8000-000000000201',
    strawberry: '00000000-0000-4000-8000-000000000202',
    coconut: '00000000-0000-4000-8000-000000000203',
  },
  promos: {
    fivePack: '00000000-0000-4000-8000-000000000301',
    tenPack: '00000000-0000-4000-8000-000000000302',
  },
} as const;

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export async function ensureDatabaseSeeded(): Promise<void> {
  const now = new Date().toISOString();
  const today = todayIsoDate();

  await db.transaction(
    'rw',
    [db.business_settings, db.profiles, db.products, db.promo_deals, db.expense_categories],
    async () => {
      const settingsCount = await db.business_settings.count();
      if (settingsCount === 0) {
        const defaultSettings: BusinessSettings = {
          id: SEED_IDS.settings,
          business_name: 'Creamies',
          tagline: 'Fresh & Tasty',
          currency_code: 'NGN',
          opening_cash_ngn: 0,
          cutover_date: today,
          updated_at: now,
        };
        await db.business_settings.add(defaultSettings);
      }

      const profileCount = await db.profiles.count();
      if (profileCount === 0) {
        const defaultProfiles: Profile[] = [
          {
            id: SEED_IDS.profiles.owner,
            full_name: 'Owner (Admin)',
            role: 'owner',
            is_active: true,
            created_at: now,
          },
          {
            id: SEED_IDS.profiles.staff1,
            full_name: 'Chidi',
            role: 'staff',
            is_active: true,
            created_at: now,
          },
          {
            id: SEED_IDS.profiles.staff2,
            full_name: 'Blessing',
            role: 'staff',
            is_active: true,
            created_at: now,
          },
        ];
        await db.profiles.bulkAdd(defaultProfiles);
      }

      const productCount = await db.products.count();
      if (productCount === 0) {
        const defaultProducts: Product[] = [
          {
            id: SEED_IDS.products.vanilla,
            name: 'Vanilla Yoghurt',
            flavor: 'Vanilla',
            size_label: '500ml',
            retail_price_ngn: 1500,
            wholesale_price_ngn: 1200,
            opening_stock: 0,
            stock_available: 0,
            low_stock_threshold: 15,
            is_active: true,
            created_at: now,
          },
          {
            id: SEED_IDS.products.strawberry,
            name: 'Strawberry Yoghurt',
            flavor: 'Strawberry',
            size_label: '500ml',
            retail_price_ngn: 1500,
            wholesale_price_ngn: 1200,
            opening_stock: 0,
            stock_available: 0,
            low_stock_threshold: 15,
            is_active: true,
            created_at: now,
          },
          {
            id: SEED_IDS.products.coconut,
            name: 'Coconut Yoghurt',
            flavor: 'Coconut',
            size_label: '500ml',
            retail_price_ngn: 1500,
            wholesale_price_ngn: 1200,
            opening_stock: 0,
            stock_available: 0,
            low_stock_threshold: 12,
            is_active: true,
            created_at: now,
          },
        ];
        await db.products.bulkAdd(defaultProducts);
      }

      const promoCount = await db.promo_deals.count();
      if (promoCount === 0) {
        const eligibleAll = [
          SEED_IDS.products.vanilla,
          SEED_IDS.products.strawberry,
          SEED_IDS.products.coconut,
        ];
        const defaultPromos: PromoDeal[] = [
          {
            id: SEED_IDS.promos.fivePack,
            name: '5-Pack Flash Sale',
            promo_type: 'bundle',
            bundle_qty: 5,
            regular_price_ngn: 7500,
            promo_price_ngn: 6500,
            eligible_product_ids: eligibleAll,
            note: 'Mix any 5 bottles (Vanilla, Strawberry, Coconut) — Save ₦1,000',
            is_active: true,
            created_at: now,
          },
          {
            id: SEED_IDS.promos.tenPack,
            name: '10-Pack Family Deal',
            promo_type: 'bundle',
            bundle_qty: 10,
            regular_price_ngn: 15000,
            promo_price_ngn: 12500,
            eligible_product_ids: eligibleAll,
            note: 'Mix any 10 bottles (Vanilla, Strawberry, Coconut) — Save ₦2,500',
            is_active: true,
            created_at: now,
          },
        ];
        await db.promo_deals.bulkAdd(defaultPromos);
      }

      const categoryCount = await db.expense_categories.count();
      if (categoryCount === 0) {
        const defaultCategories: ExpenseCategory[] = [
          // Group A — Raw Materials Spend
          {
            id: '00000000-0000-4000-8000-000000000401',
            name: 'Fresh / Powdered Milk',
            group_type: 'raw_material',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000402',
            name: 'Starter Cultures & Sugar',
            group_type: 'raw_material',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000403',
            name: 'Vanilla, Strawberry & Coconut Flavors',
            group_type: 'raw_material',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000404',
            name: 'Bottles, Caps & Creamies Labels',
            group_type: 'raw_material',
            is_active: true,
          },
          // Group B — Operating & Other Expenses
          {
            id: '00000000-0000-4000-8000-000000000411',
            name: 'Generator Fuel & Cold Storage',
            group_type: 'operating',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000412',
            name: 'Delivery & Ice Packs',
            group_type: 'operating',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000413',
            name: 'Staff Wages',
            group_type: 'operating',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000414',
            name: 'Equipment & Maintenance',
            group_type: 'operating',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000415',
            name: 'Rent & Cleaning',
            group_type: 'operating',
            is_active: true,
          },
          {
            id: '00000000-0000-4000-8000-000000000416',
            name: 'Marketing & Misc',
            group_type: 'operating',
            is_active: true,
          },
        ];
        await db.expense_categories.bulkAdd(defaultCategories);
      }
    }
  );
}
