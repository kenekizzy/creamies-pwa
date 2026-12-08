# Implementation Plan
## Creamies ("Fresh & Tasty") — Inventory, Order, Promo, Credit & Cash Flow PWA

**Reference Specs:**
- Product Requirements: `docs/yoghurt_inventory_prd.md` (v1.2)
- UI Design & Interactive Prototype: `docs/yoghurt_pwa_design_studio.html`
- Brand Asset: `public/creamies-logo.jpeg`

---

## 1. Recommended Tech Stack

| Layer | Choice | Why It Fits Creamies |
| :--- | :--- | :--- |
| **Frontend Framework** | **React 19 + TypeScript + Vite** | Fast dev server, tiny mobile bundle, strong type safety for financial math (`₦`). |
| **Styling & Font** | **Tailwind CSS + `@fontsource/fira-sans`** | Rapid mobile-first UI matching the Creamies Sky Blue (`#1698E8` / `#0B6FB5`) palette; bundling `@fontsource/fira-sans` guarantees **Fira Sans** renders offline without Google Fonts latency. |
| **PWA & Offline Storage** | **`vite-plugin-pwa` + `Dexie.js` (IndexedDB)** | Installable on Android/iOS/Desktop home screens; stores sales, spoilage, repayments & expenses locally when internet drops and syncs automatically once online. |
| **Backend & Auth** | **Supabase (PostgreSQL + Auth + RLS)** | Relational integrity for Cash Ledger, Credit & Stock; built-in email/PIN auth & Row-Level Security for **1 Owner + 2 Staff**; generous free tier. |
| **Icons & Export** | **`lucide-react` + Native CSV Exporter** | Clean minimal icons and zero-bloat CSV exports for weekly/monthly bookkeeping. |
| **Hosting** | **Vercel or Netlify (HTTPS)** | Free HTTPS hosting (required for PWA Service Workers & home-screen installation). |

> [!TIP]
> **Local-First Mode First (Zero Blockers on Day 1)**  
> Build Phases 1–5 against `Dexie.js` (`IndexedDB`) with a clean repository interface (`src/services/dataRepo.ts`). That way you can run, test, and use the entire app immediately in your Antigravity IDE before even creating a Supabase project—then wire Supabase sync in Phase 6 cleanly.

---

## 2. Project Directory Structure

Create this folder structure inside your local Antigravity IDE workspace (`creamies-pwa/`):

```text
creamies-pwa/
├── docs/
│   ├── yoghurt_inventory_prd.md          # PRD v1.2
│   ├── yoghurt_pwa_design_studio.html    # 8-screen UI spec & interactive prototype
│   └── creamies_implementation_plan.md   # This plan
├── public/
│   ├── creamies-logo.jpeg                # Your attached Creamies brand image
│   ├── pwa-192x192.png                   # Generated app icon
│   └── pwa-512x512.png                   # Generated splash/install icon
├── supabase/
│   └── migrations/
│       └── 001_initial_schema.sql        # Tables, RPCs & Owner/Staff RLS policies
├── src/
│   ├── main.tsx                          # Loads @fontsource/fira-sans + registers SW
│   ├── App.tsx                           # Router, Auth guard, Bottom Nav & Sync Banner
│   ├── styles/
│   │   └── theme.css                     # Creamies CSS tokens & flavor badge classes
│   ├── types/
│   │   └── domain.ts                     # TypeScript interfaces for NGN domain models
│   ├── db/
│   │   ├── dexieDb.ts                    # IndexedDB schema + sync_queue table
│   │   └── seed.ts                       # Default Vanilla/Strawberry/Coconut + Categories
│   ├── services/
│   │   ├── dataRepo.ts                   # Unified local-first read/write operations
│   │   ├── syncEngine.ts                 # Flushes sync_queue to Supabase when online
│   │   ├── calculations.ts               # Pure functions: Cash Balance, Credit, Promo totals
│   │   └── csvExport.ts                  # Export Sales, Expenses & Cash Ledger to CSV
│   ├── components/
│   │   ├── BrandHeader.tsx               # Creamies splash logo + Sync status badge
│   │   ├── BottomNav.tsx                 # 5-tab mobile nav (Home, Sale, Stock, Credit, Spend)
│   │   ├── FlavorChip.tsx                # Vanilla / Strawberry / Coconut pills
│   │   ├── PromoFlavorPicker.tsx         # Enforces exact bundle count (e.g. 5/5 flavors ✓)
│   │   └── ModalSheet.tsx                # Mobile bottom-sheet wrapper
│   └── pages/
│       ├── DashboardPage.tsx             # 01: Current Cash (incl. Opening B/F), Active Promo
│       ├── NewSalePage.tsx               # 02: Customer / Wholesale / Promo Sale + Date picker
│       ├── OrdersPage.tsx                # 03: Per-sale revenue, flavor mix & delivery status
│       ├── InventoryPage.tsx             # 04: Flavor stock, Batches Built & Log Spoilage
│       ├── CreditPage.tsx                # 05: Debtors, Debt B/F & Collect ₦ repayments
│       ├── ExpensesPage.tsx              # 06: Raw Materials Spend vs Operating Expenses
│       ├── PromosPage.tsx                # 07: Admin Sales & Promo Deals manager
│       └── LedgerSetupPage.tsx           # 08: Opening Cash/Stock B/F, Cash Ledger & Team (3)
├── vite.config.ts                        # Vite + vite-plugin-pwa manifest & Workbox config
└── package.json
```

