import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, WifiOff } from 'lucide-react';
import { BottomNav } from './components/BottomNav';
import { BrandHeader } from './components/BrandHeader';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ModalSheet } from './components/ModalSheet';
import { db } from './db/dexieDb';
import { SEED_IDS } from './db/seed';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { CreditPage } from './pages/CreditPage';
import { DashboardPage } from './pages/DashboardPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { InventoryPage } from './pages/InventoryPage';
import { LedgerSetupPage } from './pages/LedgerSetupPage';
import { LoginPage } from './pages/LoginPage';
import { NewSalePage } from './pages/NewSalePage';
import { OrdersPage } from './pages/OrdersPage';
import { PromosPage } from './pages/PromosPage';
import { dataRepo } from './services/dataRepo';
import {
  fetchAuthenticatedProfile,
  getCachedAuthProfile,
  isSupabaseConfigured,
  setCachedAuthProfile,
  supabase,
} from './services/supabaseClient';
import {
  getSyncStatus,
  scheduleBackgroundSync,
  subscribeSyncStatus,
  syncNow,
  type SyncStatusSnapshot,
} from './services/syncEngine';
import type { Profile, ScreenId } from './types/domain';

const ROLE_STORAGE_KEY = 'creamies_active_profile_id';

const SUB_SCREEN_LABELS: Partial<Record<ScreenId, string>> = {
  orders: 'Orders & Sales',
  promos: 'Sales & Promos',
  setup: 'Ledger, Setup & Team',
};

