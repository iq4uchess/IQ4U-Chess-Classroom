// Play voice-listener effects (extracted from src/pages/play.jsx in refactor phase E19).
//
// Owns two CONTIGUOUS effects:
//   E39 — the `listenVoiceCall` subscription (deps
//         `[currentRoom, user?.uid, aiMode, roomParticipants, profilesMap, voiceCallState]`),
//         returning its unsubscribe as the effect cleanup.
//   E40 — the unmount-only peer cleanup (deps `[]`), returning a cleanup that calls
//         `cleanupVoicePeer()`.
//
// Effect-order contract (blueprint §4 / §7 / §12): E39 and E40 are CONTIGUOUS in the original
// 42-effect sequence (right after E38 of `usePlayActionPrompt`, immediately before E41/E42 of
// `usePlayUndoLock`). Because they are contiguous, this hook is called exactly ONCE at the E39
// source position (after `usePlayActionPrompt`, before `usePlayUndoLock`) and both effects are
// declared inside that single call in the same relative order, so the 42-effect sequence is
// byte-identical (Global Behavior Preservation Rule §0, which overrides the single-listing in §4).
//
// `voiceCtx` and `cleanupVoicePeer` are owned by `play.jsx` (they close over the full Play closure)
// and are passed in via `deps`; `listenVoiceCall` is imported directly here. All effect bodies, dep
// arrays and closure captures are relocated byte-for-byte. No runtime behavior is changed.
import { useEffect } from "react";
import { listenVoiceCall } from "../../services/playVoiceService.js";

export function usePlayVoiceListener(deps) {
  const {
    currentRoom,
    user,
    aiMode,
    roomParticipants,
    profilesMap,
    voiceCallState,
    voiceCtx,
    cleanupVoicePeer
  } = deps;

  useEffect(() => {
    return listenVoiceCall(voiceCtx());
  }, [currentRoom, user?.uid, aiMode, roomParticipants, profilesMap, voiceCallState]);

  useEffect(() => {
    return () => {
      cleanupVoicePeer();
    };
  }, []);
}
