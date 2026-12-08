import { CloudCheck, CloudOff, LogOut, RefreshCw, SlidersHorizontal, UserCheck } from 'lucide-react';
import type { Profile, ScreenId } from '../types/domain';

interface BrandHeaderProps {
  activeProfile: Profile | undefined;
  isOnline: boolean;
  isCloudMode: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
  onSyncNow: () => void;
  onOpenRoleSwitcher: () => void;
  onSignOut?: () => void;
}

export function BrandHeader({
  activeProfile,
  isOnline,
  isCloudMode,
  isSyncing,
  pendingSyncCount,
  activeScreen,
  onNavigate,
  onSyncNow,
  onOpenRoleSwitcher,
  onSignOut,
}: BrandHeaderProps) {
  const isOwner = activeProfile?.role === 'owner';

  return (
    <header className="sticky top-0 z-30 bg-[#F2F9FE]/95 backdrop-blur-md border-b border-[#DCEEFB]">
      <div className="mx-auto max-w-lg px-4 py-2.5 flex items-center justify-between gap-2">
        {/* Creamies Logo Button */}
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="flex items-center gap-2 min-w-0 cursor-pointer text-left focus:outline-none"
          aria-label="Go to Creamies Dashboard"
        >
          <div className="h-9 px-2 rounded-xl bg-white border border-[#DCEEFB] shadow-xs flex items-center justify-center shrink-0">
            <img
              src="/creamies-logo.png"
              alt="Creamies — Fresh & Tasty"
              className="h-7 w-auto object-contain"
            />
          </div>
        </button>

        {/* Right Status & Quick Action */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Sync / Offline Badge */}
          <button
            type="button"
            disabled={!isCloudMode || !isOnline || isSyncing}
            onClick={onSyncNow}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-bold tabular transition ${
              !isOnline
                ? 'credit-soft'
                : isSyncing
                  ? 'promo-soft'
                  : pendingSyncCount > 0
                    ? 'promo-soft cursor-pointer hover:brightness-95'
                    : 'paid-soft'
            } ${isCloudMode && isOnline && !isSyncing ? 'cursor-pointer hover:brightness-95' : ''}`}
            title={
              !isOnline
                ? 'Working offline — changes saved locally in IndexedDB'
                : !isCloudMode
                  ? 'Local-only mode — add Supabase env vars to enable cloud sync'
                  : isSyncing
                    ? 'Syncing with Supabase…'
                    : pendingSyncCount > 0
                      ? `Tap to sync ${pendingSyncCount} queued change(s) to Supabase`
                      : 'Synced with Supabase — tap to refresh'
            }
          >
            {!isOnline ? (
              <>
                <CloudOff className="w-3 h-3" />
                <span>{pendingSyncCount > 0 ? `Offline (${pendingSyncCount})` : 'Offline'}</span>
              </>
            ) : isSyncing ? (
              <>
                <RefreshCw className="w-3 h-3 animate-spin" />
                <span>Syncing…</span>
              </>
            ) : isCloudMode && pendingSyncCount > 0 ? (
              <>
                <RefreshCw className="w-3 h-3" />
                <span>Sync ({pendingSyncCount})</span>
              </>
            ) : (
              <>
                <CloudCheck className="w-3 h-3" />
                <span>{isCloudMode ? 'Synced' : 'Local Ready'}</span>
              </>
            )}
          </button>

          {/* Role / Setup / Sign Out Button */}
          {isOwner ? (
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'setup') {
                  if (!isCloudMode) onOpenRoleSwitcher();
                } else {
                  onNavigate('setup');
                }
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card text-[11px] font-bold creamies-text hover:bg-sky-50 transition cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{activeScreen === 'setup' && !isCloudMode ? 'Switch Role' : 'Setup'}</span>
            </button>
          ) : isCloudMode && onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card text-[11px] font-bold text-slate-700 hover:bg-sky-50 transition cursor-pointer"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
              <span className="max-w-[70px] truncate">{activeProfile?.full_name ?? 'Staff'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenRoleSwitcher}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl creamies-card text-[11px] font-bold text-slate-700 hover:bg-sky-50 transition cursor-pointer"
              title="Switch preview role"
            >
              <UserCheck className="w-3.5 h-3.5 creamies-sky-text" />
              <span className="max-w-[78px] truncate">{activeProfile?.full_name ?? 'Staff'}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
