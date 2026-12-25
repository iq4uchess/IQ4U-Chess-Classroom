import { initializeApp } from "firebase/app";
import {
  getAuth,
  onAuthStateChanged,
  connectAuthEmulator
} from "firebase/auth";
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  remove,
  serverTimestamp,
  onDisconnect,
  push,
  onValue,
  runTransaction,
  connectDatabaseEmulator
} from "firebase/database";
import { getFunctions, connectFunctionsEmulator, httpsCallable } from "firebase/functions";
import {
  applyMoveOnFen,
  deriveMoveMetadata,
  inferLastMoveBetweenFens
} from "../domain/chessMoves.js";
import { measurePlayFirebaseRead } from "./playFirebaseMetrics.js";
import { recordAdminFirebase } from "../utils/adminPerformanceMetrics.js";
import { toAdminStudentSummary } from "../utils/adminWatchIndex.js";
import { MATCH_LINK_TTL_MS } from "../constants/adminConstants.js";

/* ================= FIREBASE INIT ================= */

const firebaseConfig = {
  apiKey: "AIzaSyBCuUmL7uVgskHTBeND_p5P6dSu3PKT_tA",
  authDomain: "iq-4u-chess-classroom.firebaseapp.com",
  databaseURL:
    "https://iq-4u-chess-classroom-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "iq-4u-chess-classroom",
  storageBucket: "iq-4u-chess-classroom.firebasestorage.app",
  messagingSenderId: "1060489675743",
  appId: "1:1060489675743:web:a46bd459cad56b6508fa6a"
};

export const useFirebaseEmulators = import.meta.env.DEV
  && import.meta.env.VITE_USE_FIREBASE_EMULATOR === "true";
const activeFirebaseConfig = useFirebaseEmulators
  ? {
      ...firebaseConfig,
      projectId: "demo-iq4u-admin",
      authDomain: "demo-iq4u-admin.firebaseapp.com",
      databaseURL: "https://demo-iq4u-admin-default-rtdb.firebaseio.com"
    }
  : firebaseConfig;

export const app = initializeApp(activeFirebaseConfig);

export const auth = getAuth(app);
export const db = getDatabase(app);
const configuredFunctionsRegion = useFirebaseEmulators
  ? (String(import.meta.env.VITE_FUNCTIONS_REGION || "").trim() || "asia-southeast1")
  : String(import.meta.env.VITE_FUNCTIONS_REGION || "").trim();
if (import.meta.env.PROD && !configuredFunctionsRegion) {
  throw new Error("Set VITE_FUNCTIONS_REGION after verifying the deployed Realtime Database region.");
}
// Callable Cloud Functions run in asia-southeast1 in both production and the
// local Firebase Functions Emulator unless overridden by VITE_FUNCTIONS_REGION.
export const functionsRegion = configuredFunctionsRegion || "asia-southeast1";
export const callableFunctions = getFunctions(app, functionsRegion);
if (useFirebaseEmulators) {
  // Opt-in development mode uses a demo project and localhost-only endpoints.
  // The SDK cannot fall back to the production project when these emulators are down.
  connectAuthEmulator(auth, "http://127.0.0.1:9099");
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
  connectFunctionsEmulator(callableFunctions, "127.0.0.1", 5001);
  console.info("[Firebase] Local Auth and Realtime Database emulators enabled.");
}
const roomMoveSideEffectQueues = new Map();
const DEFAULT_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const DEFAULT_START_FEN = DEFAULT_FEN;

function getFenTurnColor(fen) {
  const turn = String(fen || DEFAULT_FEN).trim().split(/\s+/)[1];
  return turn === "b" ? "black" : "white";
}

function createMoveError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, details);
  return error;
}

/* ================= AUTH ================= */

export function listenToAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

/* ================= PROFILES ================= */

/**
 * Ensure user profile exists.
 * This is display/profile data only. Trusted roles live under authorization/users/{uid}.
 */
export async function ensureUserProfile(uid, email) {
  if (!uid) return;

  const profileRef = ref(db, `profiles/${uid}`);
  try {
    const snapshot = await get(profileRef);

    if (!snapshot.exists()) {
      await update(profileRef, {
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        puzzleStats: {
          solved: 0,
          incorrect: 0,
          rating: "",
          balance: 0,
          updatedAt: serverTimestamp()
        }
      });
      return;
    }

    // Backfill missing profile fields for existing profiles.
    const profile = snapshot.val() || {};
    const updates = {};
    if ((!profile.email || profile.email === "") && email) {
      updates.email = email;
    }
    if (!profile.createdAt) {
      updates.createdAt = serverTimestamp();
    }
    if (!profile.puzzleStats) {
      updates.puzzleStats = {
        solved: 0,
        incorrect: 0,
        rating: "",
        balance: 0,
        updatedAt: serverTimestamp()
      };
    }
    if (Object.keys(updates).length > 0) {
      updates.updatedAt = serverTimestamp();
      await update(profileRef, updates);
    }
  } catch (err) {
    // Permission denied or network error when accessing profiles
    // Avoid throwing so auth flow doesn't break; log for debugging.
    console.warn('ensureUserProfile: could not read/write profile', err?.code || err);
  }
}

/* ================= PRESENCE ================= */

const presenceConnectionIds = new Map();
function getPresenceConnectionId(uid) {
  if (!presenceConnectionIds.has(uid)) presenceConnectionIds.set(uid, `c_${crypto.randomUUID()}`);
  return presenceConnectionIds.get(uid);
}

/**
 * Mark user online (Play/Admin pages only)
 */
export async function setUserOnline(uid) {
  if (!uid) return;
  const connectionPath = `presence/${uid}/connections/${getPresenceConnectionId(uid)}`;
  const connectionRef = ref(db, connectionPath);
  const lastActive = serverTimestamp();

  await update(ref(db), {
    [`presence/${uid}/online`]: true,
    [`presence/${uid}/lastActive`]: lastActive,
    [`presence/${uid}/connectionMode`]: 1,
    [`${connectionPath}/online`]: true,
    [`${connectionPath}/lastActive`]: serverTimestamp()
  });
  onDisconnect(connectionRef).remove();
}

export async function disconnectUserPresence(uid) {
  if (!uid) return;
  const connectionId = getPresenceConnectionId(uid);
  const connectionRef = ref(db, `presence/${uid}/connections/${connectionId}`);
  await remove(connectionRef).catch(() => {});
  presenceConnectionIds.delete(uid);
  const presenceRef = ref(db, `presence/${uid}`);
  await runTransaction(presenceRef, (current) => {
    if (!current) return null;
    if (Object.keys(current.connections || {}).length) return current;
    return null;
  }, { applyLocally: false }).catch(() => {});
}

export async function updateLastActive(uid) {
  if (!uid) return;

  const connectionPath = `presence/${uid}/connections/${getPresenceConnectionId(uid)}`;
  // Re-assert online status on every heartbeat. If the presence node was
  // deleted externally (e.g. live data wiped) the heartbeat would otherwise
  // recreate it with only `lastActive`, leaving the user flagged offline and
  // invisible to the Admin presence list until the next full login/refresh.
  const lastActive = serverTimestamp();

  await update(ref(db), {
    [`presence/${uid}/online`]: true,
    [`presence/${uid}/lastActive`]: lastActive,
    [`presence/${uid}/connectionMode`]: 1,
    [connectionPath]: { online: true, lastActive: serverTimestamp() }
  });
}

export async function setPresencePage(uid, page) {
  if (!uid) return;
  await update(ref(db, `presence/${uid}`), { page: String(page || "/").slice(0, 120) });
}

export async function getOnlineUsers() {
  const snap = await get(ref(db, "presence"));
  return snap.exists() ? snap.val() : {};
}

/* ================= ROOMS (CORE SYSTEM) ================= */

/**
 * Create a new room (online / vs-ai / ai-ai)
 */
