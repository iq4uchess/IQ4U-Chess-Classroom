// Play display/format helpers (extracted from src/pages/play.jsx in refactor phase C6).
// Pure module — no React, no Firebase, no Chessground, no UI, no top-level side effects.
//
// All five function bodies are relocated byte-for-byte from the component scope of
// play.jsx (they were declared inside the `Play()` body, between `updateNotation` and
// `getRoomMovePermission`); only `export ` was prepended to each `const` declaration and
// the block was de-indented from the 2-space component-scope base to module scope — the
// same treatment `playClock.js` received in phase C5.
//
// ONE signature change, required to make the module pure (blueprint §9): the original
// `getPlayerDisplayName(uid)` read `roomParticipants` and `profilesMap` from the render
// closure of `Play()`. They are now explicit parameters, following the established
// `getStudentLabel(uid, boardEmail, presenceEmail, profileMap, liveBoardsMap)` pattern in
// src/utils/studentLabels.js. Behavior is unchanged: the sole call site is inside
// `resolvePlayerDisplayName`, which is declared in the SAME render closure, so the values
// it forwards are the very same objects the helper used to capture.
//
// `emailToName` is deliberately NOT consolidated with the same-named export of
// src/utils/studentLabels.js — the two differ (`"Unknown"` vs `""` for a falsy input, and
// the Admin one `String()`-coerces). Merging them would change behavior and is out of
// scope for the structural refactor (blueprint §0), exactly as `generateRoomId` was left
// un-consolidated with src/services/matchRoomService.js in phase C4.

export const getPlayerDisplayName = (uid, roomParticipants, profilesMap) => {
  if (!uid) return "A player";
  const participantEmail = roomParticipants.find((p) => p.uid === uid)?.email || "";
  const profileEmail = profilesMap?.[uid] || "";
  const email = participantEmail || profileEmail;
  if (email && email.includes("@")) return email.split("@")[0];
  if (email) return email;
  return uid;
};

export const emailToName = (email) => {
  if (!email) return "Unknown";
  return email.includes("@") ? email.split("@")[0] : email;
};

export const getInviteColorForUser = (config, uid) => {
  if (!config || !uid) return "Unknown";
  if (config.whiteUid === uid) return "White";
  if (config.blackUid === uid) return "Black";
  return "Unknown";
};

export const getInviteTimeLabel = (config) => {
  if (!config || config.clockMode === "unlimited") return "Unlimited";
  const minutes = Number(config.minutes);
  return Number.isFinite(minutes) && minutes > 0 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : "Time not specified";
};

export const getConfiguredPlayerColor = (config, uid) => {
  if (!config?.locked || !uid) return null;
  const whiteUid = String(config.whiteUid || "");
  const blackUid = String(config.blackUid || "");
  if (!whiteUid || !blackUid || whiteUid === blackUid) return null;
  if (whiteUid === uid) return "white";
  if (blackUid === uid) return "black";
  return null;
};
