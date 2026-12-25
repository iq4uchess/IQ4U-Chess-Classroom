// Play pending-action-prompt dismiss effect (extracted from src/pages/play.jsx in refactor phase E18).
//
// Owns a single effect: E38 (the pending-action-prompt auto-dismiss — when `roomRequests` shows the
// request backing the current `pendingActionPrompt` has disappeared, or the current user has already
// approved it, clear `pendingActionPrompt`; deps `[roomRequests, pendingActionPrompt, user?.uid]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E38 is an isolated effect in the original
// 42-effect sequence (right after E37 of `usePlayChallengePrompt`, immediately before E39 of
// `usePlayVoiceListener`). Because it stands alone, this hook is called exactly ONCE at the E38
// source position (after `usePlayChallengePrompt`, before `usePlayVoiceListener`) and the effect is
// declared inside that call so the 42-effect sequence is byte-identical (Global Behavior
// Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";

export function usePlayActionPrompt(deps) {
  const { roomRequests, pendingActionPrompt, user, setPendingActionPrompt } = deps;

  useEffect(() => {
    if (!pendingActionPrompt) return;
    const req = roomRequests?.[pendingActionPrompt.type];
    if (!req) {
      setPendingActionPrompt(null);
      return;
    }
    if (!user?.uid) return;
    const approvals = req.approvals || {};
    if (approvals[user.uid]) {
      setPendingActionPrompt(null);
    }
  }, [roomRequests, pendingActionPrompt, user?.uid]);
}
