// Play room move-permission gate (extracted from src/pages/play.jsx in refactor phase C7).
// Pure module — no React, no Firebase, no Chessground, no UI, no top-level side effects.
//
// The body is relocated byte-for-byte from the component scope of play.jsx (it was declared
// inside the `Play()` body, immediately after `updateNotation` and before
// `setClockFromInput`); only the signature line changed and the block was de-indented from
// the 2-space component-scope base to module scope — the same treatment `playClock.js`
// received in C5 and `playFormat.js` in C6.
//
// SIGNATURE CHANGE (required to make the module pure, blueprint §9): the original read its
// eight inputs — `currentRoomRef`, `isParticipantRef`, `spectatingRef`,
// `roomGameConfigLoadedRef`, `roomStatusRef`, `roomGameConfigRef`, `userUidRef`, `chessRef`
// — from the `Play()` render closure. They are now a single destructured `refs` argument.
// This is safe in a way `getPlayerDisplayName` (C6) was not: every input is a **ref object**,
// never a `useState` value, so nothing is captured — each `.current` is still read inside
// this function at CALL time, exactly as before (blueprint §9: "reads ONLY refs (safe)").
// `play.jsx` keeps a zero-argument `getRoomMovePermission` wrapper that forwards the same
// eight ref objects, so all three call sites (`updateGround`, `handlePlayerMove`,
// `syncRoomMove`) are unchanged.
//
// This gate is CLIENT-SIDE ONLY and is NOT a security boundary — the Firebase rules are
// effectively open (see docs/firebase/RULES.md and docs/AI/AI-RULES.md Hard DON'T #2). The
// only server-enforced checks live in the `applyRoomMove` transaction. Do not add
// "security" here.

import { getConfiguredPlayerColor } from "./playFormat.js";

export const getRoomMovePermission = ({
  currentRoomRef,
  isParticipantRef,
  spectatingRef,
  roomGameConfigLoadedRef,
  roomStatusRef,
  roomGameConfigRef,
  userUidRef,
  chessRef
}) => {
  const roomId = currentRoomRef.current;
  if (!roomId) {
    return { allowed: true, configured: false, color: null };
  }

  if (!isParticipantRef.current || spectatingRef.current) {
    return { allowed: false, configured: false, color: null };
  }

  // Do not allow a move while a newly selected room's lifecycle/config is
  // still loading. Legacy rooms without gameConfig are allowed once loaded.
  if (!roomGameConfigLoadedRef.current || roomStatusRef.current !== "active") {
    return { allowed: false, configured: false, color: null };
  }

  const config = roomGameConfigRef.current;
  const configured = !!config?.locked;
  const color = configured ? getConfiguredPlayerColor(config, userUidRef.current) : null;
  if (configured && !color) {
    return { allowed: false, configured: true, color: null };
  }

  const chess = chessRef.current;
  const turnColor = chess?.turn?.() === "b" ? "black" : "white";
  if (configured && color !== turnColor) {
    return { allowed: false, configured: true, color };
  }

  return { allowed: true, configured, color };
};
