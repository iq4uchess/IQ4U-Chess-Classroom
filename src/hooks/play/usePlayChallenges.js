// Play challenges-inbox listener effect (extracted from src/pages/play.jsx in refactor phase E11).
//
// Owns a single effect: E27 (challenges inbox listener — when `user?.uid` exists, attach an
// `onValue` on `challenges/${user.uid}`; for each pending candidate whose room is not rejected/
// cancelled/expired and not past its expiry, surface it in `incomingChallenges`; expired/rejected
// candidates are written back with a terminal status and the room is transitioned to "expired";
// cleanup calls `off(chRef)` and sets the `disposed` guard). Deps `[user]`.
//
// Effect-order contract (blueprint §4 / §7 / §12): E27 is a single, isolated effect in the original
// 42-effect sequence (right after E24/E25/E26 of `usePlayPresence`, immediately before E28 of
// `usePlayLiveGames`). Because it stands alone, this hook is called exactly ONCE at the E27 source
// position (after `usePlayPresence`, before `usePlayLiveGames`) and the effect is declared inside
// that call so the 42-effect sequence is byte-identical (Global Behavior Preservation Rule §0, which
// overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { ref, onValue, off, get, set } from "firebase/database";
import { db } from "../../services/firebase";

export function usePlayChallenges(deps) {
  const { user, setIncomingChallenges, transitionRoomStatus } = deps;

  useEffect(() => {
    if (!user?.uid) return;
    const chRef = ref(db, `challenges/${user.uid}`);
    let disposed = false;
    onValue(chRef, (snap) => {
      if (!snap.exists()) {
        setIncomingChallenges([]);
        return;
      }

      const processChallenges = async () => {
        const candidates = Object.entries(snap.val() || {})
          .map(([id, c]) => ({ id, ...(c || {}) }))
          .filter((item) => !!item?.roomId && (!item.status || item.status === "pending"));
        const now = Date.now();
        const visible = [];

        await Promise.all(candidates.map(async (item) => {
          const expiresAt = Number(item.expiresAt || 0);
          let roomStatus = "pending";
          let roomExpiresAt = 0;

          try {
            const [statusSnap, metaSnap] = await Promise.all([
              get(ref(db, `rooms/${item.roomId}/status`)),
              get(ref(db, `rooms/${item.roomId}/meta`))
            ]);
            if (!statusSnap.exists()) return;
            roomStatus = statusSnap.val() || "pending";
            roomExpiresAt = Number(metaSnap.val()?.inviteExpiresAt || 0);
          } catch {
            return;
          }

          const effectiveExpiresAt = expiresAt || roomExpiresAt;
          if (["rejected", "cancelled", "expired"].includes(roomStatus)) {
            await set(ref(db, `challenges/${user.uid}/${item.id}`), {
              ...item,
              status: roomStatus,
              [`${roomStatus}At`]: Date.now()
            }).catch(() => {});
            return;
          }

          if (effectiveExpiresAt && now >= effectiveExpiresAt) {
            await transitionRoomStatus(item.roomId, ["pending"], "expired").catch(() => {});
            await set(ref(db, `challenges/${user.uid}/${item.id}`), {
              ...item,
              status: "expired",
              expiredAt: now
            }).catch(() => {});
            return;
          }

          visible.push(item);
        }));

        if (disposed) return;
        const bySender = new Map();
        visible.forEach((item) => {
          const sender = item?.from || item?.id;
          if (!sender) return;
          const current = bySender.get(sender);
          const itemCanonical = item.id === sender;
          const currentCanonical = current ? current.id === sender : false;
          const itemTs = Number(item?.createdAt || 0);
          const currentTs = Number(current?.createdAt || 0);
          const itemScore = (itemCanonical ? 1_000_000_000_000_000 : 0) + (Number.isFinite(itemTs) ? itemTs : 0);
          const currentScore = (currentCanonical ? 1_000_000_000_000_000 : 0) + (Number.isFinite(currentTs) ? currentTs : 0);
          if (!current || itemScore > currentScore) {
            bySender.set(sender, item);
          }
        });
        const list = Array.from(bySender.values()).sort(
          (a, b) => Number(b?.createdAt || 0) - Number(a?.createdAt || 0)
        );
        setIncomingChallenges(list);
      };

      processChallenges().catch(() => {});
    });
    return () => {
      disposed = true;
      off(chRef);
    };
  }, [user]);
}
