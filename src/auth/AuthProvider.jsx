import { createContext, useContext, useEffect, useState } from "react";
import { subscribeToAuth } from "./authService";
import { ensureUserProfile, setUserOnline, updateLastActive } from "../services/firebase";
import { loadMyAuthorization } from "../services/authorizationClient.js";
import { adminSessionCache } from "../utils/adminSessionCache.js";

const AuthContext = createContext({
  user: null,
  role: null,
  roles: {},
  accountStatus: "missing",
  authorizationReady: false,
  authorizationError: null,
  loading: true
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [roles, setRoles] = useState({});
  const [accountStatus, setAccountStatus] = useState("missing");
  const [authorizationReady, setAuthorizationReady] = useState(false);
  const [authorizationError, setAuthorizationError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let heartbeat = null;
    let authGeneration = 0;
    const unsubscribe = subscribeToAuth(async (u) => {
      const generation = ++authGeneration;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      setAuthorizationReady(false);
      setAuthorizationError(null);
      if (u) {
        setUser(u);
        if (u.isAnonymous) {
          setRole("guest");
          setRoles({ guest: true });
          setAccountStatus("guest");
          setAuthorizationReady(true);
        } else {
          try {
            const authTime = u.metadata?.authTime ? Number(u.metadata.authTime) : 0;
            adminSessionCache.initialize({ userId: u.uid, authTime, generation: null });
            const authorization = await loadMyAuthorization(u.uid, { authTime, generation: null });
            if (generation !== authGeneration) return;
            const storedRoles = authorization.roles || {};
            const effectiveAccountStatus = authorization.accountStatus === "missing"
              ? "active"
              : authorization.accountStatus;
            const effectiveRoles = storedRoles.platformAdmin
              ? { platformAdmin: true }
              : storedRoles.teacher
                ? { teacher: true }
                : effectiveAccountStatus === "active" || storedRoles.student
                  ? { student: true }
                  : {};
            setAccountStatus(effectiveAccountStatus);
            setRoles(effectiveRoles);
            setRole(effectiveRoles.platformAdmin ? "platformAdmin" : effectiveRoles.teacher ? "teacher" : effectiveRoles.student ? "student" : null);
            setAuthorizationReady(true);

            if (effectiveAccountStatus === "active") {
              await ensureUserProfile(u.uid, u.email);
              if (generation !== authGeneration) return;
              setUserOnline(u.uid, u.email).catch(() => {});
              heartbeat = setInterval(() => {
                if (generation !== authGeneration) return;
                updateLastActive(u.uid, u.email).catch(() => {});
              }, 30_000);
            }
          } catch (err) {
            if (generation !== authGeneration) return;
            setAccountStatus("unavailable");
            setRoles({});
            setRole(null);
            setAuthorizationError(err?.code || "authorization-unavailable");
            setAuthorizationReady(true);
          }
        }
      } else {
        adminSessionCache.clearCurrentUser();
        setUser(null);
        setRole(null);
        setRoles({});
        setAccountStatus("missing");
        setAuthorizationReady(true);
      }
      if (generation === authGeneration) setLoading(false);
    });

    return () => {
      if (heartbeat) clearInterval(heartbeat);
      unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, role, roles, accountStatus, authorizationReady, authorizationError, loading }}>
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
