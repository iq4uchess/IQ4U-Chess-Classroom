// Play invitation inbox/outbox listener. Invitation state is account-scoped so
// every device signed into the same UID sees the same pending invitations.
import { useEffect } from "react";
import { get, onValue, ref } from "firebase/database";
import { db } from "../../services/firebase";

export function usePlayChallenges(deps) {
  const { user, setIncomingChallenges, setOutgoingInvite } = deps;

  useEffect(() => {
    if (!user?.uid) {
      setIncomingChallenges([]);
      setOutgoingInvite(null);
      return;
    }

    const invitesRef = ref(db, `playInviteAccounts/${user.uid}`);
    let disposed = false;
    let expiryTimer = null;

    const applySnapshot = (snap) => {
      if (disposed) return;
      const now = Date.now();
      const entries = Object.entries(snap.val() || {})
        .map(([id, invite]) => ({ id, ...(invite || {}) }))
        .filter((invite) => invite.status === "pending" && Number(invite.expiresAt || 0) > now);
      const incoming = entries
        .filter((invite) => invite.role === "recipient")
        .sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
      const outgoing = entries
        .filter((invite) => invite.role === "sender")
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))[0] || null;

      setIncomingChallenges(incoming);
      setOutgoingInvite(outgoing);

      if (expiryTimer) clearTimeout(expiryTimer);
      const nextExpiry = entries.reduce((min, invite) => Math.min(min, Number(invite.expiresAt || Infinity)), Infinity);
      if (Number.isFinite(nextExpiry)) {
        expiryTimer = setTimeout(async () => {
          try {
            const refreshed = await get(invitesRef);
            applySnapshot(refreshed);
          } catch {}
        }, Math.max(50, nextExpiry - Date.now() + 25));
      }
    };

    const unsubscribe = onValue(invitesRef, applySnapshot, () => {
      if (!disposed) {
        setIncomingChallenges([]);
        setOutgoingInvite(null);
      }
    });
    return () => {
      disposed = true;
      if (expiryTimer) clearTimeout(expiryTimer);
      unsubscribe();
    };
  }, [user?.uid, setIncomingChallenges, setOutgoingInvite]);
}
