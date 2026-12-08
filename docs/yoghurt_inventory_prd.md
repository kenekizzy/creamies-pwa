# Product Requirements Document (PRD)
## Creamies ("Fresh & Tasty") — Inventory, Order, Promo, Credit & Cash Flow PWA

**Version:** 1.2 (Brand Theme, Existing Business Support & Promo Sales Update)  
**Brand Identity:** **Creamies — Fresh & Tasty** (Creamies Sky Blue `#1BA3F0` / Deep Blue `#0B6FB5` on Crisp White `#FFFFFF` & Ice Tint `#F2F9FE`)  
**Typography:** **Fira Sans** (with tabular numerals for NGN amounts)  
**Currency:** Nigerian Naira (NGN / `₦`)  
**Platform:** Progressive Web App (PWA — Mobile-First, Installable, Offline-Capable)  
**Target Stage:** Phase 1 (MVP)

---

## 1. Executive Summary & Goals

### 1.1 Background
**Creamies** is an established, ongoing yoghurt business selling **Vanilla**, **Strawberry**, and **Coconut** yoghurt through offline channels (walk-in, phone calls, WhatsApp, and wholesale resellers). Because the business has already been operating for a while, the system must support **starting with existing balances** (cash on hand, current chiller stock, and existing customer credit balances brought forward) rather than assuming a brand-new `₦0` launch.

Additionally, Creamies runs promotional sales (for example, selling **5 yoghurts for `₦6,500`** instead of the regular **`₦7,500`**), and staff must be able to take orders under an active promo while specifying the **exact flavor breakdown** (**Vanilla**, **Strawberry**, or **Coconut**) so stock and flavor reporting stay accurate.

### 1.2 Vision
Build a fast, reliable, brand-matched **Progressive Web App (PWA)** for the Owner and 2 Staff that works on smartphones and desktops—even offline—as the single source of truth for:
1. **Ongoing Business Continuity:** Opening cash balance, opening stock per flavor, brought-forward customer credit (`Balance B/F`), and backdated entry support.
2. **Finished Yoghurt Inventory:** Simple stock counts per flavor/size, production batches built, and per-batch spoilage logging (no expiry tracking in Phase 1).
3. **Offline Orders with Customer, Wholesale & Promo Pricing:** Including Admin-created sales deals (e.g., *5 for `₦6,500`*) that capture exact **Vanilla / Strawberry / Coconut** counts.
4. **Customer Credit Management:** Tracking both existing debts (`B/F`) and new credit/partial orders, plus repayments.
5. **Cash Flow Tracking:** Actual cash inflows (sales + repayments) vs. cash outflows (**Raw Materials Spend** + **Operating Expenses**), all in **NGN (`₦`)**.

---

## 2. Target Users & Roles

Built for a lean 3-person operation (**1 Owner/Admin + 2 Staff**):

| Role | Seats | Primary Responsibilities | Permissions |
| :--- | :--- | :--- | :--- |
| **Owner / Admin** | 1 | Sets opening balances, creates & toggles active **Sales / Promos**, sets retail & wholesale prices, logs raw material & operating expenses, manages credit, reconciles cash, manages the 2 staff accounts. | Full access to all modules, promo creation, opening balance setup, cash flow totals, exports, and staff accounts. |
| **Staff** | 2 | Takes offline orders (Customer, Wholesale, or Active Promo with flavor selection), marks deliveries, collects payments & credit repayments, logs production batches built and units spoilt. | Can record orders (using active promos), deliveries, repayments, batches, and spoilage; cannot create/edit promos, modify opening balances, delete financial records, or view owner-only net cash/expense totals. |

---

## 3. Functional Requirements (MVP Scope)