---

## 3. Database Schema (Supabase PostgreSQL)

Save the following schema in `supabase/migrations/001_initial_schema.sql` during Phase 6 (and mirror the exact same object shapes in `src/db/dexieDb.ts` from Phase 1):

```sql
-- 1. Business Settings (Supports Ongoing Business Cutover)
create table business_settings (
  id uuid primary key default gen_random_uuid(),
  business_name text not null default 'Creamies',
  tagline text not null default 'Fresh & Tasty',
  currency_code text not null default 'NGN',
  opening_cash_ngn numeric(12,2) not null default 0,
  cutover_date date not null default current_date,
  updated_at timestamptz not null default now()
);

-- 2. Users / Profiles (1 Owner + 2 Staff)
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role text not null check (role in ('owner', 'staff')),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Products (Vanilla, Strawberry, Coconut — Retail & Wholesale Prices)
create table products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  flavor text not null,
  size_label text not null default '500ml',
  retail_price_ngn numeric(12,2) not null,
  wholesale_price_ngn numeric(12,2) not null,
  opening_stock integer not null default 0,
  stock_available integer not null default 0,
  low_stock_threshold integer not null default 12,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 4. Production Batches (Simple: Built vs Spoilt — No Expiry Required)
create table production_batches (
  id uuid primary key default gen_random_uuid(),
  batch_code text not null unique,
  product_id uuid not null references products(id),
  qty_produced integer not null check (qty_produced > 0),
  qty_spoilt integer not null default 0 check (qty_spoilt >= 0),
  production_date date not null default current_date,
  notes text,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now()
);

-- 5. Per-Batch Spoilage Logs
create table spoilage_logs (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references production_batches(id),
  product_id uuid not null references products(id),
  qty_spoilt integer not null check (qty_spoilt > 0),
  reason text not null,
  recorded_by uuid references profiles(id),
  logged_at timestamptz not null default now()
);

-- 6. Admin Promotional Sales / Bundle Deals (e.g. 5 for ₦6,500 vs ₦7,500)
create table promo_deals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  promo_type text not null default 'bundle' check (promo_type in ('bundle', 'unit_discount')),
  bundle_qty integer not null check (bundle_qty > 0),
  regular_price_ngn numeric(12,2) not null,
  promo_price_ngn numeric(12,2) not null,
  eligible_product_ids uuid[] not null default '{}',
  note text,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 7. Customers (Supports Existing Debt B/F + Retail/Wholesale Type)
create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text,
  customer_type text not null default 'retail' check (customer_type in ('retail', 'wholesale')),
  address text,
  opening_debt_bf_ngn numeric(12,2) not null default 0,
  current_balance_ngn numeric(12,2) not null default 0,
  created_at timestamptz not null default now()
);

-- 8. Offline Orders
create table orders (
  id uuid primary key default gen_random_uuid(),
  order_code text not null unique,
  customer_id uuid references customers(id),
  pricing_mode text not null check (pricing_mode in ('retail', 'wholesale', 'promo')),
  promo_deal_id uuid references promo_deals(id),
  bundle_count integer default 1,
  channel text not null default 'WhatsApp',
  regular_total_ngn numeric(12,2) not null,
  discount_ngn numeric(12,2) not null default 0,
  total_amount_ngn numeric(12,2) not null,
  amount_paid_ngn numeric(12,2) not null default 0,
  balance_due_ngn numeric(12,2) not null default 0,
  payment_status text not null check (payment_status in ('Paid', 'Partial', 'Credit')),
  payment_method text,
  delivery_status text not null default 'Pending' check (delivery_status in ('Pending', 'Delivered', 'Cancelled')),
  order_date date not null default current_date,
  recorded_by uuid references profiles(id),
  is_voided boolean not null default false,
  created_at timestamptz not null default now()
);

-- 9. Order Line Items (Stores exact Vanilla / Strawberry / Coconut counts even for Promo Bundles)
create table order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  product_id uuid not null references products(id),
  quantity integer not null check (quantity > 0),
  unit_price_ngn numeric(12,2) not null,
  line_total_ngn numeric(12,2) not null
);

-- 10. Cash Inflow Payments (Upfront Sales Payments + Credit/Debt B/F Repayments)
create table payments (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers(id),
  order_id uuid references orders(id), -- nullable when repaying Debt B/F or general balance
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank Transfer', 'POS')),
  payment_type text not null check (payment_type in ('order_upfront', 'credit_repayment')),
  note text,
  paid_at timestamptz not null default now(),
  recorded_by uuid references profiles(id)
);

-- 11. Expense Categories & Expenses (Raw Materials Spend + Operating Expenses)
create table expense_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  group_type text not null check (group_type in ('raw_material', 'operating')),
  is_active boolean not null default true
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references expense_categories(id),
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  payment_method text not null check (payment_method in ('Cash', 'Bank Transfer', 'POS')),
  supplier text,
  quantity_note text,
  expense_date date not null default current_date,
  recorded_by uuid references profiles(id),
  is_voided boolean not null default false,
  created_at timestamptz not null default now()
);
```