/**
 * Create a new room using the SIMPLE room model.
 * rooms/{roomId}
 *  - meta: { createdBy, createdByEmail, createdAt }
 *  - participants: { uid: email }
 *  - spectators: { uid: true }
 *  - board: { fen, lastActionBy, updatedAt }
 *  - history: push entries { fen, by, ts }
 */
export async function createRoom({ createdBy, createdByEmail, participants = [] }) {
  const roomRef = push(ref(db, "rooms"));

  const participantsMap = {};
  // participants param can be array of {uid,email} or map; normalize
  if (Array.isArray(participants)) {
    participants.forEach((p) => {
      if (p && p.uid) participantsMap[p.uid] = p.email || null;
    });
  } else if (participants && typeof participants === "object") {
    Object.assign(participantsMap, participants);
  }

  // ensure creator is a participant
  if (createdBy) participantsMap[createdBy] = createdByEmail || null;

  await set(roomRef, {
    status: "active",
    meta: {
      createdBy: createdBy || null,
      createdByEmail: createdByEmail || null,
      createdAt: serverTimestamp()
    },
    participants: participantsMap,
    spectators: {},
    board: {
      fen: DEFAULT_START_FEN,
      lastActionBy: null,
      updatedAt: serverTimestamp(),
      rev: 0
    },
    history: {}
  });

  // push initial history entry
  await push(ref(db, `rooms/${roomRef.key}/history`), {
    fen: DEFAULT_START_FEN,
    by: createdBy || null,
    ts: serverTimestamp()
  });

  return roomRef.key;
}

/**
 * Join room safely (no duplicates)
 */
export async function joinRoom(roomId, uid, email) {
  if (!roomId || !uid) return;

  await update(ref(db, `rooms/${roomId}/participants`), {
    [uid]: email || null
  });
}

export async function leaveRoom(roomId, uid) {
  if (!roomId || !uid) return;
  await remove(ref(db, `rooms/${roomId}/participants/${uid}`));
  // also remove spectator if present
  await remove(ref(db, `rooms/${roomId}/spectators/${uid}`));
}

export async function addSpectator(roomId, uid) {
  if (!roomId || !uid) return;
  if (auth.currentUser?.uid !== uid) throw new Error("Spectator identity must match the signed-in account.");
  const operationId = globalThis.crypto?.randomUUID?.() || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  await httpsCallable(callableFunctions, "setRoomSpectatorCallable")({ roomId, joined: true, operationId });
}

export async function removeSpectator(roomId, uid) {
  if (!roomId || !uid) return;
  if (auth.currentUser?.uid !== uid) throw new Error("Spectator identity must match the signed-in account.");
  const operationId = globalThis.crypto?.randomUUID?.() || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  await httpsCallable(callableFunctions, "setRoomSpectatorCallable")({ roomId, joined: false, operationId });
}


/**
 * Update board state (participants only should call this).
 * This is a simple, append-safe model: update board object and push to history.
 * WATCHERS (spectators) must not write; they only listen.
 */
export async function updateRoomBoard(roomId, fen, by = null, drawings = null, expectedRev = null, lastMove = null, options = {}) {
  if (!roomId) return null;
  const authUid = auth.currentUser?.uid || null;
  if (authUid && by && authUid !== by) throw createMoveError("MOVE_ACTOR_MISMATCH", "Board actor does not match the signed-in player.");
  const operationId = globalThis.crypto?.randomUUID?.()
    || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  const isReset = options?.adminAction === "reset";
  const resetRequestId = options?.requestId || operationId;
  if (isReset) {
    console.log(`[RESET_SEND] requestId=${resetRequestId} type=room roomId=${roomId} by=${by} operationId=${operationId} expectedRev=${expectedRev ?? "null"} fen=${fen}`);
  }
  try {
    const result = await httpsCallable(callableFunctions, "setRoomBoardCallable")({
      roomId, fen, drawings: Array.isArray(drawings) ? drawings : [], lastMove: Array.isArray(lastMove) ? lastMove : [],
      operationId, expectedRevision: expectedRev == null ? null : (Number.isSafeInteger(Number(expectedRev)) ? Number(expectedRev) : null),
      adminAction: options?.adminAction || null,
      requestId: isReset ? resetRequestId : undefined
    });
    const rev = Number(result.data?.rev || 0);
    if (isReset) console.log(`[RESET_WRITE_OK] requestId=${resetRequestId} type=room roomId=${roomId} operationId=${operationId} rev=${rev}`);
    return rev;
  } catch (error) {
    if (isReset) console.error(`[RESET_WRITE_FAILED] requestId=${resetRequestId} type=room roomId=${roomId} operationId=${operationId} error=${String(error?.message || error?.code || error)}`);
    throw error;
  }
}

async function updateRoomBoardLegacy(roomId, fen, by = null, drawings = null, expectedRev = null, lastMove = null, options = {}) {
  if (!roomId) return;
  console.debug(`[firebase] updateRoomBoard room=${roomId} fen=${fen} by=${by} lastMove=${JSON.stringify(lastMove)} expectedRev=${expectedRev}`);

  const boardRef = ref(db, `rooms/${roomId}/board`);
  const tx = await runTransaction(
    boardRef,
    (current) => {
      const base = current && typeof current === "object" ? { ...current } : {};
      delete base.clockState;
      const rev = Number(base.rev || 0);
      if (expectedRev !== null && expectedRev !== undefined && rev !== expectedRev) {
        return;
      }

      // If a lastMove was provided, compute SAN/uci based on the current base.fen
      const moveMetadata = deriveMoveMetadata(base.fen, lastMove);

      return {
        ...base,
        fen,
        lastActionBy: by,
        updatedAt: serverTimestamp(),
        drawings: drawings || null,
        lastMove: Array.isArray(lastMove) ? lastMove : (base.lastMove || null),
        lastSan: moveMetadata?.san || base.lastSan || null,
        lastUci: moveMetadata?.uci || base.lastUci || null,
        adminAction: options?.adminAction || null,
        rev: rev + 1
      };
    },
    { applyLocally: false }
  );

  if (!tx.committed) {
    const err = new Error("BOARD_STALE");
    err.code = "BOARD_STALE";
    if (options?.adminAction === "reset") {
      console.error(`[RESET_WRITE_FAILED] requestId=${options?.requestId || "unknown"} type=room-legacy roomId=${roomId} error=BOARD_STALE expectedRev=${expectedRev ?? "null"}`);
    }
    throw err;
  }
  if (options?.adminAction === "reset") {
    console.log(`[RESET_WRITE_OK] requestId=${options?.requestId || "unknown"} type=room-legacy roomId=${roomId} rev=${Number(tx.snapshot?.val()?.rev || 0)}`);
  }

  // push history entry (append-only to avoid race conditions)
  try {
    const state = tx.snapshot?.val() || {};
    await push(ref(db, `rooms/${roomId}/history`), {
      fen: state.fen || fen || null,
      by: by || null,
      ts: serverTimestamp(),
      san: state.lastSan || null,
      uci: state.lastUci || null,
      lastMove: Array.isArray(state.lastMove) ? state.lastMove : null
    });
  } catch (e) {
    // still continue
  }

  // Also mirror the latest room board to each participant's liveBoard so
  // watchers (admin) that subscribe to a student's liveBoards receive
  // both players' moves immediately.
  try {
    const partsSnap = await get(ref(db, `rooms/${roomId}/participants`));
    const parts = partsSnap.exists() ? Object.keys(partsSnap.val() || {}) : [];
    const state = tx.snapshot?.val() || {};
    if (parts.length) {
      const tasks = parts.map((uid) =>
        updateLiveBoardFields(uid, {
          fen: state.fen || fen || null,
          drawings: drawings || null,
          source: options?.adminAction ? "admin" : "room",
          adminAction: options?.adminAction || null,
          page: "play",
          roomId,
          lastActionBy: by || null,
          lastMove: Array.isArray(state.lastMove) ? state.lastMove : null,
          lastSan: state.lastSan || null,
          lastUci: state.lastUci || null,
          updatedAt: serverTimestamp()
        }).catch(() => {})
      );
      await Promise.allSettled(tasks);
    }
  } catch (e) {
    // ignore errors mirroring to liveBoards to avoid breaking core update flow
    if (options?.adminAction === "reset") {
      console.warn(`[RESET_WRITE_FAILED] requestId=${options?.requestId || "unknown"} stage=room-mirror-read roomId=${roomId} error=${String(e?.message || e?.code || e)}`);
    }
  }

  return Number(tx.snapshot?.val()?.rev || 0);
}

