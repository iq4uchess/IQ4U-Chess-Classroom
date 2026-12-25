// Synthetic auth service for offline Admin profiling.
//
// Replaces src/auth/authService.js when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. Never connects to Firebase Auth. All operations
// resolve immediately with synthetic results.

export async function login(email, password) {
  return {
    user: {
      uid: "admin-offline-uid",
      email: email || "admin-offline@iq4u.invalid",
      isAnonymous: false
    }
  };
}

export async function logout() {
  return undefined;
}

export function subscribeToAuth(callback) {
  if (typeof callback === "function") {
    callback({
      uid: "admin-offline-uid",
      email: "admin-offline@iq4u.invalid",
      isAnonymous: false
    });
  }
  return () => {};
}
