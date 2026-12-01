/* eslint-disable react-refresh/only-export-components -- useAuth is the AuthProvider's hook; the provider and its hook belong in one module. */
import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { User, Session } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "@/integrations/supabase/client";
import { AppRole, pickPrimaryRole } from "@/lib/roles";

interface Profile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  referral_code: string | null;
  payout_method: string | null;
  payout_email: string | null;
  solana_wallet_address: string | null;
  clipper_tier: string | null;
  is_banned: boolean;
  created_at: string;
}

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  role: AppRole | null;
  isLoading: boolean;
  /** True once the profile + role load for the current user has finished
   * (successfully or not). Never treat `role === null` as "still loading"
   * once this is true — a user can legitimately have no role row (C-07). */
  roleLoaded: boolean;
  /** Non-null when the profile/role load failed. */
  roleError: string | null;
  signUp: (email: string, password: string, fullName: string, role: AppRole) => Promise<{ error: Error | null; needsEmailConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  /** Passwordless email code (OTP). Step 1: send the 6-digit code. */
  sendEmailCode: (email: string) => Promise<{ error: Error | null }>;
  /** Passwordless email code. Step 2: verify the code and sign in. */
  verifyEmailCode: (email: string, code: string) => Promise<{ error: Error | null }>;
  /** OAuth sign-in (google / apple via Lovable, discord via Supabase). */
  signInWithProvider: (provider: "google" | "apple" | "discord") => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// `ensure_user_setup` is idempotent but must not run twice for the same
// user on one page load: onAuthStateChange(INITIAL_SESSION) and
// getSession() both fire at bootstrap (L-10). Track users already ensured
// and in-flight profile fetches at module level so concurrent callers
// share one run instead of racing.
const ensuredSetupFor = new Set<string>();
const profileFetchInFlight = new Map<string, Promise<void>>();

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [roleError, setRoleError] = useState<string | null>(null);

  const fetchProfile = async (userId: string) => {
    const inFlight = profileFetchInFlight.get(userId);
    if (inFlight) return inFlight;

    const run = (async () => {
      setRoleLoaded(false);
      setRoleError(null);
      try {
        // Self-heal missing profile/role/wallet records after database resets.
        // Deduped per user per page load (see module-level set above).
        if (!ensuredSetupFor.has(userId)) {
          ensuredSetupFor.add(userId);
          const { error: ensureError } = await supabase.rpc("ensure_user_setup" as never);
          if (ensureError) {
            console.error("[Auth] Error ensuring user setup:", ensureError);
          }
        }

        // Fetch profile and role in parallel for faster loading.
        // All role rows are fetched (no limit(1)): user_roles allows
        // multiple rows per user, and maybeSingle() errors on 2+ rows,
        // which used to wipe the role (L-03). The primary role is then
        // picked by priority (B-22), not alphabetically.
        const [profileResult, roleResult] = await Promise.all([
          supabase
            .from("profiles")
            .select("*")
            .eq("id", userId)
            .maybeSingle(),
          supabase
            .from("user_roles")
            .select("role")
            .eq("user_id", userId),
        ]);

        if (profileResult.error) {
          console.error("[Auth] Error fetching profile:", profileResult.error);
          setProfile(null);
        } else if (profileResult.data) {
          setProfile(profileResult.data as Profile);
        } else {
          setProfile(null);
        }

        if (roleResult.error) {
          console.error("[Auth] Error fetching role:", roleResult.error);
          setRole(null);
          setRoleError(roleResult.error.message);
        } else if (roleResult.data && roleResult.data.length > 0) {
          // B-22: pick by priority (admin > platform_admin > brand > ...),
          // mirroring public.get_user_role — not alphabetically.
          setRole(pickPrimaryRole(roleResult.data.map((r) => r.role)));
          setRoleError(null);
        } else {
          // H-4: no role row yet — try the role the user picked before a
          // Google sign-in (stored in localStorage by Auth.tsx; email
          // sign-up passes the role as metadata instead).
          const pendingRole = typeof window !== "undefined"
            ? window.localStorage.getItem("amplify_pending_oauth_role")
            : null;
          if (pendingRole === "creator" || pendingRole === "brand" || pendingRole === "clipper") {
            const { error: claimError } = await supabase
              .from("user_roles")
              .insert({ user_id: userId, role: pendingRole });
            if (!claimError) {
              window.localStorage.removeItem("amplify_pending_oauth_role");
              setRole(pendingRole);
              setRoleError(null);
            } else {
              console.warn("[Auth] Could not claim pending OAuth role:", claimError.message);
              setRole(null);
              setRoleError(null);
            }
          } else {
            // Loaded successfully, but the user has no role row. That is a
            // real state (not "still loading") — callers must show an error
            // with retry/sign-out instead of spinning forever (C-07).
            setRole(null);
            setRoleError(null);
          }
        }
      } catch (error) {
        console.error("[Auth] Error in fetchProfile:", error);
        setProfile(null);
        setRole(null);
        setRoleError(error instanceof Error ? error.message : "Failed to load your account.");
      } finally {
        setRoleLoaded(true);
      }
    })();

    profileFetchInFlight.set(userId, run);
    try {
      await run;
    } finally {
      if (profileFetchInFlight.get(userId) === run) {
        profileFetchInFlight.delete(userId);
      }
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user.id);
    }
  };

  useEffect(() => {
    // No backend configured (published build shipped without the Supabase
    // values): do not call out to a placeholder host — just render as
    // signed out so the public pages work.
    if (!supabaseConfigured) {
      setIsLoading(false);
      setRoleLoaded(true);
      return;
    }

    let cancelled = false;

    // Set up auth state listener FIRST
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (cancelled) return;
        setSession(session);
        setUser(session?.user ?? null);

        if (session?.user) {
          // INITIAL_SESSION is handled by the getSession() bootstrap below;
          // every other event (sign-in, token refresh, user update)
          // re-resolves profile/role.
          if (event !== "INITIAL_SESSION") {
            void fetchProfile(session.user.id);
          }
        } else {
          setProfile(null);
          setRole(null);
          setRoleLoaded(true);
          setRoleError(null);
        }
      }
    );

    // THEN check for existing session. isLoading is cleared only AFTER the
    // profile + role load finishes — pages must never render a frame with
    // role === null while the role is still loading (C-07 / L-10).
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (cancelled) return;
      setSession(session);
      setUser(session?.user ?? null);
      void (async () => {
        if (session?.user) {
          await fetchProfile(session.user.id);
        } else {
          setRoleLoaded(true);
        }
        if (!cancelled) setIsLoading(false);
      })();
    }).catch((error) => {
      console.error("[Auth] Error checking session:", error);
      if (!cancelled) {
        setRoleLoaded(true);
        setIsLoading(false);
      }
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  const signUp = async (email: string, password: string, fullName: string, role: AppRole) => {
    if (!supabaseConfigured) {
      return { error: new Error("Sign-up is not available right now — the site's database connection is not configured."), needsEmailConfirmation: false };
    }
    const redirectUrl = `${window.location.origin}/dashboard`;

    // F-19: return whether a session was established. With email
    // confirmation on, signUp succeeds but there is NO session — the
    // caller must show "check your email" instead of navigating to a
    // protected route that will only bounce back to /auth.
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: redirectUrl,
        data: {
          full_name: fullName,
          role: role,
        },
      },
    });

    return {
      error: error as Error | null,
      needsEmailConfirmation: !error && !data.session && !!data.user,
    };
  };

  const signIn = async (email: string, password: string) => {
    if (!supabaseConfigured) {
      return { error: new Error("Sign-in is not available right now — the site's database connection is not configured.") };
    }
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    return { error: error as Error | null };
  };

  const sendEmailCode = async (email: string) => {
    if (!supabaseConfigured) {
      return { error: new Error("Sign-in is not available right now — the site's database connection is not configured.") };
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    return { error: error as Error | null };
  };

  const verifyEmailCode = async (email: string, code: string) => {
    if (!supabaseConfigured) {
      return { error: new Error("Sign-in is not available right now — the site's database connection is not configured.") };
    }
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: "email",
    });
    return { error: error as Error | null };
  };

  const signInWithProvider = async (provider: "google" | "apple" | "discord") => {
    if (!supabaseConfigured) {
      return { error: new Error("Sign-in is not available right now — the site's database connection is not configured.") };
    }
    const redirectTo = `${window.location.origin}/dashboard`;
    try {
      if (provider === "discord") {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "discord",
          options: { redirectTo },
        });
        return { error: error as Error | null };
      }
      // Google / Apple go through the Lovable auth bridge (same as before).
      const { lovable } = await import("@/integrations/lovable/index");
      const { error } = await lovable.auth.signInWithOAuth(provider, {
        redirect_uri: redirectTo,
      });
      return { error: (error as Error | null) ?? null };
    } catch (err: unknown) {
      return { error: err instanceof Error ? err : new Error("Sign-in failed") };
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
    setProfile(null);
    setRole(null);
    setRoleLoaded(true);
    setRoleError(null);
  };

  return (
    <AuthContext.Provider value={{
      user,
      session,
      profile,
      role,
      isLoading,
      roleLoaded,
      roleError,
      signUp,
      signIn,
      sendEmailCode,
      verifyEmailCode,
      signInWithProvider,
      signOut,
      refreshProfile,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