export function normalizeFen(fen) {
  if (!fen || fen === "startpos") return DEFAULT_START_FEN;
  return fen;
}

/**
 * Apply a single move transactionally against latest room board state.
 * This avoids stale full-FEN overwrites when two clients move close together.
 */
export async function applyRoomMove(roomId, move, by = null, drawings = null, options = {}) {
  if (!roomId || !move?.from || !move?.to) return null;
  const authUid = auth.currentUser?.uid || null;
  if (authUid && by && authUid !== by) throw createMoveError("MOVE_ACTOR_MISMATCH", "Move actor does not match the signed-in player.");
  const operationId = globalThis.crypto?.randomUUID?.()
    || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`;
  try {
    const result = await httpsCallable(callableFunctions, "applyRoomMoveCallable")({
      roomId,
      move: { from: move.from, to: move.to, promotion: move.promotion || "q" },
      drawings: Array.isArray(drawings) ? drawings : [],
      expectedRevision: Number.isSafeInteger(Number(options?.expectedRevision)) ? Number(options.expectedRevision) : 0,
      operationId
    });
    return result.data;
  } catch (error) {
    const failure = createMoveError(
      error?.code === "functions/failed-precondition" ? "MOVE_ILLEGAL_OR_STALE" : (error?.code || "MOVE_COMMIT_FAILED"),
      error?.message || "Move could not be committed."
    );
    throw failure;
  }
}

export async function claimRoomDraw({ roomId, reason, expectedRevision }) {
  const result = await httpsCallable(callableFunctions, "claimRoomDrawCallable")({
    roomId,
    reason,
    expectedRevision: Number(expectedRevision),
    operationId: globalThis.crypto?.randomUUID?.() || `draw-claim-${Date.now()}`,
  });
  return result.data;
}

async function applyRoomMoveLegacy(roomId, move, by = null, drawings = null, options = {}) {
  if (!roomId || !move?.from || !move?.to) return null;
  const authUid = auth.currentUser?.uid || null;
  if (authUid && by && authUid !== by) {
    throw createMoveError("MOVE_ACTOR_MISMATCH", "Move actor does not match the signed-in player.");
  }
  const actorUid = by || authUid;

  const [configSnap, statusSnap, metaSnap] = await Promise.all([
    get(ref(db, `rooms/${roomId}/gameConfig`)),
    get(ref(db, `rooms/${roomId}/status`)),
    get(ref(db, `rooms/${roomId}/meta`))
  ]);
  const gameConfig = configSnap.exists() ? configSnap.val() || null : null;
  const roomStatus = statusSnap.exists() ? String(statusSnap.val() || "") : "active";
  const meta = metaSnap.exists() ? metaSnap.val() || {} : {};
  if (roomStatus !== "active") {
    throw createMoveError("ROOM_NOT_ACTIVE", "Moves are allowed only in an active room.");
  }

  let assignedColor = null;
  let seats = null;
  // Admin-generated link rooms always take their seat ownership from matchSeats,
  // even if an older/locked gameConfig is still present from a previous session.
  // Also prefer matchSeats whenever populated: older rooms may have lost shareMode
  // while retaining the authoritative seat claims shown by PlayOnline.
  const matchSeats = meta.matchSeats && typeof meta.matchSeats === "object" ? meta.matchSeats : {};
  if (meta.shareMode === "link" || Object.keys(matchSeats).length > 0) {
    let legacySeats = {};
    if (!Object.keys(matchSeats).length) {
      const seatsSnap = await get(ref(db, `rooms/${roomId}/seats`));
      legacySeats = seatsSnap.exists() ? seatsSnap.val() || {} : {};
    }
    const mergedSeats = { ...legacySeats, ...matchSeats };
    if (Object.keys(mergedSeats).length) seats = mergedSeats;
  }
  if (seats) {
    const actorIsWhite = !!actorUid && seats.white?.uid === actorUid;
    const actorIsBlack = !!actorUid && seats.black?.uid === actorUid;
    if (actorIsWhite && actorIsBlack) {
      throw createMoveError("DUPLICATE_MATCH_SEAT", "This account is assigned to both match colors. Reopen the correct seat link to repair the assignment.");
    }
    if (actorIsWhite) assignedColor = "white";
    else if (actorIsBlack) assignedColor = "black";
    if (!assignedColor) {
      throw createMoveError("MOVE_NOT_ASSIGNED", "You are not assigned a color in this room.");
    }
  } else if (gameConfig?.locked) {
    const whiteUid = String(gameConfig.whiteUid || "");
    const blackUid = String(gameConfig.blackUid || "");
    if (!whiteUid || !blackUid || whiteUid === blackUid) {
      throw createMoveError("INVALID_GAME_CONFIG", "The room has an invalid player-color configuration.");
    }
    if (actorUid === whiteUid) assignedColor = "white";
    if (actorUid === blackUid) assignedColor = "black";
    if (!assignedColor) {
      throw createMoveError("MOVE_NOT_ASSIGNED", "You are not assigned a color in this room.");
    }
  }

  const boardRef = ref(db, `rooms/${roomId}/board`);
  let rejectionCode = "MOVE_ILLEGAL_OR_STALE";
  let movingColor = null;
  const tx = await runTransaction(
    boardRef,
    (current) => {
      const base = current && typeof current === "object" ? { ...current } : {};
      delete base.clockState;
      movingColor = getFenTurnColor(base.fen);
      if (assignedColor && getFenTurnColor(base.fen) !== assignedColor) {
        rejectionCode = "MOVE_NOT_YOUR_TURN";
        return;
      }
      const applied = applyMoveOnFen(base.fen || DEFAULT_START_FEN, move);
      if (!applied) return;
      const rev = Number(base.rev || 0);

      return {
        ...base,
        fen: applied.nextFen,
        lastActionBy: by,
        updatedAt: serverTimestamp(),
        drawings: drawings || null,
        lastMove: Array.isArray(applied.lastMove) ? applied.lastMove : [move.from, move.to],
        lastSan: applied.san || null,
        lastUci: applied.uci || null,
        rev: rev + 1
      };
    },
    { applyLocally: false }
  );

  if (!tx.committed) {
    throw createMoveError(rejectionCode, rejectionCode === "MOVE_NOT_YOUR_TURN"
      ? "It is not your assigned turn."
      : "The move is illegal or the board is stale.", {
        assignedColor,
        boardColor: movingColor
      });
  }
  const state = tx.snapshot?.val() || {};
  const finishMoveSideEffects = async () => {
    // Any new move creates a new history branch. Redo entries from the old branch
    // must not be re-appended after this position.
    try {
      const redoSnap = await get(ref(db, `rooms/${roomId}/redoStack`));
      const redoKeys = Object.keys(redoSnap.val() || {});
      await Promise.all(redoKeys.map((key) => remove(ref(db, `rooms/${roomId}/redoStack/${key}`))));
    } catch {}
    try {
      await advanceRoomClock(roomId, movingColor, getFenTurnColor(state.fen));
    } catch (clockError) {
      console.warn("[room move] Board move committed, but room clock update failed.", clockError?.code || clockError?.message || clockError);
    }

    try {
      await push(ref(db, `rooms/${roomId}/history`), {
        fen: state.fen || null,
        by: by || null,
        ts: serverTimestamp(),
        san: state.lastSan || null,
        uci: state.lastUci || null,
        lastMove: Array.isArray(state.lastMove) ? state.lastMove : null
      });
    } catch {}

    // Mirror the committed board for Admin without delaying the player's move acknowledgement.
    try {
      const partsSnap = await get(ref(db, `rooms/${roomId}/participants`));
      const parts = partsSnap.exists() ? Object.keys(partsSnap.val() || {}) : [];
      if (parts.length) {
        await Promise.allSettled(parts.map((uid) =>
          updateLiveBoardFields(uid, {
            fen: state.fen || null,
            drawings: drawings || null,
            source: "room",
            page: "play",
            roomId,
            lastActionBy: by || null,
            lastMove: Array.isArray(state.lastMove) ? state.lastMove : null,
            lastSan: state.lastSan || null,
            lastUci: state.lastUci || null,
          updatedAt: serverTimestamp()
        }).catch((mirrorError) => {
          if (options?.adminAction === "reset") {
            console.warn(`[RESET_WRITE_FAILED] requestId=${options?.requestId || "unknown"} stage=room-mirror studentUid=${uid} error=${String(mirrorError?.message || mirrorError?.code || mirrorError)}`);
          }
        })
        ));
      }
    } catch {}
  };
  if (options?.awaitSideEffects === false) {
    const previous = roomMoveSideEffectQueues.get(roomId) || Promise.resolve();
    const pending = previous.catch(() => {}).then(finishMoveSideEffects);
    roomMoveSideEffectQueues.set(roomId, pending);
    pending.catch((sideEffectError) => {
      console.warn("[room move] Post-commit sync failed.", sideEffectError?.code || sideEffectError?.message || sideEffectError);
    }).finally(() => {
      if (roomMoveSideEffectQueues.get(roomId) === pending) roomMoveSideEffectQueues.delete(roomId);
    });
  } else {
    await finishMoveSideEffects();
  }

  return {
    fen: state.fen || null,
    rev: Number(state.rev || 0),
    lastMove: Array.isArray(state.lastMove) ? state.lastMove : null
  };
}

/**
 * Advance the single canonical room clock after a legal move.
 * The transaction reads the latest canonical state so concurrent moves cannot
 * deduct time from a stale client copy.
 */
async function advanceRoomClock(roomId, movingColor = null, nextColor = null) {
  if (!roomId) return null;
  let serverOffset = 0;
  try {
    const offsetSnap = await get(ref(db, ".info/serverTimeOffset"));
    serverOffset = Number(offsetSnap.val() || 0);
  } catch {}
  const clockRef = ref(db, `rooms/${roomId}/clockState`);
  const tx = await runTransaction(
    clockRef,
    (current) => {
      if (!current || typeof current !== "object") return current;
      if (current.status === "ready" && current.autoStartOnFirstMove === true) {
        const nextActiveColor = nextColor === "black" || nextColor === "white"
          ? nextColor
          : (movingColor === "black" ? "white" : "black");
        return {
          ...current,
          status: "running",
          activeColor: nextActiveColor,
          startedAt: serverTimestamp(),
          revision: Number(current.revision || 0) + 1
        };
      }
      if (current.status !== "running") {
        return current;
      }

      // Keep the clock aligned with the board turn. This also repairs old
      // rooms whose activeColor drifted away from the FEN turn.
      const activeColor = movingColor === "black" || movingColor === "white"
        ? movingColor
        : (current.activeColor === "black" ? "black" : "white");
      const activeMsKey = activeColor === "black" ? "blackMs" : "whiteMs";
      const activeMs = Math.max(0, Number(current[activeMsKey] || 0));
      const startedAt = Number(current.startedAt || 0);
      const elapsed = startedAt > 0 ? Math.max(0, Date.now() + serverOffset - startedAt) : 0;
      if (current.clockMode === "unlimited") {
        return {
          ...current,
          activeColor: nextColor === "black" || nextColor === "white"
            ? nextColor
            : (activeColor === "white" ? "black" : "white"),
          startedAt: serverTimestamp(),
          revision: Number(current.revision || 0) + 1
        };
      }
      const remainingMs = Math.max(0, activeMs - elapsed);
      const revision = Number(current.revision || 0) + 1;

      if (remainingMs <= 0) {
        return {
          ...current,
          [activeMsKey]: 0,
          status: "ended",
          startedAt: null,
          endedAt: serverTimestamp(),
          revision
        };
      }

      return {
        ...current,
        [activeMsKey]: remainingMs,
        activeColor: nextColor === "black" || nextColor === "white"
          ? nextColor
          : (activeColor === "white" ? "black" : "white"),
        startedAt: serverTimestamp(),
        revision
      };
    },
    { applyLocally: false }
  );

  return tx.snapshot?.val() || null;
}

/**
 * Start the canonical clock for an online room.
 * Uses a transaction so only one client can change status from "ready" to "running".
 */
export async function startRoomClock(roomId, uid, initialMs, activeColor = "white", clockMode = "minutes") {
  if (!roomId || !uid) return null;
  const clockRef = ref(db, `rooms/${roomId}/clockState`);
  const tx = await runTransaction(
    clockRef,
    (current) => {
      const existing = current || {};
      if (existing.status === "running") return;
      return {
        status: "running",
        activeColor: activeColor === "black" ? "black" : "white",
        whiteMs: initialMs,
        blackMs: initialMs,
        startedAt: serverTimestamp(),
        clockMode,
        revision: 1,
        startedBy: uid
      };
    },
    { applyLocally: false }
  );
  if (!tx.committed) return null;
  return tx.snapshot?.val() || null;
}

/**
 * Reset the canonical clock for an online room.
 */
export async function resetRoomClock(roomId) {
  if (!roomId) return;
  await set(ref(db, `rooms/${roomId}/clockState`), null);
}

async function pauseRoomClockForUndo(roomId) {
  if (!roomId) return null;
  const clockRef = ref(db, `rooms/${roomId}/clockState`);
  const tx = await runTransaction(
    clockRef,
    (current) => {
      const existing = current && typeof current === "object"
        ? current
        : {
            activeColor: "white",
            whiteMs: null,
            blackMs: null,
            startedAt: null,
            revision: 0
          };

      if (existing.status === "ended") return existing;
      if (existing.status === "paused" && existing.pauseReason === "undo") return existing;

      const next = {
        ...existing,
        status: "paused",
        pauseReason: "undo",
        startedAt: null,
        pausedAt: serverTimestamp(),
        revision: Number(existing.revision || 0) + 1
      };

      if (existing.status === "running") {
        const activeColor = existing.activeColor === "black" ? "black" : "white";
        const activeMsKey = activeColor === "black" ? "blackMs" : "whiteMs";
        const activeMs = Math.max(0, Number(existing[activeMsKey] || 0));
        const startedAt = Number(existing.startedAt || 0);
        const elapsed = startedAt > 0 ? Math.max(0, Date.now() - startedAt) : 0;
        next[activeMsKey] = Math.max(0, activeMs - elapsed);
      }

      return next;
    },
    { applyLocally: false }
  );
  return tx.snapshot?.val() || null;
}

async function resumeRoomClockAfterUndo(roomId, activeColor = null) {
  if (!roomId) return null;
  const clockRef = ref(db, `rooms/${roomId}/clockState`);
  const tx = await runTransaction(
    clockRef,
    (current) => {
      if (!current || typeof current !== "object") return current;
      if (current.status !== "paused" || current.pauseReason !== "undo") return current;
      return {
        ...current,
        status: "running",
        pauseReason: null,
        activeColor: activeColor === "black" ? "black" : (activeColor === "white" ? "white" : current.activeColor || "white"),
        startedAt: serverTimestamp(),
        pausedAt: null,
        revision: Number(current.revision || 0) + 1
      };
    },
    { applyLocally: false }
  );
  return tx.snapshot?.val() || null;
}

/**
 * Update only drawings on a room board (no history entry).
 */
export async function updateRoomDrawings(roomId, drawings = null, by = null) {
  if (!roomId) return;
  await update(ref(db, `rooms/${roomId}/board`), {
    drawings: drawings || null,
    lastActionBy: by || null,
    updatedAt: serverTimestamp()
  });

  // Mirror drawings update to participants' liveBoards as well so watchers
  // see the latest annotations.
  try {
    const partsSnap = await get(ref(db, `rooms/${roomId}/participants`));
    const parts = partsSnap.exists() ? Object.keys(partsSnap.val() || {}) : [];
    if (parts.length) {
      const tasks = parts.map((uid) =>
        updateLiveBoardFields(uid, {
          drawings: drawings || null,
          source: "room",
          page: "play",
          roomId,
          lastActionBy: by || null,
          updatedAt: serverTimestamp()
        }).catch(() => {})
      );
      await Promise.allSettled(tasks);
    }
  } catch (e) {
    // ignore
  }
}

/** Dedicated annotation channel, separate from Play/Admin board position sync. */
function boardAnnotationPath(scope, id) {
  if (!id || !["room", "student"].includes(scope)) return null;
  return `boardAnnotations/${scope}s/${id}`;
}

export async function writeBoardAnnotations({ scope, id, shapes = [], by = null } = {}) {
  const path = boardAnnotationPath(scope, id);
  if (!path) return;
  void by; // Server derives updatedBy from the authenticated callable context.
  await httpsCallable(callableFunctions, "writeBoardAnnotationCallable")({
    scope, id, shapes: Array.isArray(shapes) ? shapes : [], clientAt: Date.now()
  });
}

export function listenBoardAnnotations({ scope, id, callback } = {}) {
  const path = boardAnnotationPath(scope, id);
  if (!path || typeof callback !== "function") return () => {};
  return onValue(ref(db, path), (snap) => callback(snap.exists() ? snap.val() : null));
}

/**
 * Subscribe to room board updates
 */
export function listenRoomBoard(roomId, callback) {
  const r = ref(db, `rooms/${roomId}/board`);
  recordAdminFirebase("subscribe", "room-board-selected");
  const unsubscribe = onValue(r, (snap) => {
    const value = snap.exists() ? snap.val() : null;
    recordAdminFirebase("callback", "room-board-selected", value);
    if (snap.exists()) {
      try { console.debug(`[firebase] listenRoomBoard room=${roomId} fen=${value?.fen || ""}`); } catch (e) {}
      callback(value);
    }
  });
  return () => {
    recordAdminFirebase("unsubscribe", "room-board-selected");
    unsubscribe();
  };
}

/* ================= LIVE BOARDS ================= */

const LIVE_BOARD_SUMMARY_FIELDS = [
  "fen", "drawings", "lastMove", "lastSan", "lastUci", "page", "roomId",
  "source", "adminAction", "email", "label", "gameId", "puzzlesCount",
  "incorrectCount", "rating", "balance", "playTraining"
];

function adminStudentIndexUpdates(uid, payload, timestamp) {
  const updates = {
    [`adminWatchIndex/students/${uid}/uid`]: uid,
    [`adminWatchIndex/students/${uid}/updatedAt`]: timestamp
  };
  const summary = toAdminStudentSummary(uid, payload);
  for (const field of LIVE_BOARD_SUMMARY_FIELDS) {
    if (Object.hasOwn(payload || {}, field)) updates[`adminWatchIndex/students/${uid}/${field}`] = summary[field] ?? null;
  }
  if (!Object.hasOwn(payload || {}, "fen") && payload?.state?.fen) {
    updates[`adminWatchIndex/students/${uid}/fen`] = payload.state.fen;
  }
  return updates;
}

async function updateLiveBoardFields(uid, payload) {
  const updates = {};
  for (const [field, value] of Object.entries(payload || {})) {
    updates[`liveBoards/${uid}/${field}`] = value;
  }
  Object.assign(updates, adminStudentIndexUpdates(uid, payload, payload?.updatedAt ?? serverTimestamp()));
  await update(ref(db), updates);
}

export async function updateLiveBoard(uid, payload = {}) {
  if (!uid) return;
  const timestamp = serverTimestamp();
  const updates = {
    [`liveBoards/${uid}/updatedAt`]: timestamp
  };
  for (const [field, value] of Object.entries(payload)) {
    updates[`liveBoards/${uid}/${field}`] = value;
  }
  updates[`liveBoards/${uid}/updatedAt`] = timestamp;
  Object.assign(updates, adminStudentIndexUpdates(uid, payload, timestamp));
  const isReset = payload?.adminAction === "reset";
  if (isReset) {
    console.log(`[RESET_SEND] requestId=${payload.requestId || "unknown"} type=liveboard studentUid=${uid} source=${payload.source || "null"} fen=${payload.fen || "null"}`);
  }
  try {
    await update(ref(db), updates);
    if (isReset) console.log(`[RESET_WRITE_OK] requestId=${payload.requestId || "unknown"} type=liveboard studentUid=${uid}`);
  } catch (error) {
    if (isReset) console.error(`[RESET_WRITE_FAILED] requestId=${payload.requestId || "unknown"} type=liveboard studentUid=${uid} error=${String(error?.message || error?.code || error)}`);
    throw error;
  }
}

// Admin reset writes must not include the student-owned compact index in the
// same multi-location update. The student's Play listener consumes the reset
// directly from this live-board record and acknowledges it as the owner.
export async function updateAdminLiveBoard(uid, payload = {}) {
  if (!uid) return;
  const isReset = payload?.adminAction === "reset";
  if (isReset) {
    console.log(`[RESET_SEND] requestId=${payload.requestId || "unknown"} type=admin-liveboard studentUid=${uid} fen=${payload.fen || "null"}`);
  }
  try {
    await update(ref(db, `liveBoards/${uid}`), {
      ...payload,
      updatedAt: serverTimestamp()
    });
    if (isReset) console.log(`[RESET_WRITE_OK] requestId=${payload.requestId || "unknown"} type=admin-liveboard studentUid=${uid}`);
  } catch (error) {
    if (isReset) console.error(`[RESET_WRITE_FAILED] requestId=${payload.requestId || "unknown"} type=admin-liveboard studentUid=${uid} error=${String(error?.message || error?.code || error)}`);
    throw error;
  }
}

export async function updateProfilePuzzleStats(uid, payload = {}) {
  if (!uid) return;
  try { console.debug(`[firebase] updateProfilePuzzleStats uid=${uid} payload=${JSON.stringify(payload)}`); } catch (e) {}
  try {
    await update(ref(db, `profiles/${uid}/puzzleStats`), {
      ...payload,
      updatedAt: serverTimestamp()
    });
  } catch (e) {
    console.warn(`[firebase] updateProfilePuzzleStats failed uid=${uid}`, e?.code || e);
  }
}

export function listenLiveBoard(uid, callback) {
  if (!uid) return () => {};
  // The compact index contains every field Admin pushes back to the active
  // student board. Listening to the full liveBoards row also downloads every
  // saved game and score history on each board update.
  const r = ref(db, `adminWatchIndex/students/${uid}`);
  recordAdminFirebase("subscribe", "admin-watch-index-student");
  const unsubscribe = onValue(r, (snap) => {
    const value = snap.exists() ? snap.val() : null;
    recordAdminFirebase("callback", "admin-watch-index-student", value);
    callback(value);
  });
  return () => {
    recordAdminFirebase("unsubscribe", "admin-watch-index-student");
    unsubscribe();
  };
}

export function listenAdminPlayReset(uid, callback) {
  if (!uid) return () => {};
  const resetRef = ref(db, `liveBoards/${uid}/adminAction`);
  const unsubscribe = onValue(resetRef, async (snap) => {
    if (snap.val() !== "reset") return;
    console.log(`[RESET_RECEIVED] studentUid=${uid} listener=listenAdminPlayReset`);
    try {
      const [boardSnap, indexSnap] = await Promise.all([
        get(ref(db, `liveBoards/${uid}`)),
        get(ref(db, `adminWatchIndex/students/${uid}`))
      ]);
      if (!boardSnap.exists()) {
        console.log(`[RESET_SKIPPED] studentUid=${uid} reason=board-missing listener=listenAdminPlayReset`);
        return;
      }
      const rawBoard = boardSnap.val() || {};
      const requestId = rawBoard.requestId || "unknown";
      const board = toAdminStudentSummary(uid, rawBoard);
      if (board.source !== "admin" || board.adminAction !== "reset") {
        console.log(`[RESET_SKIPPED] studentUid=${uid} requestId=${requestId} reason=source-or-action-mismatch source=${board.source ?? "null"} adminAction=${board.adminAction ?? "null"} listener=listenAdminPlayReset`);
        return;
      }
      // Room resets already publish the same reset to the compact index. Let
      // its existing listener handle those; this listener covers the direct
      // Admin-to-student reset path only.
      const indexed = indexSnap.exists() ? indexSnap.val() : null;
      if (indexed?.source === "admin" && indexed?.adminAction === "reset"
        && Number(indexed.updatedAt || 0) === Number(board.updatedAt || 0)) {
        console.log(`[RESET_SKIPPED] studentUid=${uid} requestId=${requestId} reason=room-index-duplicate boardUpdatedAt=${board.updatedAt ?? "null"} indexUpdatedAt=${indexed.updatedAt ?? "null"} listener=listenAdminPlayReset`);
        return;
      }
      console.log(`[RESET_RECEIVED] studentUid=${uid} requestId=${requestId} source=${board.source} adminAction=${board.adminAction} updatedAt=${board.updatedAt ?? "null"} fen=${board.fen || "null"} listener=listenAdminPlayReset`);
      callback(board);
    } catch (error) {
      console.warn(`[RESET_SKIPPED] studentUid=${uid} reason=read-error error=${String(error?.message || error?.code || error)} listener=listenAdminPlayReset`);
    }
  });
  return unsubscribe;
}

export async function getSavedPlayGame(uid, gameId) {
  if (!uid || !gameId) return null;
  const archivePath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const archiveSnapshot = await get(ref(db, archivePath));
  if (archiveSnapshot.exists()) return archiveSnapshot.val();
  if (gameId === "latest") {
    const latestSnapshot = await get(ref(db, `liveBoards/${uid}/savedPlay`));
    return latestSnapshot.exists() ? latestSnapshot.val() : null;
  }
  return null;
}

export function listenSavedPlayGameScores(uid, gameId, callback) {
  if (!uid || !gameId || typeof callback !== "function") return () => {};
  const scoresRef = ref(db, `liveBoards/${uid}/savedPlayGames/${gameId}/scoresByPly`);
  return onValue(scoresRef, (snapshot) => callback(snapshot.exists() ? snapshot.val() : {}), () => callback({}));
}

export async function getTacticsReviewAttempt(uid, attemptId) {
  if (!uid || !attemptId) return null;
  const snapshot = await get(ref(db, `users/${uid}/tacticsReview/${attemptId}`));
  return snapshot.exists() ? snapshot.val() : null;
}

export async function getLegacyLiveBoardSummary(uid) {
  if (!uid) return null;
  const snapshot = await get(ref(db, `liveBoards/${uid}`));
  return snapshot.exists() ? toAdminStudentSummary(uid, snapshot.val()) : null;
}

export function listenAdminStudentSummary(uid, callback) {
  if (!uid || typeof callback !== "function") return () => {};
  const summaryRef = ref(db, `adminWatchIndex/students/${uid}`);
  return onValue(summaryRef, (snapshot) => callback(snapshot.exists() ? snapshot.val() : null), () => callback(null));
}

export function listenTeacherStudentView(teacherUid, studentUid, generation, callback) {
  if (!teacherUid || !studentUid || !Number.isSafeInteger(Number(generation)) || typeof callback !== "function") return () => {};
  const path = `authorization/teacherStudentPairs/${teacherUid}/${studentUid}/teacherView/generations/${Number(generation)}/data`;
  const viewRef = ref(db, path);
  const unsubscribe = onValue(viewRef, (snap) => callback(snap.exists() ? snap.val() : null), () => callback(null));
  return () => unsubscribe();
}

/* ================= UNDO LOCK ================= */

/**
 * Admin-controlled per-student Undo Lock.
 * Field: undoLocks/{uid} = true | false  (absent === false === unlocked)
 * When true the student's Undo button is disabled everywhere (vs Stockfish,
 * Play with Friends and Live classroom) and no undo request is ever issued.
 */
export async function setUndoLock(uid, locked) {
  if (!uid) return;
  await httpsCallable(callableFunctions, "setTeacherControlCallable")({
    studentUid: uid, control: "undo", enabled: locked === true,
    operationId: globalThis.crypto?.randomUUID?.() || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`
  });
}

