import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Ban, FolderPlus, Plus, Receipt, Settings2 } from 'lucide-react';
import { db } from '../db/dexieDb';
import { ModalSheet } from '../components/ModalSheet';
import { formatNgn } from '../services/calculations';
import { dataRepo } from '../services/dataRepo';
import type { Expense, ExpenseGroupType, PaymentMethod, Profile } from '../types/domain';

interface ExpensesPageProps {
  activeProfile: Profile | undefined;
  onNotify: (message: string) => void;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'Bank Transfer', 'POS'];

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function ExpensesPage({ activeProfile, onNotify }: ExpensesPageProps) {
  const isOwner = activeProfile?.role === 'owner';

  const categories = useLiveQuery(() => db.expense_categories.toArray(), []) ?? [];
  const expenses =
    useLiveQuery(() => db.expenses.orderBy('expense_date').reverse().toArray(), []) ?? [];
  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.id, p])), [profiles]);

  const activeExpenses = useMemo(() => expenses.filter((e) => !e.is_voided), [expenses]);
  const voidedExpenses = useMemo(() => expenses.filter((e) => e.is_voided), [expenses]);

  const [filter, setFilter] = useState<'all' | ExpenseGroupType | 'voided'>('all');
  const [voidTarget, setVoidTarget] = useState<Expense | null>(null);
  const [voidingExpense, setVoidingExpense] = useState(false);

  // --- Log Expense Modal State ---
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expGroup, setExpGroup] = useState<ExpenseGroupType>('raw_material');
  const [expCategoryId, setExpCategoryId] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(todayIsoDate());
  const [expMethod, setExpMethod] = useState<PaymentMethod>('Cash');
  const [expSupplier, setExpSupplier] = useState('');
  const [expNote, setExpNote] = useState('');
  const [expError, setExpError] = useState<string | null>(null);
  const [savingExpense, setSavingExpense] = useState(false);

  // --- Manage Categories Modal State ---
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatGroup, setNewCatGroup] = useState<ExpenseGroupType>('raw_material');
  const [catError, setCatError] = useState<string | null>(null);
  const [savingCat, setSavingCat] = useState(false);

  const rawSpend = activeExpenses.reduce((sum, e) => {
    const group = categoryMap.get(e.category_id)?.group_type;
    return group === 'raw_material' ? sum + e.amount_ngn : sum;
  }, 0);

  const opSpend = activeExpenses.reduce((sum, e) => {
    const group = categoryMap.get(e.category_id)?.group_type;
    return group !== 'raw_material' ? sum + e.amount_ngn : sum;
  }, 0);

  const totalOutflow = rawSpend + opSpend;
  const rawPct = totalOutflow > 0 ? Math.round((rawSpend / totalOutflow) * 100) : 0;

  const filteredExpenses =
    filter === 'voided'
      ? voidedExpenses
      : activeExpenses.filter((e) => {
          if (filter === 'all') return true;
          return (categoryMap.get(e.category_id)?.group_type ?? 'operating') === filter;
        });

  const handleConfirmVoidExpense = async () => {
    if (!voidTarget) return;
    setVoidingExpense(true);
    try {
      await dataRepo.voidExpense(voidTarget.id);
      onNotify(`Voided expense (−${formatNgn(voidTarget.amount_ngn)} removed from Cash Outflow).`);
      setVoidTarget(null);
    } catch (err: unknown) {
      onNotify(err instanceof Error ? err.message : 'Could not void expense.');
    } finally {
      setVoidingExpense(false);
    }
  };

  const activeGroupCategories = useMemo(
    () => categories.filter((c) => c.is_active && c.group_type === expGroup),
    [categories, expGroup]
  );

  const openExpenseModal = (defaultGroup: ExpenseGroupType = 'raw_material') => {
    const matching = categories.filter((c) => c.is_active && c.group_type === defaultGroup);
    setExpGroup(defaultGroup);
    setExpCategoryId(matching[0]?.id ?? '');
    setExpAmount('');
    setExpDate(todayIsoDate());
    setExpMethod('Cash');
    setExpSupplier('');
    setExpNote('');
    setExpError(null);
    setExpenseModalOpen(true);
  };

  const handleGroupChange = (nextGroup: ExpenseGroupType) => {
    setExpGroup(nextGroup);
    const matching = categories.filter((c) => c.is_active && c.group_type === nextGroup);
    setExpCategoryId(matching[0]?.id ?? '');
  };

  const handleSaveExpense = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(expAmount);
    if (!expCategoryId) {
      setExpError('Select an expense category.');
      return;
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      setExpError('Enter an amount greater than ₦0.');
      return;
    }

    setSavingExpense(true);
    setExpError(null);
    try {
      const saved = await dataRepo.createExpense({
        categoryId: expCategoryId,
        amountNgn: amount,
        paymentMethod: expMethod,
        supplier: expSupplier,
        quantityNote: expNote,
        expenseDate: expDate,
        recordedBy: activeProfile?.id,
      });
      const catName = categoryMap.get(saved.category_id)?.name ?? 'Expense';
      setExpenseModalOpen(false);
      onNotify(`Expense logged: −${formatNgn(saved.amount_ngn)} (${catName}).`);
    } catch (err: unknown) {
      setExpError(err instanceof Error ? err.message : 'Could not log expense.');
    } finally {
      setSavingExpense(false);
    }
  };

  const handleAddCategory = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!newCatName.trim()) {
      setCatError('Enter a category name.');
      return;
    }
    setSavingCat(true);
    setCatError(null);
    try {
      const created = await dataRepo.createExpenseCategory({
        name: newCatName,
        groupType: newCatGroup,
      });
      setNewCatName('');
      onNotify(`Added "${created.name}" category.`);
    } catch (err: unknown) {
      setCatError(err instanceof Error ? err.message : 'Could not add category.');
    } finally {
      setSavingCat(false);
    }
  };

  const handleToggleCategory = async (categoryId: string) => {
    const updated = await dataRepo.toggleExpenseCategoryActive(categoryId);
    onNotify(`${updated.name} ${updated.is_active ? 'activated' : 'archived'}.`);
  };

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-extrabold text-slate-900">Expenses &amp; Outflow</h1>
          <p className="text-[11px] text-slate-500">
            Raw materials spend &amp; operating expenses (NGN)
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isOwner ? (
            <button
              type="button"
              onClick={() => {
                setCatError(null);
                setCatModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card text-slate-700 text-[11px] font-bold hover:bg-sky-50 transition cursor-pointer"
              title="Manage custom expense categories"
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Categories</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => openExpenseModal('raw_material')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold shadow-xs hover:bg-rose-700 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Expense</span>
          </button>
        </div>
      </div>

      {/* Owner Summary vs Staff Access Card */}
      {isOwner ? (
        <section className="creamies-card rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-500 font-semibold">Total Cash Outflow</span>
            <span className="text-lg font-extrabold tabular text-rose-700">
              {formatNgn(totalOutflow)}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
            {totalOutflow > 0 ? (
              <>
                <div style={{ width: `${rawPct}%` }} className="bg-rose-600 h-full transition-all" />
                <div
                  style={{ width: `${100 - rawPct}%` }}
                  className="bg-amber-500 h-full transition-all"
                />
              </>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-2 h-2 rounded-full bg-rose-600 shrink-0" />
              <span className="text-slate-600">
                Raw Mat.: <strong className="tabular text-slate-900">{formatNgn(rawSpend)}</strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 justify-end">
              <span className="inline-block w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span className="text-slate-600">
                Operating: <strong className="tabular text-slate-900">{formatNgn(opSpend)}</strong>
              </span>
            </div>
          </div>
        </section>
      ) : (
        <section className="creamies-card rounded-2xl p-3 text-xs text-slate-600">
          Record daily raw material purchases or operating costs. Full cash outflow totals are
          Owner-only.
        </section>
      )}

      {/* Filter Tabs */}
      <div
        className={`grid gap-1 p-1 rounded-xl bg-sky-100/70 ${
          voidedExpenses.length > 0 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
            filter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          All ({activeExpenses.length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('raw_material')}
          className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
            filter === 'raw_material' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
          }`}
        >
          Raw Mat.
        </button>
        <button
          type="button"
          onClick={() => setFilter('operating')}
          className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
            filter === 'operating' ? 'bg-white text-amber-800 shadow-xs' : 'text-slate-600'
          }`}
        >
          Operating
        </button>
        {voidedExpenses.length > 0 ? (
          <button
            type="button"
            onClick={() => setFilter('voided')}
            className={`py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
              filter === 'voided' ? 'bg-white text-slate-700 shadow-xs' : 'text-slate-500'
            }`}
          >
            Voided ({voidedExpenses.length})
          </button>
        ) : null}
      </div>

      {/* Expenses List */}
      {filteredExpenses.length === 0 ? (
        <section className="creamies-card rounded-2xl p-5 text-center space-y-3">
          <div className="mx-auto w-11 h-11 rounded-2xl outflow-soft flex items-center justify-center">
            <Receipt className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-sm font-extrabold text-slate-900">No Expenses Logged Yet</h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Log milk, flavors, bottles, generator fuel, delivery, or wages to track real business
              cash outflows.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => openExpenseModal('raw_material')}
              className="px-3 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold cursor-pointer"
            >
              + Raw Materials Spend
            </button>
            <button
              type="button"
              onClick={() => openExpenseModal('operating')}
              className="px-3 py-2 rounded-xl credit-soft text-xs font-bold cursor-pointer"
            >
              + Operating Expense
            </button>
          </div>
        </section>
      ) : (
        <section className="space-y-2">
          {filteredExpenses.map((expense) => {
            const cat = categoryMap.get(expense.category_id);
            const isRaw = cat?.group_type === 'raw_material';
            const recorder = expense.recorded_by
              ? profileMap.get(expense.recorded_by)?.full_name
              : undefined;
            const detailParts = [expense.supplier, expense.quantity_note, expense.expense_date].filter(
              Boolean
            );

            return (
              <div
                key={expense.id}
                className={`creamies-card rounded-2xl p-3 flex items-center justify-between gap-2.5 ${
                  expense.is_voided ? 'opacity-65' : ''
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-xs font-extrabold truncate ${
                        expense.is_voided ? 'line-through text-slate-500' : 'text-slate-900'
                      }`}
                    >
                      {cat?.name ?? 'Business Expense'}
                    </span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                        expense.is_voided
                          ? 'bg-slate-200 text-slate-600'
                          : isRaw
                            ? 'outflow-soft'
                            : 'credit-soft'
                      }`}
                    >
                      {expense.is_voided ? 'Voided' : isRaw ? 'Raw' : 'Ops'}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-0.5">
                    {detailParts.join(' · ')}
                    {recorder ? ` · by ${recorder}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right">
                    <div
                      className={`text-xs font-extrabold tabular ${
                        expense.is_voided ? 'line-through text-slate-400' : 'text-rose-700'
                      }`}
                    >
                      −{formatNgn(expense.amount_ngn)}
                    </div>
                    <div className="text-[10px] text-slate-400">{expense.payment_method}</div>
                  </div>
                  {isOwner && !expense.is_voided ? (
                    <button
                      type="button"
                      onClick={() => setVoidTarget(expense)}
                      className="inline-flex items-center justify-center w-7 h-7 rounded-lg outflow-soft hover:brightness-95 transition cursor-pointer"
                      title="Void expense (audit-safe)"
                      aria-label="Void expense"
                    >
                      <Ban className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Owner Audit-Safe Void Expense Modal */}
      <ModalSheet
        open={voidTarget !== null}
        title="Void Expense?"
        subtitle="Audit-safe reversal — record stays in history as Voided"
        onClose={() => setVoidTarget(null)}
      >
        {voidTarget ? (
          <div className="space-y-3">
            <div className="rounded-xl creamies-canvas border border-[#DCEEFB] p-3 text-xs text-slate-700 space-y-1">
              <div className="font-bold text-slate-900">
                {categoryMap.get(voidTarget.category_id)?.name ?? 'Expense'} ·{' '}
                <span className="tabular text-rose-700">{formatNgn(voidTarget.amount_ngn)}</span>
              </div>
              <div className="text-slate-500">
                {voidTarget.expense_date} · {voidTarget.payment_method}
              </div>
              <p className="pt-1">
                Voiding removes this outflow from your Cash Balance and Expense totals while
                preserving the audit trail.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVoidTarget(null)}
                className="py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={voidingExpense}
                onClick={() => void handleConfirmVoidExpense()}
                className="py-2.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                {voidingExpense ? 'Voiding…' : 'Confirm Void'}
              </button>
            </div>
          </div>
        ) : null}
      </ModalSheet>

      {/* Modal 1: Log Expense */}
      <ModalSheet
        open={expenseModalOpen}
        title="Log Expense / Cash Outflow"
        subtitle="Deducts from true business cash balance on the selected date"
        onClose={() => setExpenseModalOpen(false)}
      >
        <form onSubmit={handleSaveExpense} className="space-y-3">
          {expError ? (
            <div className="rounded-xl outflow-soft px-3 py-2 text-xs font-bold">{expError}</div>
          ) : null}

          <div>
            <div className="text-xs font-bold text-slate-800 mb-1">Expense Group</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleGroupChange('raw_material')}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  expGroup === 'raw_material'
                    ? 'bg-rose-600 text-white border-transparent'
                    : 'creamies-canvas text-slate-700 border-[#DCEEFB]'
                }`}
              >
                Raw Materials
              </button>
              <button
                type="button"
                onClick={() => handleGroupChange('operating')}
                className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                  expGroup === 'operating'
                    ? 'bg-amber-600 text-white border-transparent'
                    : 'creamies-canvas text-slate-700 border-[#DCEEFB]'
                }`}
              >
                Operating / Other
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="exp-category" className="text-xs font-bold text-slate-800 block mb-1">
              Category
            </label>
            <select
              id="exp-category"
              value={expCategoryId}
              onChange={(e) => setExpCategoryId(e.target.value)}
              className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2.5 text-slate-900"
            >
              {activeGroupCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="exp-amount" className="text-xs font-bold text-slate-800 block mb-1">
                Amount (₦)
              </label>
              <input
                id="exp-amount"
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="e.g. 15000"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="w-full text-sm font-extrabold tabular creamies-canvas border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="exp-date" className="text-xs font-bold text-slate-800 block mb-1">
                Expense Date
              </label>
              <input
                id="exp-date"
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full text-xs font-semibold creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
          </div>

          <div>
            <div className="text-xs font-bold text-slate-800 mb-1">Payment Method</div>
            <div className="grid grid-cols-3 gap-1.5">
              {PAYMENT_METHODS.map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => setExpMethod(pm)}
                  className={`py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                    expMethod === pm
                      ? 'bg-[#0F172A] text-white border-transparent'
                      : 'bg-white text-slate-600 border-slate-200'
                  }`}
                >
                  {pm}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="exp-supplier" className="text-[11px] font-bold text-slate-700 block mb-1">
                Supplier (optional)
              </label>
              <input
                id="exp-supplier"
                type="text"
                placeholder="e.g. Dairy Depot"
                value={expSupplier}
                onChange={(e) => setExpSupplier(e.target.value)}
                className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
            <div>
              <label htmlFor="exp-note" className="text-[11px] font-bold text-slate-700 block mb-1">
                Qty / Note (optional)
              </label>
              <input
                id="exp-note"
                type="text"
                placeholder="e.g. 25kg bag"
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                className="w-full text-xs creamies-canvas border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingExpense}
            className="w-full py-2.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold shadow-xs hover:bg-rose-700 disabled:opacity-60 transition cursor-pointer"
          >
            {savingExpense ? 'Saving…' : 'Save Cash Outflow'}
          </button>
        </form>
      </ModalSheet>

      {/* Modal 2: Manage Custom Expense Categories (Owner) */}
      <ModalSheet
        open={catModalOpen}
        title="Manage Expense Categories"
        subtitle="Add custom categories for Raw Materials or Operating costs"
        onClose={() => setCatModalOpen(false)}
      >
        <div className="space-y-3.5">
          <form onSubmit={handleAddCategory} className="space-y-2.5 rounded-2xl creamies-canvas border border-[#DCEEFB] p-3">
            {catError ? (
              <div className="rounded-lg outflow-soft px-2.5 py-1.5 text-xs font-bold">{catError}</div>
            ) : null}

            <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <FolderPlus className="w-3.5 h-3.5 creamies-text" />
              <span>Add New Category</span>
            </div>

            <input
              type="text"
              placeholder="e.g. Fruit Purees or Chiller Servicing"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="w-full text-xs font-semibold bg-white border border-[#DCEEFB] rounded-xl px-3 py-2 text-slate-900"
            />

            <div className="grid grid-cols-2 gap-2">
              <select
                value={newCatGroup}
                onChange={(e) => setNewCatGroup(e.target.value as ExpenseGroupType)}
                className="w-full text-xs font-semibold bg-white border border-[#DCEEFB] rounded-xl px-2.5 py-2 text-slate-900"
              >
                <option value="raw_material">Raw Materials</option>
                <option value="operating">Operating</option>
              </select>
              <button
                type="submit"
                disabled={savingCat}
                className="py-2 rounded-xl creamies-primary text-white text-xs font-extrabold cursor-pointer disabled:opacity-60"
              >
                {savingCat ? 'Adding…' : '+ Add Category'}
              </button>
            </div>
          </form>

          <div className="space-y-1.5 max-h-60 overflow-y-auto">
            {categories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white border border-[#DCEEFB] px-3 py-2"
              >
                <div className="min-w-0">
                  <div
                    className={`text-xs font-bold truncate ${
                      cat.is_active ? 'text-slate-900' : 'text-slate-400 line-through'
                    }`}
                  >
                    {cat.name}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {cat.group_type === 'raw_material' ? 'Raw Materials' : 'Operating'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleCategory(cat.id)}
                  className={`text-[10px] px-2.5 py-1 rounded-full font-bold cursor-pointer shrink-0 ${
                    cat.is_active ? 'paid-soft' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {cat.is_active ? 'Active' : 'Archived'}
                </button>
              </div>
            ))}
          </div>
        </div>
      </ModalSheet>
    </div>
  );
}