### Role-Based Access Rules (RLS Summary)
- **Owner (`role = 'owner'`):** Full `SELECT`, `INSERT`, `UPDATE` across all tables (no hard `DELETE` on `orders`, `payments`, or `expenses` — use `is_voided = true` for audit integrity).
- **2 Staff (`role = 'staff'`):**
  - `SELECT` on `products`, `production_batches`, `promo_deals` (active), `customers`, `orders`, `order_items`, `expense_categories`.
  - `INSERT` on `orders`, `order_items`, `payments`, `production_batches`, `spoilage_logs`, `expenses`.
  - `UPDATE` delivery status on `orders` only.
  - **Blocked** from `UPDATE`/`INSERT` on `business_settings`, `promo_deals`, `products` (pricing), and blocked from reading full owner cash-outflow totals / `expenses` history if restricted.

---

## 4. Offline-First Sync Architecture

Because offline orders and staff entries happen on mobile phones with intermittent data, every write uses **client-generated UUIDs** and an **idempotent sync queue** so two staff cannot overwrite each other's stock counts:

```mermaid
sequenceDiagram
    participant U as Owner / Staff Phone
    participant IDB as Dexie (IndexedDB)
    participant Q as Sync Queue
    participant SB as Supabase PostgreSQL

    U->>IDB: Save Order (5-Pack Promo: 2 Van, 2 Str, 1 Coc)
    IDB->>IDB: Optimistically deduct local flavor stock & update credit
    IDB->>Q: Enqueue atomic mutation {id: uuid, type: "CREATE_ORDER", payload}
    IDB-->>U: Instant UI confirmation ("Saved")

    alt Online or Back Online
        Q->>SB: Call idempotent RPC (upsert by client UUID + atomic stock delta)
        SB-->>Q: 200 OK + fresh server snapshot
        Q->>IDB: Mark queued item synced & refresh local state
    end
```

> [!IMPORTANT]
> **Preventing Stock Overwrites Between 2 Staff:** Never push `stock_available = 33` as an absolute overwrite from a phone. Always push the **delta event** (`CREATE_ORDER` with `order_items`, `ADD_BATCH`, or `LOG_SPOILAGE`) and let PostgreSQL apply `stock_available = stock_available - qty` inside an atomic database transaction keyed by the event UUID (so retries never double-deduct).

---

## 5. Phased Implementation Roadmap

