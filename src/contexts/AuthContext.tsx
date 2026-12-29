import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { clearAllClientCaches } from '../lib/cache';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { ProfileRow } from '../types/database';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: ProfileRow | null;
  loading: boolean;
  configured: boolean;
  signInWithEmail: (email: string, password: string) => Promise<{ error: string | null }>;
  signUpWithEmail: (
    fullName: string,
    email: string,
    password: string,
  ) => Promise<{ error: string | null; needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function friendlyAuthError(message: string, code?: string): string {
  const lower = message.toLowerCase();
  const normalizedCode = (code ?? '').toLowerCase();

  if (
    normalizedCode === 'over_email_send_rate_limit' ||
    normalizedCode === 'over_request_rate_limit' ||
    lower.includes('email rate limit') ||
    lower.includes('rate limit exceeded')
  ) {
    return "Too many signup emails were sent recently (Supabase's free built-in mailer is capped at a couple per hour). Use a one-click demo account below, wait a while, or turn off 'Confirm email' in Supabase Auth settings.";
  }
  if (normalizedCode === 'email_address_invalid' || (lower.includes('email address') && lower.includes('invalid'))) {
    return "That email domain isn't accepted for new signups. Try a standard domain or click one of the seeded demo accounts below.";
  }
  if (normalizedCode === 'weak_password' || lower.includes('weak password') || lower.includes('password should be at least')) {
    return 'Please choose a stronger password (at least 6 characters; avoid common/leaked passwords).';
  }
  if (normalizedCode === 'user_already_exists' || lower.includes('user already registered')) {
    return 'An account with this email already exists. Switch to Sign in instead.';
  }
  if (normalizedCode === 'email_not_confirmed' || lower.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in.';
  }
  if (normalizedCode === 'invalid_credentials' || lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please try again or use one of the demo accounts.';
  }
  if (lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return 'Cannot reach Supabase right now (check your connection or verify the project is not paused).';
  }
  return message;
}

async function fetchProfile(userId: string): Promise<ProfileRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select('id, email, full_name, avatar_color, created_at')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  // Prevent duplicate GET /rest/v1/profiles calls caused by getSession() + INITIAL_SESSION
  // firing back-to-back (and on silent TOKEN_REFRESHED events for the same user).
  const mountedRef = useRef(true);
  const loadedProfileUserIdRef = useRef<string | null>(null);
  const inFlightProfileUserIdRef = useRef<string | null>(null);

  const loadProfileForUser = useCallback(async (user: User | null, options?: { force?: boolean }) => {
    if (!user) {
      loadedProfileUserIdRef.current = null;
      inFlightProfileUserIdRef.current = null;
      clearAllClientCaches();
      setProfile(null);
      return;
    }

    // Clear caches when switching directly between authenticated accounts (e.g. demo switcher).
    if (loadedProfileUserIdRef.current && loadedProfileUserIdRef.current !== user.id) {
      clearAllClientCaches();
    }

    if (
      !options?.force &&
      (loadedProfileUserIdRef.current === user.id || inFlightProfileUserIdRef.current === user.id)
    ) {
      return;
    }

    inFlightProfileUserIdRef.current = user.id;
    try {
      let loaded = await fetchProfile(user.id);
      if (!mountedRef.current || inFlightProfileUserIdRef.current !== user.id) return;
      if (!loaded) {
        // Brief retry in case the auth.users trigger just fired on signup.
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (!mountedRef.current || inFlightProfileUserIdRef.current !== user.id) return;
        loaded = await fetchProfile(user.id);
      }

      if (!mountedRef.current || inFlightProfileUserIdRef.current !== user.id) return;

      loadedProfileUserIdRef.current = user.id;
      setProfile(
        loaded ?? {
          id: user.id,
          email: (user.email ?? '').toLowerCase(),
          full_name:
            (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()) ||
            (user.email ?? 'Member').split('@')[0],
          avatar_color: '#1D4ED8',
          created_at: user.created_at,
        },
      );
    } finally {
      if (inFlightProfileUserIdRef.current === user.id) {
        inFlightProfileUserIdRef.current = null;
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    if (!supabase) {
      setLoading(false);
      return () => {
        mountedRef.current = false;
      };
    }

    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (event === 'SIGNED_OUT') {
        void loadProfileForUser(null);
      } else if (event === 'TOKEN_REFRESHED') {
        // Keep existing profile without issuing a redundant DB query.
        if (loadedProfileUserIdRef.current !== nextSession?.user?.id) {
          void loadProfileForUser(nextSession?.user ?? null);
        }
      } else {
        void loadProfileForUser(nextSession?.user ?? null);
      }
      setLoading(false);
    });

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session);
        void loadProfileForUser(data.session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      mountedRef.current = false;
      subscription.unsubscribe();
    };
  }, [loadProfileForUser]);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (!supabase) return { error: 'Supabase is not configured.' };
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) return { error: friendlyAuthError(error.message, error.code) };
      return { error: null };
    } catch (err) {
      return {
        error: friendlyAuthError(err instanceof Error ? err.message : 'Unable to sign in.'),
      };
    }
  }, []);

  const signUpWithEmail = useCallback(async (fullName: string, email: string, password: string) => {
    if (!supabase) return { error: 'Supabase is not configured.', needsEmailConfirmation: false };
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          data: {
            full_name: fullName.trim() || email.trim().split('@')[0],
          },
        },
      });
      if (error) {
        return {
          error: friendlyAuthError(error.message, error.code),
          needsEmailConfirmation: false,
        };
      }
      return { error: null, needsEmailConfirmation: !data.session };
    } catch (err) {
      return {
        error: friendlyAuthError(err instanceof Error ? err.message : 'Unable to create account.'),
        needsEmailConfirmation: false,
      };
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      if (supabase) {
        await supabase.auth.signOut();
      }
    } finally {
      loadedProfileUserIdRef.current = null;
      inFlightProfileUserIdRef.current = null;
      clearAllClientCaches();
      setProfile(null);
      setSession(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfileForUser(session?.user ?? null, { force: true });
  }, [loadProfileForUser, session?.user]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user: session?.user ?? null,
      profile,
      loading,
      configured: isSupabaseConfigured,
      signInWithEmail,
      signUpWithEmail,
      signOut,
      refreshProfile,
    }),
    [session, profile, loading, signInWithEmail, signUpWithEmail, signOut, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