### 3.1 Module 1: Ongoing Business Onboarding & Opening Balances
Designed specifically so an already-operating business can start cleanly on Day 1 without losing continuity:
- **Opening Cash Balance (`₦`):** Admin enters current business cash/bank balance as of the cutover date. Dashboard calculates **Current Cash Position = Opening Cash + Cash Inflows − Cash Outflows**.
- **Opening Stock per Flavor:** Admin enters existing bottles already in stock for **Vanilla**, **Strawberry**, and **Coconut** (without needing to fabricate fake production batches).
- **Brought-Forward Customer Credit (`Balance B/F`):** Admin can add existing customers along with any pre-existing unpaid balance they already owe from before the app was introduced. Collecting a repayment reduces their `B/F` balance and logs real cash inflow.
- **Backdated Entry Support:** Every order, batch, repayment, and expense includes an editable **Date** field so staff/admin can record earlier sales or catch up on past days seamlessly.

### 3.2 Module 2: Product Catalog, Simple Batches & Per-Batch Spoilage
- **Product Catalog (SKUs):**
  - Core flavors: **Vanilla**, **Strawberry**, and **Coconut** (extensible to new flavors/sizes anytime, e.g., `500ml`, `1L`).
  - **Dual Base Pricing per SKU (`₦`):**
    - **Customer (Retail) Price** (e.g., `₦1,500` per 500ml → `5 = ₦7,500`)
    - **Wholesale Price** (e.g., `₦1,200` per 500ml)
  - **Low-Stock Threshold** and **Active/Archived** toggle.
- **Simple Production Batches (No Expiry Tracking in Phase 1):**
  - Log a batch built: **Batch Code** (e.g., `BATCH-0612-A`), **Flavor/Product**, **Quantity Produced**, **Date**, and optional note. Immediately increases available stock.
- **Per-Batch Spoilage Logging:**
  - One-tap **"Log Spoilage"** on any batch to document **how many units spoilt from that batch** plus reason (*Soured*, *Leaking seal*, *Spilled*, *Cooling issue*).
  - Automatically deducts spoilt units from available stock and displays `Built` vs. `Spoilt` per batch.

### 3.3 Module 3: Admin Sales & Promotions Manager ("Current Sales")
Allows the Admin to launch, edit, or pause active sales promotions that staff can immediately apply when taking orders:
- **Supported Promo Types:**
  - **Mix-and-Match Bundle Deal:** e.g., **"5-Pack Flash Sale"** — Buy **5 yoghurts** (any mix of **Vanilla**, **Strawberry**, **Coconut**) for **`₦6,500`** (Regular: `₦7,500` · Save `₦1,000`).
  - **Multi-Pack / Party Bundle:** e.g., **"10-Pack Party Bundle"** — Buy **10 yoghurts** for **`₦12,500`** (Regular: `₦15,000`).
  - **Per-Unit Promo Price:** e.g., **"Weekend Special"** — `₦1,300` per bottle instead of `₦1,500`.
- **Promo Configuration Fields:**
  - Promo Name, Type (`Bundle` or `Unit Discount`), Required Quantity (e.g., `5`), Promo Price (`₦6,500`), Eligible Flavors (`Vanilla`, `Strawberry`, `Coconut`), Active/Paused Toggle, and Optional Start/End Date.
- **Automatic Flavor Enforcement on Promo Orders:**
  - Whenever an order uses a bundle promo (e.g., 1× *5 for `₦6,500`*, or 2× bundles = 10 bottles for `₦13,000`), the order form displays a **Flavor Allocation Picker** (**Vanilla**, **Strawberry**, **Coconut**) with a live counter (e.g., `5 / 5 flavors selected`).
  - The order cannot be saved until the flavor quantities equal the exact bundle quantity, guaranteeing accurate stock deduction per flavor and exact flavor sales tracking.

### 3.4 Module 4: Offline Order Recording & Per-Sale Revenue Tracking
- **Quick Order Entry (3 Pricing Modes):**
  - **Customer (Retail)** · **Wholesale** · **Active Sale / Promo**
  - Customer selector auto-defaults to Retail or Wholesale based on customer type (with one-tap override or switch to an active Promo).
  - Order Channel (`Walk-in`, `WhatsApp`, `Phone`, `Wholesale Shop`) + editable **Order Date** (supports backdating).
  - Clear display of **Regular Value**, **Promo Savings** (if applicable), **Final Amount Made on Sale (`₦`)**, **Cash Paid Now (`₦`)**, and **Credit Balance (`₦`)**.