export function App() {
  const [ready, setReady] = useState(false);
  const [initError, setInitError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authProfile, setAuthProfile] = useState<Profile | null>(() =>
    isSupabaseConfigured ? getCachedAuthProfile() : null
  );
  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>(() => getSyncStatus());

  const [activeScreen, setActiveScreen] = useState<ScreenId>('dashboard');
  const [selectedPromoId, setSelectedPromoId] = useState<string | undefined>(undefined);
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [localProfileId, setLocalProfileId] = useState<string>(() => {
    try {
      return localStorage.getItem(ROLE_STORAGE_KEY) || SEED_IDS.profiles.owner;
    } catch {
      return SEED_IDS.profiles.owner;
    }
  });

  const isOnline = useOnlineStatus();

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Subscribe to sync engine status
  useEffect(() => subscribeSyncStatus(setSyncStatus), []);

  // Initialize local Dexie database (seed defaults in local-only mode)
  useEffect(() => {
    let mounted = true;
    dataRepo
      .init()
      .then(() => {
        if (mounted) setReady(true);
      })
      .catch((err: unknown) => {
        if (mounted) {
          setInitError(err instanceof Error ? err.message : 'Failed to initialize local database.');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Supabase Auth session bootstrap & listener
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    const loadSession = async () => {
      try {
        const { data } = await supabase!.auth.getSession();
        const userId = data.session?.user?.id;
        if (!userId) {
          if (mounted) {
            setAuthProfile(null);
            setCachedAuthProfile(null);
            setAuthLoading(false);
          }
          return;
        }
        const result = await fetchAuthenticatedProfile(userId);
        if (mounted) {
          setAuthProfile(result.profile);
          setAuthError(result.profile ? null : (result.error ?? null));
          setAuthLoading(false);
        }
      } catch {
        // If offline, fall back to cached auth profile
        if (mounted) {
          setAuthProfile(getCachedAuthProfile());
          setAuthLoading(false);
        }
      }
    };

    void loadSession();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user?.id;
      if (!userId) {
        setAuthProfile(null);
        setCachedAuthProfile(null);
        return;
      }
      void fetchAuthenticatedProfile(userId).then((result) => {
        if (mounted) {
          setAuthProfile(result.profile);
          setAuthError(result.profile ? null : (result.error ?? null));
        }
      });
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const profiles = useLiveQuery(() => db.profiles.toArray(), []) ?? [];
  const pendingSyncCount =
    useLiveQuery(
      () => db.sync_queue.where('status').anyOf(['pending', 'failed']).count(),
      []
    ) ?? 0;

  const activeProfile: Profile | undefined = isSupabaseConfigured
    ? authProfile ?? undefined
    : profiles.find((p) => p.id === localProfileId) ??
      profiles.find((p) => p.role === 'owner') ??
      profiles[0];

  const activeRole = activeProfile?.role;

  // Initial sync when signed in & online, and whenever reconnecting online
  useEffect(() => {
    if (!ready || !isSupabaseConfigured || !activeRole || !isOnline) return;
    void syncNow(activeRole);
  }, [ready, activeRole, isOnline]);

  // Auto-flush whenever new local mutations enter sync_queue while online
  useEffect(() => {
    if (!ready || !isSupabaseConfigured || !activeRole || !isOnline) return;
    if (pendingSyncCount > 0) {
      scheduleBackgroundSync(activeRole);
    }
  }, [ready, activeRole, isOnline, pendingSyncCount]);

  const handleManualSync = useCallback(async () => {
    if (!isSupabaseConfigured || !activeRole) return;
    const result = await syncNow(activeRole);
    if (result.error) {
      showToast(`Sync issue: ${result.error}`);
    } else if (result.pushed > 0) {
      showToast(`Synced ${result.pushed} change${result.pushed === 1 ? '' : 's'} with Supabase!`);
    } else {
      showToast('Up to date with Supabase.');
    }
  }, [activeRole, showToast]);

  const handleSignOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setCachedAuthProfile(null);
    setAuthProfile(null);
    setActiveScreen('dashboard');
  }, []);

  const handleSelectLocalProfile = (profileId: string) => {
    setLocalProfileId(profileId);
    try {
      localStorage.setItem(ROLE_STORAGE_KEY, profileId);
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
    setRoleModalOpen(false);
  };

  const handleStartPromoSale = (promoId: string) => {
    setSelectedPromoId(promoId);
    setActiveScreen('new-sale');
  };

  if (initError) {
    return (
      <div className="min-h-dvh creamies-canvas flex items-center justify-center p-4">
        <div className="max-w-sm w-full creamies-card rounded-2xl p-5 text-center space-y-2">
          <h1 className="text-base font-extrabold text-rose-700">Storage Initialization Error</h1>
          <p className="text-xs text-slate-600">{initError}</p>
        </div>
      </div>
    );
  }

  if (!ready || authLoading) {
    return (
      <div className="min-h-dvh creamies-canvas flex flex-col items-center justify-center p-6 gap-3">
        <div className="px-5 py-3 rounded-2xl bg-white border border-[#DCEEFB] shadow-sm">
          <img
            src="/creamies-logo.png"
            alt="Creamies — Fresh & Tasty"
            className="h-12 w-auto object-contain"
          />
        </div>
        <p className="text-xs font-semibold creamies-text">Loading Creamies…</p>
      </div>
    );
  }

  // Require Supabase Auth sign-in when Supabase env vars are configured
  if (isSupabaseConfigured && !authProfile) {
    return (
      <LoginPage
        externalError={authError}
        onSignedIn={() => {
          setAuthLoading(true);
          setAuthError(null);
          void supabase?.auth.getSession().then(async ({ data }) => {
            const uid = data.session?.user?.id;
            if (!uid) {
              setAuthProfile(null);
              setAuthLoading(false);
              return;
            }
            const result = await fetchAuthenticatedProfile(uid);
            setAuthProfile(result.profile);
            setAuthError(result.profile ? null : (result.error ?? null));
            setAuthLoading(false);
          });
        }}
      />
    );
  }

  const subScreenLabel = SUB_SCREEN_LABELS[activeScreen];

  return (
    <div className="min-h-dvh creamies-canvas flex flex-col">
      <BrandHeader
        activeProfile={activeProfile}
        isOnline={isOnline}
        isCloudMode={isSupabaseConfigured}
        isSyncing={syncStatus.isSyncing}
        pendingSyncCount={pendingSyncCount}
        activeScreen={activeScreen}
        onNavigate={setActiveScreen}
        onSyncNow={() => void handleManualSync()}
        onOpenRoleSwitcher={() => setRoleModalOpen(true)}
        onSignOut={isSupabaseConfigured ? () => void handleSignOut() : undefined}
      />

      {/* Offline Banner */}
      {!isOnline ? (
        <div className="bg-amber-50 border-b border-amber-200">
          <div className="mx-auto max-w-lg px-4 py-1.5 flex items-center gap-2 text-[11px] font-semibold text-amber-900">
            <WifiOff className="w-3.5 h-3.5 shrink-0" />
            <span>
              You are offline. Entries stay saved on this device and sync automatically when online.
            </span>
          </div>
        </div>
      ) : null}

      <main className="flex-1 mx-auto w-full max-w-lg px-4 pt-3.5 pb-24">
        {/* Sub-screen Back Strip */}
        {subScreenLabel ? (
          <div className="mb-3 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setActiveScreen('dashboard')}
              className="inline-flex items-center gap-1 text-xs font-bold creamies-text hover:underline cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Dashboard</span>
            </button>
            <span className="text-[11px] font-semibold text-slate-400">{subScreenLabel}</span>
          </div>
        ) : null}

        <ErrorBoundary resetKey={activeScreen} onReset={() => setActiveScreen('dashboard')}>
          {activeScreen === 'dashboard' && (
            <DashboardPage
              activeProfile={activeProfile}
              onNavigate={setActiveScreen}
              onStartPromoSale={handleStartPromoSale}
            />
          )}
          {activeScreen === 'new-sale' && (
            <NewSalePage
              activeProfile={activeProfile}
              initialPromoId={selectedPromoId}
              onNavigate={setActiveScreen}
              onNotify={showToast}
              onClearInitialPromo={() => setSelectedPromoId(undefined)}
            />
          )}
          {activeScreen === 'orders' && (
            <OrdersPage
              activeProfile={activeProfile}
              onNavigate={setActiveScreen}
              onNotify={showToast}
            />
          )}
          {activeScreen === 'inventory' && (
            <InventoryPage activeProfile={activeProfile} onNotify={showToast} />
          )}
          {activeScreen === 'credit' && (
            <CreditPage
              activeProfile={activeProfile}
              onNavigate={setActiveScreen}
              onNotify={showToast}
            />
          )}
          {activeScreen === 'expenses' && (
            <ExpensesPage activeProfile={activeProfile} onNotify={showToast} />
          )}
          {activeScreen === 'promos' && (
            <PromosPage
              activeProfile={activeProfile}
              onStartPromoSale={handleStartPromoSale}
              onNotify={showToast}
            />
          )}
          {activeScreen === 'setup' && (
            <LedgerSetupPage
              activeProfile={activeProfile}
              isCloudMode={isSupabaseConfigured}
              isOnline={isOnline}
              isSyncing={syncStatus.isSyncing}
              pendingSyncCount={pendingSyncCount}
              lastSyncedAt={syncStatus.lastSyncedAt}
              lastSyncError={syncStatus.lastError}
              onSelectProfile={handleSelectLocalProfile}
              onSyncNow={() => void handleManualSync()}
              onSignOut={isSupabaseConfigured ? () => void handleSignOut() : undefined}
              onNotify={showToast}
            />
          )}
        </ErrorBoundary>
      </main>

      {/* Toast Notification Banner */}
      {toastMessage ? (
        <div className="fixed left-4 right-4 bottom-20 z-40 mx-auto max-w-md bg-[#0F172A] text-white text-xs font-medium px-3.5 py-2.5 rounded-xl shadow-lg flex items-center justify-between gap-3">
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-sky-400 font-bold shrink-0 cursor-pointer"
          >
            OK
          </button>
        </div>
      ) : null}

      <BottomNav activeScreen={activeScreen} onNavigate={setActiveScreen} />

      {/* Local Dev Role Switcher Modal (Local-Only Mode) */}
      {!isSupabaseConfigured ? (
        <ModalSheet
          open={roleModalOpen}
          title="Switch Active Team Member"
          subtitle="Preview Owner vs Staff access (1 Owner + 2 Staff)"
          onClose={() => setRoleModalOpen(false)}
        >
          <div className="space-y-2">
            {profiles.map((member) => {
              const isSelected = member.id === activeProfile?.id;
              const isMemberOwner = member.role === 'owner';
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => handleSelectLocalProfile(member.id)}
                  className={`w-full rounded-2xl p-3 flex items-center justify-between gap-2 text-left border transition cursor-pointer ${
                    isSelected
                      ? 'creamies-soft border-sky-300'
                      : 'bg-white border-[#DCEEFB] hover:bg-sky-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold shrink-0 ${
                        isMemberOwner
                          ? 'creamies-primary text-white'
                          : 'bg-sky-100 creamies-text'
                      }`}
                    >
                      {member.full_name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {member.full_name}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {isMemberOwner ? 'Owner / Admin · Full Access' : 'Staff · Orders & Stock'}
                      </div>
                    </div>
                  </div>
                  {isSelected ? (
                    <span className="text-[10px] px-2 py-0.5 rounded-full creamies-primary text-white font-bold">
                      Active
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </ModalSheet>
      ) : null}
    </div>
  );
}

export default App;
