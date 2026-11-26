import { createContext, useContext, useEffect, useState } from "react";
import { subscribeToAuth } from "./authService";
import { ensureUserProfile, setUserOnline, updateLastActive } from "../services/firebase";

const AuthContext = createContext({
  user: null,
  role: null,
  loading: true
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let heartbeat = null;
    const unsubscribe = subscribeToAuth(async (u) => {
      if (u) {
        setUser(u);

        /* Ensure profile exists (idempotent) */
        try {
          await ensureUserProfile(u.uid, u.email);
        } catch (err) {
          console.warn('AuthProvider: ensureUserProfile failed', err?.code || err);
        }

        /*
          Role is NOT fetched here yet.
          This keeps AuthProvider lightweight.
          Role will be read where needed (Play/Admin).
        */
        setRole(null);

        try {
          setUserOnline(u.uid, u.email).catch(() => {});
          heartbeat = setInterval(() => {
            try {
              updateLastActive(u.uid, u.email);
            } catch {}
          }, 30_000);
        } catch {}
      } else {
        setUser(null);
        setRole(null);
        if (heartbeat) {
          clearInterval(heartbeat);
          heartbeat = null;
        }
      }

      setLoading(false);
    });

    return () => {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, role, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Hook to access auth state
 */
export function useAuth() {
  return useContext(AuthContext);
}