- **Payment Capture:**
  - `Paid in Full` · `Partial Payment` · `On Credit (Unpaid)`
  - Payment methods in NGN: `Cash`, `Bank Transfer`, `POS`.
- **Order & Delivery Tracking:** `Pending`, `Delivered`, `Cancelled`.

### 3.5 Module 5: Customer Directory & Credit Management
- Customer profiles with **Type (`Retail` / `Wholesale`)**, phone, address, **Brought-Forward Debt (`Balance B/F`)**, and live **Total Balance Owed (`₦`)**.
- Chronological credit ledger showing `Balance B/F`, credit/partial orders, and repayments.
- One-tap **Collect `₦`** repayment modal (Cash / Bank Transfer / POS) that lowers customer debt and adds actual Cash Inflow on the payment date.

### 3.6 Module 6: Expense Tracking (Raw Materials Spend & Business Outflows)
Tracks money spent on raw materials (spend-only in Phase 1, no raw-material inventory count) plus all other operating expenses:
- **Group A — Raw Materials Spend:** Fresh/Powdered Milk, Starter Cultures, Sugar/Sweeteners, Vanilla/Strawberry/Coconut Flavors & Fruits, Bottles/Cups/Lids/Labels.
- **Group B — Operating & Other Expenses:** Generator Fuel & Power/Cold Storage, Delivery & Ice Packs, Staff Wages (2 Staff), Equipment & Maintenance, Rent & Cleaning, Marketing & Misc.
- Custom category management, supplier/quantity note, payment method, and editable expense date.

### 3.7 Module 7: Cash Flow Ledger & Business Dashboard
- **True Cash Position:** `Opening Cash (B/F) + Cash Inflow (Paid Sales + Credit Repayments) − Cash Outflow (Raw Materials + Operating)`.
- **Sales vs. Cash Separation:** Credit sales count toward **Total Sales Made**, while **Cash Inflow** only reflects money actually received.
- **Flavor & Promo Insights:** Units sold by flavor (**Vanilla**, **Strawberry**, **Coconut**), promo orders count & discounts given, per-sale revenue list, batch spoilage summary, and **CSV/PDF export**.

---

## 4. Conceptual Data Model
```mermaid
erDiagram
    USERS ||--o{ ORDERS : "records"
    USERS ||--o{ EXPENSES : "records"
    PRODUCTS ||--o{ PRODUCTION_BATCHES : "produced in"
    PRODUCTION_BATCHES ||--o{ SPOILAGE_LOGS : "records spoilage"
    PRODUCTS ||--o{ ORDER_ITEMS : "deducts flavor stock"
    PROMO_DEALS ||--o{ ORDERS : "applied to"
    CUSTOMERS ||--o{ ORDERS : "places"
    CUSTOMERS ||--o{ PAYMENTS : "makes"
    ORDERS ||--|{ ORDER_ITEMS : "contains flavor lines"
    ORDERS ||--o{ PAYMENTS : "settled by"
    EXPENSE_CATEGORIES ||--o{ EXPENSES : "categorizes"

    BUSINESS_SETTINGS {
        uuid id PK
        decimal opening_cash_ngn
        date cutover_date
        string currency_code
    }

    USERS {
        uuid id PK
        string name
        string role
        boolean is_active
    }

    PRODUCTS {
        uuid id PK
        string flavor
        string size_label
        decimal retail_price_ngn
        decimal wholesale_price_ngn
        int opening_stock
        int stock_available
        int low_stock_threshold
        boolean is_active
    }

    PROMO_DEALS {
        uuid id PK
        string name
        string promo_type
        int bundle_qty
        decimal promo_price_ngn
        decimal regular_price_ngn
        string eligible_flavors
        boolean is_active
    }

    PRODUCTION_BATCHES {
        uuid id PK
        uuid product_id FK
        string batch_code
        int qty_produced
        int qty_spoilt
        date production_date
    }

    SPOILAGE_LOGS {
        uuid id PK
        uuid batch_id FK
        int qty_spoilt
        string reason
        uuid recorded_by FK
        datetime logged_at
    }

    CUSTOMERS {
        uuid id PK
        string name
        string phone
        string customer_type
        decimal opening_debt_bf_ngn
        decimal current_balance_ngn
    }

    ORDERS {
        uuid id PK
        uuid customer_id FK
        uuid promo_deal_id FK
        uuid recorded_by FK
        string pricing_mode
        string channel
        decimal regular_total_ngn
        decimal discount_ngn
        decimal total_amount_ngn
        decimal amount_paid_ngn
        decimal balance_due_ngn
        string payment_status
        string delivery_status
        datetime order_date
    }

    ORDER_ITEMS {
        uuid id PK
        uuid order_id FK
        uuid product_id FK
        int quantity
        decimal unit_price_ngn
        decimal line_total_ngn
    }

    PAYMENTS {
        uuid id PK
        uuid customer_id FK
        uuid order_id FK
        decimal amount_ngn
        string payment_method
        string payment_type
        datetime paid_at
    }

    EXPENSE_CATEGORIES {
        uuid id PK
        string name
        string group_type
    }

    EXPENSES {
        uuid id PK
        uuid category_id FK
        uuid recorded_by FK
        decimal amount_ngn
        string supplier
        string quantity_note
        string payment_method
        datetime expense_date
    }
```

