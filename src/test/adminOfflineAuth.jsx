// Synthetic AuthProvider for offline Admin profiling.
//
// Replaces src/auth/AuthProvider.jsx when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. Never connects to Firebase Auth. Provides a synthetic
// active teacher + platform admin user so the Admin page renders without
// Firebase authentication.

import { createContext, useContext, useState } from "react";

const AuthContext = createContext({
  user: null,
  role: null,
  roles: {},
  accountStatus: "missing",
  authorizationReady: false,
  authorizationError: null,
  loading: true
});

const SYNTHETIC_USER = {
  uid: "admin-offline-uid",
  email: "admin-offline@iq4u.invalid",
  isAnonymous: false
};

export function AuthProvider({ children }) {
  const [user] = useState(SYNTHETIC_USER);
  const [role] = useState("teacher");
  const [roles] = useState({ teacher: true, platformAdmin: true });
  const [accountStatus] = useState("active");
  const [authorizationReady] = useState(true);
  const [authorizationError] = useState(null);
  const [loading] = useState(false);

  return (
    <AuthContext.Provider value={{ user, role, roles, accountStatus, authorizationReady, authorizationError, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