### Phase 1: Project Scaffold, Creamies Theme & PWA Shell
- Initialize Vite + React + TypeScript project (`npm create vite@latest . -- --template react-ts`).
- Install dependencies: `tailwindcss`, `lucide-react`, `dexie`, `dexie-react-hooks`, `@fontsource/fira-sans`, `vite-plugin-pwa`.
- Configure `theme.css` with Creamies Sky Blue (`#1698E8`), Deep Splash (`#0B6FB5`), Ice Canvas (`#F2F9FE`), flavor badges (Vanilla, Strawberry, Coconut), and `Fira Sans` + `tabular-nums`.
- Configure `vite-plugin-pwa` manifest (`name: "Creamies — Fresh & Tasty"`, `theme_color: "#1698E8"`, `display: "standalone"`).
- Set up `dexieDb.ts` + initial seed data (Vanilla, Strawberry, Coconut at `₦1,500` retail / `₦1,200` wholesale; *5-Pack Flash Sale* `₦6,500` vs `₦7,500`; Raw Material & Operating expense categories).
- Build `BrandHeader`, `BottomNav`, and responsive mobile-first shell.

### Phase 2: Ongoing Business Onboarding, Inventory, Batches & Spoilage
- Build **Opening Balances Setup** (`Opening Cash B/F`, `Cutover Date`, `Opening Stock` per flavor).
- Build **Inventory & Batches** (`04`):
  - Live available stock per flavor (`Vanilla`, `Strawberry`, `Coconut`) showing Retail & Wholesale rates and low-stock indicators.
  - **`+ New Batch`** bottom sheet (adds production batch without expiry fields and increments stock).
  - **`Log Spoilage`** bottom sheet on each batch (records units spoilt + reason, increments batch `qty_spoilt`, and deducts from flavor `stock_available`).

### Phase 3: Admin Sales Promos & Offline Order Entry
- Build **Sales & Promos Manager** (`07`):
  - Owner creates new bundle or unit promos (e.g., *5 Yoghurts for `₦6,500`*, *10-Pack for `₦12,500`*) and toggles deals **Live / Paused**.
- Build **New Sale** (`02`):
  - Editable **Order Date** (supports backdating).
  - Customer selector (auto-sets Retail vs. Wholesale) + 3-way toggle (**Customer** · **Wholesale** · **Promo Sale**).
  - **`PromoFlavorPicker`**: when **Promo Sale** is active, choose bundle count (`1×`, `2×`) and require exact **Vanilla / Strawberry / Coconut** counts (`5 / 5 ✓ Ready`) before allowing Save.
  - Payment capture: **Paid / Partial / On Credit** + **Cash / Bank Transfer / POS**.
  - Atomic save: creates `order` + per-flavor `order_items`, deducts each flavor's stock, records upfront `payment` (if `amount_paid > 0`), and increments customer balance (if `balance_due > 0`).
- Build **Orders & Sales History** (`03`): filter by payment status, display flavor breakdown chips, promo savings, amount made per sale, and toggle delivery status (`Pending` ↔ `Delivered`).

### Phase 4: Customers, Existing Debt (B/F) & Credit Repayments
- Build **Customers & Credit** (`05`):
  - List all customers with Retail/Wholesale tags, `Debt B/F` indicator, and live balance owed; filter by **Owing Money**.
  - **`+ Add Existing Debt (B/F)`** modal for bringing forward pre-existing debtors from before the app.
  - Customer detail drawer showing chronological credit history (`Debt B/F`, credit/partial orders, repayments).
  - **`Collect ₦`** repayment modal: records Cash/Transfer/POS payment, reduces customer balance, and creates a real **Cash Inflow** entry.

### Phase 5: Expenses (Raw Materials vs. Operating), Cash Flow Dashboard & Exports
- Build **Expenses & Outflow** (`06`):
  - Clear split between **Raw Materials Spend** (*Milk, Vanilla/Strawberry/Coconut Flavors, Cultures/Sugar, Bottles/Caps/Labels*) and **Operating Expenses** (*Fuel/Cold Storage, Delivery, Staff Wages, Equipment, Misc*).
  - Editable expense date + custom category management.