---

## 5. Design System & PWA Requirements
- **Brand Theme:** Matches **Creamies — Fresh & Tasty** logo: Creamies Sky Blue (`#1BA3F0`), Deep Action Blue (`#0B6FB5`), Ice Blue Canvas (`#F2F9FE`), Pure White Cards (`#FFFFFF`), Dark Charcoal Text (`#111827`).
- **Font Family:** **Fira Sans** (`400`, `500`, `600`, `700`) with `font-variant-numeric: tabular-nums` on all `₦` currency values.
- **PWA Capabilities:** Installable on Android/iOS/Desktop, offline-first via Service Worker + `IndexedDB` (`Dexie.js`), automatic background sync, and Role-Based Access Control (1 Owner + 2 Staff).

---

## 6. Screen Inventory (8 Screens)
1. **Dashboard (Home):** Current Cash Balance (including Opening Cash B/F), Cash In vs. Out (Raw Materials vs. Other), Active Promo shortcut, Unpaid Credit total, Vanilla/Strawberry/Coconut stock snapshot.
2. **New Sale / Order:** 3-mode selector (**Customer** · **Wholesale** · **Active Promo**), flavor allocation picker (**Vanilla / Strawberry / Coconut**) for promo bundles (e.g., *5 for `₦6,500`*), Paid/Partial/Credit split, and editable Order Date.
3. **Orders & Sales History:** Per-sale revenue (`₦`), flavor breakdown, promo savings tag, payment & delivery status.
4. **Inventory, Batches & Spoilage:** Available stock for Vanilla, Strawberry & Coconut (including opening stock), Production Batches Built, `+ New Batch`, and `Log Spoilage` per batch.
5. **Customers & Credit Ledger:** Retail/Wholesale customers, `Balance B/F` (pre-existing debts) + new credit, `+ Add Existing Debtor`, and `Collect ₦`.
6. **Expenses & Raw Materials:** Raw Material Spend vs. Operating Expenses, category breakdown, `+ Log Expense` with date picker.
7. **Sales & Promos (Admin):** Create, toggle, and track active promotional deals (e.g., *5 Yoghurts for `₦6,500`*, *10-Pack for `₦12,500`*).
8. **Cash Ledger, Opening Setup & Team:** Edit Opening Cash & Opening Stock for existing business cutover, full Inflow/Outflow ledger, CSV Export, and 1 Owner + 2 Staff accounts.
