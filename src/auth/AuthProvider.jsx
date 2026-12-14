import { createContext, useContext, useEffect, useRef, useState, useCallback } from "react";
import { subscribeToAuth } from "./authService";
import {
  ensureUserProfile,
  setUserOnline,
  updateLastActive,
  disconnectUserPresence,
  db
} from "../services/firebase";
import { ref, onValue } from "firebase/database";
import { loadMyAuthorization } from "../services/authorizationClient.js";
import { adminSessionCache } from "../utils/adminSessionCache.js";
import { authorizeLessonAccess } from "../utils/lessonAccess.js";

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
const [lessonPermissions, setLessonPermissions] = useState({});
const [permissionsVersion, setPermissionsVersion] = useState(0);
const permissionsListenerRef = useRef(null);

  useEffect(() => {
    let heartbeat = null;
    let authGeneration = 0;
    let activePresenceUid = null;
    const unsubscribe = subscribeToAuth(async (u) => {
      const generation = ++authGeneration;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (activePresenceUid && activePresenceUid !== (u?.uid || null)) {
        disconnectUserPresence(activePresenceUid).catch(() => {});
        activePresenceUid = null;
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
            setLessonPermissions(authorization.lessonPermissions || {});
            // Centralized authorization subscription: listen to the current user's
            // lessonPermissions leaf so revocation is reflected across tabs without
            // separate per-page RTDB listeners.
            const permissionsRef = ref(db, `authorization/users/${u.uid}/lessonPermissions`);
            const unsubscribePermissions = onValue(permissionsRef, (snap) => {
              if (generation !== authGeneration) return;
              setLessonPermissions(snap.exists() ? snap.val() || {} : {});
              setPermissionsVersion((v) => v + 1);
            });
            permissionsListenerRef.current = unsubscribePermissions;
            setAuthorizationReady(true);

            if (effectiveAccountStatus === "active") {
              await ensureUserProfile(u.uid, u.email);
              if (generation !== authGeneration) return;
              activePresenceUid = u.uid;
              setUserOnline(u.uid).catch(() => {});
              heartbeat = setInterval(() => {
                if (generation !== authGeneration) return;
                updateLastActive(u.uid).catch(() => {});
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
        setLessonPermissions({});
        setPermissionsVersion(0);
        setAuthorizationReady(true);
      }
      if (generation === authGeneration) setLoading(false);
    });

    return () => {
      if (heartbeat) clearInterval(heartbeat);
      if (activePresenceUid) disconnectUserPresence(activePresenceUid).catch(() => {});
      if (permissionsListenerRef.current) {
        permissionsListenerRef.current();
        permissionsListenerRef.current = null;
      }
      unsubscribe();
    };
    }, []);

  const canAccessLesson = useCallback(
    (levelId) =>
      authorizeLessonAccess({
        accountStatus,
        roles,
        permissions: lessonPermissions,
        levelId
      }),
    [accountStatus, roles, lessonPermissions]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        roles,
        accountStatus,
        authorizationReady,
        authorizationError,
        loading,
        lessonPermissions,
        permissionsVersion,
        canAccessLesson
      }}
    >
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
