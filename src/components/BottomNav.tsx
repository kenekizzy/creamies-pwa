import { Banknote, Home, Layers, Plus, Users } from 'lucide-react';
import type { ScreenId } from '../types/domain';

interface BottomNavProps {
  activeScreen: ScreenId;
  onNavigate: (screen: ScreenId) => void;
}

const NAV_ITEMS: Array<{
  id: ScreenId;
  label: string;
  icon: typeof Home;
  matchScreens: ScreenId[];
}> = [
  {
    id: 'dashboard',
    label: 'Home',
    icon: Home,
    matchScreens: ['dashboard', 'orders', 'promos', 'setup'],
  },
  {
    id: 'new-sale',
    label: 'Sale',
    icon: Plus,
    matchScreens: ['new-sale'],
  },
  {
    id: 'inventory',
    label: 'Stock',
    icon: Layers,
    matchScreens: ['inventory'],
  },
  {
    id: 'credit',
    label: 'Credit',
    icon: Users,
    matchScreens: ['credit'],
  },
  {
    id: 'expenses',
    label: 'Spend',
    icon: Banknote,
    matchScreens: ['expenses'],
  },
];

export function BottomNav({ activeScreen, onNavigate }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#DCEEFB] pb-safe"
    >
      <div className="mx-auto max-w-lg px-2 py-1.5 grid grid-cols-5 gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = item.matchScreens.includes(activeScreen);
          const isPrimaryAction = item.id === 'new-sale';

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-col items-center justify-center py-1 rounded-xl transition cursor-pointer ${
                isActive ? 'creamies-text' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {isPrimaryAction ? (
                <span
                  className={`flex items-center justify-center w-7 h-7 rounded-full transition ${
                    isActive
                      ? 'creamies-primary-deep text-white shadow-sm'
                      : 'creamies-soft creamies-text'
                  }`}
                >
                  <Icon className="w-4 h-4 stroke-[2.5]" />
                </span>
              ) : (
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.4]' : 'stroke-[2]'}`} />
              )}
              <span className="text-[10px] font-bold mt-0.5 leading-none">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
