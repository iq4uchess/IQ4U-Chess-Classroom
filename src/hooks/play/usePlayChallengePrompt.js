// Play challenge-prompt loader effect (extracted from src/pages/play.jsx in refactor phase E17).
//
// Owns a single effect: E37 (the pending-challenge-prompt loader — when `incomingChallenges` is
// non-empty, read the first challenge's sender/room gameConfig and surface it in
// `pendingChallengePrompt`; when the list is empty, clear `pendingChallengePrompt`; deps
// `[incomingChallenges, profilesMap]`). A `cancelled` guard mirrors the original closure so the
// async `loadInviteDetails` never writes after unmount/dep-change.
//
// Effect-order contract (blueprint §4 / §7 / §12): E37 is an isolated effect in the original
// 42-effect sequence (right after E36 of `usePlayClockTick`, immediately before E38 of
// `usePlayActionPrompt`). Because it stands alone, this hook is called exactly ONCE at the E37
// source position (after `usePlayClockTick`, before `usePlayActionPrompt`) and the effect is
// declared inside that call so the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import { ref, get } from "firebase/database";
import { db } from "../../services/firebase";

export function usePlayChallengePrompt(deps) {
  const { incomingChallenges, profilesMap, setPendingChallengePrompt } = deps;

  useEffect(() => {
    let cancelled = false;

    if (incomingChallenges.length === 0) {
      setPendingChallengePrompt(null);
      return () => {
        cancelled = true;
      };
    }

    const loadInviteDetails = async () => {
      const ch = incomingChallenges[0];
      const rawName = ch?.fromEmail || profilesMap?.[ch?.from] || ch?.from || "A player";
      const requesterName = rawName.includes("@") ? rawName.split("@")[0] : rawName;
      let gameConfig = null;

      if (ch?.roomId) {
        try {
          const configSnap = await get(ref(db, `rooms/${ch.roomId}/gameConfig`));
          if (configSnap.exists()) gameConfig = configSnap.val() || null;
        } catch {}
      }

      if (cancelled) return;
      setPendingChallengePrompt({
        id: ch.id,
        requesterName,
        gameConfig
      });
    };

    loadInviteDetails().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [incomingChallenges, profilesMap]);
}
