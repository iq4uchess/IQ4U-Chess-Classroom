// Play URL / room-id helpers (extracted from src/pages/play.jsx in refactor phase C4).
// Pure module — no React, no Firebase, no Chessground, no UI, no top-level side effects.
//
// Both function bodies are relocated byte-for-byte from the module scope of play.jsx;
// only `export ` was prepended to each signature.
//
// `generateRoomId` is deliberately NOT consolidated with the identically-bodied private
// helper in src/services/matchRoomService.js — merging them would change ownership and is
// out of scope for the structural refactor (blueprint §0), exactly as `getDests` was left
// un-consolidated in phase C3.
//
// `getPlayJoinParams` touches `window.location` only when CALLED (never at module scope),
// so importing this module has no side effect and is safe outside a browser.

export function generateRoomId() {
  return Math.random().toString(36).slice(2, 10);
}

export function getPlayJoinParams() {
  let room = "";
  let join = "";
  let seat = "";
  try {
    const qs = new URLSearchParams(window.location.search || "");
    room = (qs.get("room") || "").trim();
    join = (qs.get("join") || "").trim();
    seat = (qs.get("seat") || "").trim().toLowerCase();
  } catch {}

  // HashRouter links come as: #/play?room=...&join=1
  if (!room || !join) {
    try {
      const hash = String(window.location.hash || "");
      const qIndex = hash.indexOf("?");
      if (qIndex >= 0) {
        const hqs = new URLSearchParams(hash.slice(qIndex + 1));
        room = room || (hqs.get("room") || "").trim();
        join = join || (hqs.get("join") || "").trim();
        seat = seat || (hqs.get("seat") || "").trim().toLowerCase();
      }
    } catch {}
  }
  return { room, join, seat: seat === "white" || seat === "black" ? seat : "" };
}