- Build **Dashboard** (`01`) & **Cash Ledger / Setup / Team** (`08`):
  - True Cash Balance = `Opening Cash B/F + Cash Inflow (Paid Sales + Credit Repayments) − Cash Outflow (Raw Materials + Operating)`.
  - Period filters (`Today`, `This Week`, `This Month`, `Custom Range`), flavor sales summary, Active Promo quick-sell card, and **CSV Export** for Sales, Expenses & Cash Ledger.
  - Built-in local Role Switcher during dev (`Owner`, `Staff 1`, `Staff 2`) to verify permissions before connecting Supabase.

### Phase 6: Supabase Cloud Sync, Auth (1 Owner + 2 Staff) & Deployment
- Create Supabase project and run `supabase/migrations/001_initial_schema.sql` + RLS policies + atomic RPC functions (`rpc_create_order`, `rpc_log_spoilage`, `rpc_record_repayment`).
- Provision 3 accounts (**1 Owner + 2 Staff**) with role-guarded UI and offline session persistence.
- Connect `syncEngine.ts` to flush `sync_queue` automatically when online and display live sync badge (`Synced` / `Offline (N queued)`).
- Deploy to Vercel/Netlify over HTTPS and test **"Add to Home Screen"** on Owner's and 2 Staff's smartphones.

---

## 6. Verification Checklist (Must Pass Before Launch)

1. **Promo Sale + Flavor Math:** Sell 1× *5-Pack Flash Sale (`₦6,500` vs `₦7,500`)* with `2 Vanilla, 2 Strawberry, 1 Coconut` → Save blocked at `4/5`, enabled at `5/5`; saving deducts `−2 Vanilla`, `−2 Strawberry`, `−1 Coconut`, records `₦6,500` revenue and `₦1,000` promo discount.
2. **Sales vs. Cash Separation:** Create a `₦6,500` **On Credit** order → `Total Sales` increases by `₦6,500`, `Cash Inflow` changes by `₦0`, `Credit Owed` increases by `₦6,500`. Collect `₦4,000` repayment later → `Credit Owed` drops to `₦2,500` and `Cash Inflow` increases by `₦4,000`.
3. **Ongoing Business Continuity:** Set `Opening Cash B/F = ₦125,000`, add customer with `Debt B/F = ₦14,000`, backdate an expense to last week → `Current Cash Balance` reflects Opening Cash + Inflows − Outflows accurately.
4. **Per-Batch Spoilage:** Log `3` spoilt bottles on `CRM-0612-A` (Vanilla) → batch shows `Spoilt: 3` and Vanilla available stock drops by `3`.
5. **Offline Resilience:** Enable browser DevTools **Offline** mode, log a sale + spoilage + expense, refresh the page (data persists in IndexedDB), toggle back **Online** → all 3 queued items sync to Supabase with zero duplicates.
6. **Role Permissions:** Log in as Staff 1 → can take Customer/Wholesale/Promo orders, collect repayments, and log batches/spoilage; cannot create/pause promos, edit Opening Cash, or view Owner Net Cash totals.

---

## 7. Quick-Start Guide for Your Antigravity IDE

Follow these 3 steps on your computer to start building right away:

### Step 1: Create Your Project Folder & Add Docs
Create a folder named `creamies-pwa` and place these files inside it:
- `creamies-pwa/docs/yoghurt_inventory_prd.md`
- `creamies-pwa/docs/yoghurt_pwa_design_studio.html`
- `creamies-pwa/docs/creamies_implementation_plan.md`
- `creamies-pwa/public/creamies-logo.jpeg`

### Step 2: Open `creamies-pwa` in Antigravity IDE
Open the folder in Antigravity IDE and open the Agent chat.

### Step 3: Paste This Starter Prompt in Antigravity IDE
> Read `docs/yoghurt_inventory_prd.md`, `docs/creamies_implementation_plan.md`, and inspect the UI design and colors in `docs/yoghurt_pwa_design_studio.html`.
>
> Start implementing **Phase 1 & Phase 2** of the **Creamies ("Fresh & Tasty")** offline-first PWA using React, TypeScript, Vite, Tailwind CSS, `@fontsource/fira-sans`, `vite-plugin-pwa`, and `Dexie.js` (IndexedDB). Match the Creamies Sky Blue (`#1698E8` / `#0B6FB5`) theme, `Fira Sans` typography, and NGN (`₦`) formatting from the design prototype. After Phase 2 builds cleanly and passes checks, stop for my review before moving to Phase 3.
