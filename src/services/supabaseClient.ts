import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Profile } from '../types/domain';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim();

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('your-project-ref') &&
    !supabaseAnonKey.includes('your-anon-public-key')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseAnonKey!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const CACHED_PROFILE_KEY = 'creamies_cached_auth_profile';

export function getCachedAuthProfile(): Profile | null {
  try {
    const raw = localStorage.getItem(CACHED_PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as Profile;
  } catch {
    return null;
  }
}

export function setCachedAuthProfile(profile: Profile | null): void {
  try {
    if (!profile) {
      localStorage.removeItem(CACHED_PROFILE_KEY);
    } else {
      localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(profile));
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export interface ProfileFetchResult {
  profile: Profile | null;
  error?: string;
}

export async function fetchAuthenticatedProfile(userId: string): Promise<ProfileFetchResult> {
  if (!supabase) return { profile: null };

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role, is_active, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    return {
      profile: getCachedAuthProfile(),
      error: `Profile lookup failed (${error.code ?? 'error'}): ${error.message}`,
    };
  }

  if (!data) {
    return {
      profile: null,
      error:
        'Signed in, but no matching row was found in public.profiles. Run the profiles backfill SQL in Supabase SQL Editor.',
    };
  }

  const profile: Profile = {
    id: String(data.id),
    full_name: String(data.full_name),
    role: data.role === 'owner' ? 'owner' : 'staff',
    is_active: Boolean(data.is_active),
    created_at: String(data.created_at),
  };
  setCachedAuthProfile(profile);
  return { profile };
}
