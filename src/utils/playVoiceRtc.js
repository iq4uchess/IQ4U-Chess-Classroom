// Play WebRTC error-describer (extracted from src/pages/play.jsx in refactor phase C8).
// Pure module — no React, no Firebase, no Chessground, no UI, no top-level side effects.
//
// The body is relocated byte-for-byte from the component scope of play.jsx (it was declared
// inside the `Play()` body, immediately after `ensureLocalAudioStream`); the block was
// de-indented from the 2-space component-scope base to module scope — the same treatment
// `playClock.js` received in C5, `playFormat.js` in C6 and `playRoomPerm.js` in C7.
//
// No signature change was needed: unlike `getPlayerDisplayName` (C6) or `getRoomMovePermission`
// (C7), this helper already received its two inputs — `err` and `fallback` — as explicit
// arguments and closed over nothing from the `Play()` render closure. It is therefore a direct
// named export and `play.jsx` imports it by the same name, so the two call sites
// (`startRoomVoiceCall` and `acceptRoomVoiceCall`, each `describeRtcError(err, "…")` with a
// distinct fallback string) are textually unchanged.
//
// The remaining voice helpers (`getVoicePeerUid`, `cleanupVoiceListeners`, `cleanupVoicePeer`,
// `ensureLocalAudioStream`, `createVoicePeerConnection`) own `voicePeerRef` / refs / Firebase
// writes / `getUserMedia` and self-referential callbacks, so they stay put until the
// `playVoiceService.js` extraction (SVC4). See blueprint §9 / §19.

export const describeRtcError = (err, fallback) => {
  const name = String(err?.name || "").toLowerCase();
  const code = Number(err?.code);
  const msg = String(err?.message || "");
  if (name.includes("notallowed") || name.includes("security") || code === 18) {
    return "Microphone permission was denied. Allow mic access and retry.";
  }
  if (name.includes("notfound") || code === 8) {
    return "No microphone device was found on this device/browser.";
  }
  if (name.includes("notreadable")) {
    return "Microphone is busy or blocked by another app.";
  }
  if (name.includes("invalidstate")) {
    return "Live Chat state became invalid. Please try again.";
  }
  if (msg) return msg;
  return fallback;
};