/** Subscribe to a single student's undo lock. */
export function listenUndoLock(uid, callback) {
  if (!uid) return () => {};
  const r = ref(db, `undoLocks/${uid}`);
  return onValue(
    r,
    (snap) => {
          callback(snap.exists() ? snap.val() === true : false);
    },
    (err) => {
      // Fail open: an unreadable lock must never trap the student with Undo disabled.
      console.log("UNDO ERROR", err);
      console.warn("[firebase] listenUndoLock failed", err?.code || err);
      callback(false);
    }
  );
}

/** Subscribe to every undo lock (admin side). */
export function listenUndoLocks(callback) {
  const r = ref(db, "undoLocks");
  return onValue(
    r,
    (snap) => {
      callback(snap.exists() ? (snap.val() || {}) : {});
    },
    (err) => {
      console.warn("[firebase] listenUndoLocks failed", err?.code || err);
      callback({});
    }
  );
}

/** Subscribe only to explicit target UIDs; never read a lock collection parent. */
export function listenLocksForUids(collection, uids, callback) {
  const values = {};
  const clean = [...new Set((uids || []).filter((uid) => typeof uid === "string" && uid))];
  if (!clean.length) { callback({}); return () => {}; }
  const unsubscribers = clean.map((uid) => onValue(ref(db, `${collection}/${uid}`), (snap) => {
    values[uid] = snap.exists() ? snap.val() : false;
    callback({ ...values });
  }, () => {
    // Preserve the existing fail-open lock behavior on read errors.
    values[uid] = false;
    callback({ ...values });
  }));
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

/* ================= ANSWER LOCK ================= */

/**
 * Admin-controlled per-student Answer Lock.
 * Field: answerLocks/{uid} = true | false  (absent === false === unlocked)
 * When true the student's Answer button is disabled everywhere (vs Stockfish,
 * Play with Friends, Live classroom and Tactics) and no answer reveal or
 * Stockfish analysis is ever started from it.
 */
export async function setAnswerLock(uid, locked) {
  if (!uid) return;
  await httpsCallable(callableFunctions, "setTeacherControlCallable")({
    studentUid: uid, control: "answer", enabled: locked === true,
    operationId: globalThis.crypto?.randomUUID?.() || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`
  });
}

/** Subscribe to a single student's answer lock. */
export function listenAnswerLock(uid, callback) {
  if (!uid) return () => {};
  const r = ref(db, `answerLocks/${uid}`);
  return onValue(
    r,
    (snap) => {
      callback(snap.exists() ? snap.val() === true : false);
    },
    (err) => {
      // Fail open: an unreadable lock must never trap the student with Answer disabled.
      console.warn("[firebase] listenAnswerLock failed", err?.code || err);
      callback(false);
    }
  );
}

/** Subscribe to every answer lock (admin side). */
export function listenAnswerLocks(callback) {
  const r = ref(db, "answerLocks");
  return onValue(
    r,
    (snap) => {
      callback(snap.exists() ? (snap.val() || {}) : {});
    },
    (err) => {
      console.warn("[firebase] listenAnswerLocks failed", err?.code || err);
      callback({});
    }
  );
}

/* ================= BOARD CONTROLS LOCK ================= */

/**
 * Admin-controlled per-student Board Controls Lock.
 * Field: boardControlsLocks/{uid} = { enabled: true, adminUid, sessionId, sessionGeneration, timestamp } | false | null
 * When enabled===true the student's board-control UI is hidden on both Play and Tactics
 * Trainer pages. The chessboard itself remains visible and playable.
 */
export async function setBoardControlsLock(uid, locked, options = {}) {
  if (!uid) return;
  try {
    await httpsCallable(callableFunctions, "setTeacherControlCallable")({
      studentUid: uid,
      control: "board",
      enabled: locked === true,
      ...(typeof options.expectedSessionId === "string" ? { expectedSessionId: options.expectedSessionId } : {}),
      ...(options.expectedSessionGeneration !== undefined ? { expectedSessionGeneration: options.expectedSessionGeneration } : {}),
      ...(options.expectedWatchGeneration !== undefined ? { expectedWatchGeneration: options.expectedWatchGeneration } : {}),
      ...(options.requireExactOwnership === true ? { requireExactOwnership: true } : {}),
      operationId: globalThis.crypto?.randomUUID?.() || `op_${Date.now()}_${Math.random().toString(36).slice(2)}_${Math.random().toString(36).slice(2)}`
    });
  } catch (error) {
    throw error;
  }
}

export async function getBoardControlsLocks(uids) {
  const result = {};
  const unique = [...new Set((uids || []).filter((uid) => typeof uid === "string" && uid))];
  await Promise.all(unique.map(async (uid) => {
    const snapshot = await get(ref(db, `boardControlsLocks/${uid}`));
    result[uid] = snapshot.exists() ? snapshot.val() : null;
  }));
  return result;
}

/** Subscribe to a single student's Board Controls Lock (raw value). */
export function listenBoardControlsLock(uid, callback) {
  if (!uid) return () => {};
  const r = ref(db, `boardControlsLocks/${uid}`);
  return onValue(
    r,
    (snap) => {
      callback(snap.exists() ? snap.val() : null);
    },
    (err) => {
      // Fail open: an unreadable lock must never trap the student.
      console.warn("[firebase] listenBoardControlsLock failed", err?.code || err);
      callback(null);
    }
  );
}

/** Subscribe to every Board Controls Lock (admin side - raw values). */
export function listenBoardControlsLocks(callback) {
  const r = ref(db, "boardControlsLocks");
  return onValue(
    r,
    (snap) => {
      callback(snap.exists() ? (snap.val() || {}) : {});
    },
    (err) => {
      console.warn("[firebase] listenBoardControlsLocks failed", err?.code || err);
      callback({});
    }
  );
}

/**
 * Listen to room history (append-only)
 */
export function listenRoomHistory(roomId, callback) {
  const r = ref(db, `rooms/${roomId}/history`);
  recordAdminFirebase("subscribe", "room-history");
  const unsubscribe = onValue(r, (snap) => {
    const value = snap.exists() ? snap.val() : {};
    recordAdminFirebase("callback", "room-history", value);
    callback(value);
  });
  return () => {
    recordAdminFirebase("unsubscribe", "room-history");
    unsubscribe();
  };
}

/**
 * REQUEST / APPROVE / PERFORM UNDO / REDO (simple, permission-based)
 * - requestAction: create a request at rooms/{roomId}/requests/{type} with approvals map
 * - approveAction: set approvals/{uid} = true
 * - performUndo: if approvals cover all participants, move last history entry to redoStack and set board to previous
 * - performRedo: if approvals cover all participants, pop from redoStack and push back into history and set board
 */
export async function requestAction(roomId, type, by) {
  if (!roomId || !type || !by) return;
  // If the requester already has explicit permission for this action, perform immediately
  try {
    const snap = await get(ref(db, `rooms/${roomId}`));
    const room = snap.exists() ? snap.val() : null;
    const perm = room?.permissions?.[type]?.allowed || {};
    if (perm[by]) {
      if (type === "undo") {
        await performUndo(roomId);
        return;
      }
      if (type === "redo") {
        await performRedo(roomId);
        return;
      }
    }
  } catch (err) {
    // ignore and fall through to creating request
  }

  const requestRef = ref(db, `rooms/${roomId}/requests/${type}`);
  const tx = await runTransaction(requestRef, (current) => {
    const requestAt = Number(current?.ts || 0);
    if (current && requestAt > 0 && Date.now() - requestAt < 60_000) return;
    return { by, approvals: { [by]: true }, ts: serverTimestamp() };
  }, { applyLocally: false });
  if (!tx.committed) return;

  if (type === "undo") {
    try {
      await pauseRoomClockForUndo(roomId);
    } catch (err) {
      await remove(requestRef);
      throw err;
    }
    return;
  }
}

export async function approveAction(roomId, type, uid) {
  if (!roomId || !type || !uid) return;
  const requestRef = ref(db, `rooms/${roomId}/requests/${type}`);
  await runTransaction(requestRef, (current) => {
    if (!current || current.processing || Date.now() - Number(current.ts || 0) >= 60_000) return;
    return { ...current, approvals: { ...(current.approvals || {}), [uid]: true } };
  }, { applyLocally: false });
}

export async function clearRequest(roomId, type) {
  if (!roomId || !type) return;
  await remove(ref(db, `rooms/${roomId}/requests/${type}`));
}

export async function rejectAction(roomId, type, uid) {
  if (!roomId || !type || !uid) return false;
  const requestRef = ref(db, `rooms/${roomId}/requests/${type}`);
  const tx = await runTransaction(
    requestRef,
    (current) => {
      if (!current || current.processing || current.by === uid) return;
      return null;
    },
    { applyLocally: false }
  );
  if (!tx.committed) return false;
  if (type === "undo") await resumeRoomClockAfterUndo(roomId);
  return true;
}

/** Subscribe to the canonical history for either a room game or a direct game. */
export function listenMoveHistory(target, callback) {
  if (!target?.type || !target?.id || typeof callback !== "function") return () => {};
  if (target.type === "room") return listenRoomHistory(target.id, callback);
  if (target.type !== "student") return () => {};
  const historyPath = target.gameId
    ? `liveBoards/${target.id}/savedPlayGames/${target.gameId}/moveHistory`
    : `liveBoards/${target.id}/moveHistory`; // read-only compatibility for pre-canonical active sessions
  const historyRef = ref(db, historyPath);
  recordAdminFirebase("subscribe", "canonical-student-game-history");
  const unsubscribe = onValue(historyRef, (snap) => {
    const value = snap.exists() ? snap.val() : [];
    recordAdminFirebase("callback", "canonical-student-game-history", value);
    callback(value);
  }, () => callback([]));
  return () => {
    recordAdminFirebase("unsubscribe", "canonical-student-game-history");
    unsubscribe();
  };
}

async function mirrorActionBoardToLiveBoards(roomId, board, by) {
  if (!roomId || !board) return;
  try {
    const partsSnap = await get(ref(db, `rooms/${roomId}/participants`));
    const participants = partsSnap.exists() ? Object.keys(partsSnap.val() || {}) : [];
    const updates = participants.map((uid) =>
      updateLiveBoardFields(uid, {
        fen: board.fen || null,
        drawings: board.drawings || null,
        source: "room",
        page: "play",
        roomId,
        lastActionBy: by || null,
        lastMove: Array.isArray(board.lastMove) ? board.lastMove : null,
        lastSan: board.lastSan || null,
        lastUci: board.lastUci || null,
        updatedAt: serverTimestamp()
      }).catch(() => {})
    );
    await Promise.allSettled(updates);
  } catch {}
}

export async function performUndo(roomId) {
  if (!roomId) return;

  // load participants, requests and history
  const snap = await get(ref(db, `rooms/${roomId}`));
  if (!snap.exists()) return;
  const room = snap.val();
  if (["ended", "cancelled", "expired", "rejected"].includes(room.status)) return;
  const participants = Object.keys(room.participants || {});
  const req = room.requests?.undo;
  const approvals = req?.approvals || {};

  // require approvals from all participants
  const approvedCount = Object.keys(approvals).length;
  if (approvedCount < participants.length) return; // not enough approvals

  const history = room.history || {};
  const entries = Object.entries(history).map(([k, v]) => ({ key: k, ...v })).filter((entry) => !entry.undone);
  if (entries.length < 2) return; // nothing to undo

  const requestRef = ref(db, `rooms/${roomId}/requests/undo`);
  const claimTx = await runTransaction(
    requestRef,
    (current) => {
      if (!current || current.processing) return;
      const requestAt = Number(current.ts || 0);
      if (!Number.isSafeInteger(requestAt) || requestAt <= 0 || requestAt > Date.now()
        || Date.now() - requestAt >= 60_000) return;
      const currentApprovals = current.approvals || {};
      if (Object.keys(currentApprovals).length < participants.length) return;
      return { ...current, processing: true };
    },
    { applyLocally: false }
  );
  if (!claimTx.committed) return;

  await pauseRoomClockForUndo(roomId);

  // sort by ts to find latest
  entries.sort((a, b) => (Number(a.ts || 0) - Number(b.ts || 0)) || String(a.key).localeCompare(String(b.key)));
  const last = entries[entries.length - 1];
  const prev = entries[entries.length - 2];

  // Mark the current record first with an existence-checked transaction. A
  // concurrent permanent cleanup must not let a stale undo recreate its key.
  const historyMark = await runTransaction(
    ref(db, `rooms/${roomId}/history/${last.key}`),
    (current) => current ? { ...current, undone: true, undoneAt: serverTimestamp(), undoneBy: req?.by || null } : undefined,
    { applyLocally: false }
  );
  if (!historyMark.committed) return;

  // Move last to redoStack, retaining enough metadata for redo to restore it.
  const redoEntry = {
    ...last,
    lastMove: Array.isArray(last.lastMove)
      ? last.lastMove
      : (inferLastMoveBetweenFens(prev.fen, last.fen) || null)
  };
  await set(ref(db, `rooms/${roomId}/redoStack/${last.key}`), redoEntry);

  // Set board to prev fen and increment rev so every undo advances the board version.
  const nextBoard = {
    fen: normalizeFen(prev.fen),
    lastActionBy: req?.by || null,
    updatedAt: serverTimestamp(),
    lastMove: null,
    lastSan: null,
    lastUci: null,
    rev: (Number(room.board?.rev || 0)) + 1
  };
  await update(ref(db, `rooms/${roomId}/board`), nextBoard);
  await mirrorActionBoardToLiveBoards(roomId, nextBoard, req?.by || null);
  await resumeRoomClockAfterUndo(roomId, getFenTurnColor(prev.fen));

  // clear the request
  await remove(requestRef);
}

export async function performRedo(roomId) {
  if (!roomId) return;

  const snap = await get(ref(db, `rooms/${roomId}`));
  if (!snap.exists()) return;
  const room = snap.val();
  if (["ended", "cancelled", "expired", "rejected"].includes(room.status)) return;
  const participants = Object.keys(room.participants || {});
  const requestRef = ref(db, `rooms/${roomId}/requests/redo`);
  const claimTx = await runTransaction(requestRef, (current) => {
    const requestAt = Number(current?.ts || 0);
    if (!current || current.processing || !Number.isSafeInteger(requestAt) || requestAt <= 0
      || requestAt > Date.now() || Date.now() - requestAt >= 60_000
      || Object.keys(current.approvals || {}).length < participants.length) return;
    return { ...current, processing: true };
  }, { applyLocally: false });
  if (!claimTx.committed) return;
  const req = claimTx.snapshot.val();
  const approvals = req?.approvals || {};

  const approvedCount = Object.keys(approvals).length;
  if (approvedCount < participants.length) return; // not enough approvals

  const redo = room.redoStack || {};
  const entries = Object.entries(redo).map(([k, v]) => ({ key: k, ...v }));
  if (entries.length === 0) { await remove(requestRef); return; }

  // Redo the oldest currently undone move first, so the sequence is replayed
  // forward from the position left by the last Undo.
  entries.sort((a, b) => (Number(a.ts || 0) - Number(b.ts || 0)) || String(a.key).localeCompare(String(b.key)));
  const toRedo = entries[0];
  const historyEntries = Object.entries(room.history || {})
    .map(([key, value]) => ({ key, ...(value || {}) }))
    .filter((entry) => !entry.undone)
    .sort((a, b) => (Number(a.ts || 0) - Number(b.ts || 0)) || String(a.key).localeCompare(String(b.key)));
  const previousHistory = historyEntries[historyEntries.length - 1];
  const redoLastMove = inferLastMoveBetweenFens(previousHistory?.fen || room.board?.fen, toRedo.fen);
  if (!redoLastMove) {
    // A redo is valid only if it continues the currently displayed position.
    // Drop stale branch entries instead of corrupting the move list/FEN sequence.
    await Promise.all(Object.keys(redo).map((key) => remove(ref(db, `rooms/${roomId}/redoStack/${key}`))));
    await remove(requestRef);
    return;
  }

  // push it back to history (append)
  await push(ref(db, `rooms/${roomId}/history`), {
    fen: toRedo.fen,
    by: toRedo.by || null,
    ts: serverTimestamp(),
    lastMove: redoLastMove,
    san: toRedo.san || null,
    uci: toRedo.uci || null,
    undone: false,
    redoneFrom: toRedo.key
  });

  // remove from redoStack
  await remove(ref(db, `rooms/${roomId}/redoStack/${toRedo.key}`));

  // Update and mirror board.
  const nextBoard = {
    fen: toRedo.fen,
    lastActionBy: req?.by || null,
    updatedAt: serverTimestamp(),
    lastMove: redoLastMove,
    lastSan: toRedo.san || null,
    lastUci: toRedo.uci || null,
    rev: (Number(room.board?.rev || 0)) + 1
  };
  await update(ref(db, `rooms/${roomId}/board`), nextBoard);
  await mirrorActionBoardToLiveBoards(roomId, nextBoard, req?.by || null);

  // clear the redo request
  await remove(requestRef);
}

/**
 * Grant a specific permission (undo/redo) to a participant
 */
export async function grantPermission(roomId, type, granterUid, targetUid) {
  if (!roomId || !type || !targetUid) return;
  await update(ref(db, `rooms/${roomId}/permissions/${type}/allowed`), {
    [targetUid]: true
  });
}

export async function revokePermission(roomId, type, targetUid) {
  if (!roomId || !type || !targetUid) return;
  await remove(ref(db, `rooms/${roomId}/permissions/${type}/allowed/${targetUid}`));
}

/* ================= LIVE GAMES ================= */

/**
 * Get all active rooms (for Play Online dropdown)
 */
export async function getLiveRooms() {
  const result = await httpsCallable(callableFunctions, "listDiscoverablePlayRoomsCallable")({});
  return result.data?.rooms || {};
}

/* ================= INVITE LINKS ================= */

export async function createInviteLink(roomId) {
  const linkRef = push(ref(db, "roomLinks"));

  await set(linkRef, {
    roomId,
    expiresAt: Date.now() + MATCH_LINK_TTL_MS
  });

  return linkRef.key;
}

export async function resolveInviteLink(linkId) {
  const snap = await get(ref(db, `roomLinks/${linkId}`));
  if (!snap.exists()) return null;

  const data = snap.val();
  if (Date.now() > data.expiresAt) return null;

  return data.roomId;
}

/* ================= LESSON PROGRESS (UNCHANGED) ================= */

export async function getUserProgress(uid) {
  if (!uid) return {};

  const snapshot = await get(ref(db, `users/${uid}/progress`));
  return snapshot.exists() ? snapshot.val() : {};
}

export async function saveLessonProgress({
  uid,
  levelId,
  lessonId,
  lessonTitle,
  score,
  completed,
  status
}) {
  if (!uid) return;

  await set(
    ref(db, `users/${uid}/progress/${levelId}/${lessonId}`),
    {
      lessonTitle: lessonTitle || null,
      completed,
      score,
      status: status || (completed ? "passed" : "failed"),
      updatedAt: serverTimestamp()
    }
  );
}

export async function getUserLocks(uid) {
  if (!uid) return {};

  const snapshot = await get(ref(db, `users/${uid}/locks`));
  return snapshot.exists() ? snapshot.val() : {};
}
