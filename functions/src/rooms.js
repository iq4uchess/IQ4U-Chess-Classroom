import { HttpsError } from "firebase-functions/v2/https";
import { Chess } from "chess.js";
import { authAdmin, db, requireCaller, requireOperationId, requireAnyRole, sha256, writeVerifiedReceipt } from "./shared.js";
import { buildPlayInvitationDirectoryEntry, isIndexablePlayInvitation } from "./rtdbManagement.js";
import { acquireChallengeGate, releaseChallengeGate, verifyChallengeGate } from "./managementWriterGates.js";
import { permanentlyDeleteClosedRoomAnnotation, permanentlyDeleteRetiredRoomHistory } from "./rtdbRetentionCleanup.js";
import { isRetentionEmergencyDisabled, refreshRoomLifecycleQueues, clearResumedRoomLifecycleQueues, RETENTION_DAYS_MS, roomLifecycleExpiryAt } from "./rtdbRetention.js";
import { countRoomLegalPlies, LEFT_RETENTION_MIN_PLIES } from "./retentionLifecycle.js";
import { presenceIsFresh } from "./roles.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MATCH_TTL_MS = 24 * 60 * 60 * 1000;
const PLAY_INVITE_TTL_MS = 5 * 60 * 1000;
const RETIRED_ROOM_STATES = new Set(["cancelled", "expired", "rejected"]);
const roomReceiptPath = (uid, operationId) => `authorization/roomOperations/${uid}/${sha256(operationId)}`;

function matchUrls(roomId, expiresAt) {
  return { roomId, expiresAt };
}

function callerIsRoomMember(room, uid) {
  return Boolean(room?.participants && Object.prototype.hasOwnProperty.call(room.participants, uid));
}

async function roomHasFreshParticipantConnection(room, now = Date.now()) {
  const participantUids = Object.keys(room?.participants || {}).filter((uid) => /^[A-Za-z0-9_:-]{1,128}$/.test(uid));
  if (!participantUids.length) return false;
  const records = await Promise.all(participantUids.map((uid) => db().ref(`presence/${uid}`).get()));
  return records.some((snapshot) => presenceIsFresh(snapshot.val(), now - 90_000));
}

async function markRetiredRoom(roomId, status, retiredAt) {
  if (!RETIRED_ROOM_STATES.has(status) || !Number.isSafeInteger(Number(retiredAt)) || Number(retiredAt) <= 0) return false;
  const [currentStatus, pending] = await Promise.all([
    db().ref(`rooms/${roomId}/status`).get(), db().ref(`rooms/${roomId}/pendingEvent`).get()
  ]);
  if (currentStatus.val() !== status || pending.exists()) return false;
  const retentionGeneration = `rh_${sha256(`${roomId}\n${status}\n${Number(retiredAt)}`).slice(0, 32)}`;
  const value = { schemaVersion: 1, roomId, status, retiredAt: Number(retiredAt), retentionGeneration };
  const markerRef = db().ref(`retentionFences/roomHistory/${roomId}`);
  const tx = await markerRef.transaction((current) => {
    if (current && current.retentionGeneration !== retentionGeneration) return;
    return current || value;
  }, undefined, false);
  const marker = tx.snapshot.val();
  if (marker?.retentionGeneration !== retentionGeneration) return false;
  await refreshRoomLifecycleQueues(roomId);
  if (!(await isRetentionEmergencyDisabled({ database: db() }))) {
    await permanentlyDeleteClosedRoomAnnotation({ roomId, now: Date.now(), deleteEnabled: true });
    if (status === "cancelled") {
      const room = (await db().ref(`rooms/${roomId}`).get()).val();
      const replay = countRoomLegalPlies(room);
      if (replay.status === "verified" && replay.legalPlies < LEFT_RETENTION_MIN_PLIES) {
        await permanentlyDeleteRetiredRoomHistory({ roomId, now: Number(retiredAt), deleteEnabled: true, expectedGeneration: retentionGeneration }).catch(() => {});
      }
    }
  }
  return true;
}

async function markEndedRoomLifecycle(roomId, endedAt) {
  if (!Number.isSafeInteger(Number(endedAt)) || Number(endedAt) <= 0) return false;
  const room = (await db().ref(`rooms/${roomId}`).get()).val();
  if (room?.status !== "ended" || room.pendingEvent
    || Number(room.meta?.retentionEndedAt) !== Number(endedAt)
    || room.meta?.retentionLockGeneration) return false;
  const retentionGeneration = `re_${sha256(`${roomId}\nended\n${Number(endedAt)}`).slice(0, 32)}`;
  const value = { schemaVersion: 1, roomId, status: "ended", retiredAt: Number(endedAt), retentionGeneration };
  const markerRef = db().ref(`retentionFences/roomHistory/${roomId}`);
  const tx = await markerRef.transaction((current) => {
    if (current?.historyDeletedAt) return;
    if (current?.status === "ended" && current.retiredAt === value.retiredAt
      && current.retentionGeneration === retentionGeneration) return current;
    if (current && current.status !== "ended") return;
    return value;
  }, undefined, false);
  if (tx.snapshot.val()?.retentionGeneration !== retentionGeneration) return false;
  await refreshRoomLifecycleQueues(roomId);
  if (!(await isRetentionEmergencyDisabled({ database: db() }))) {
    await permanentlyDeleteClosedRoomAnnotation({ roomId, now: Date.now(), deleteEnabled: true });
  }
  return true;
}

function chessFromRoomHistory(room) {
  const entries = Object.values(room?.history || {})
    .filter((entry) => entry && !entry.undone)
    .sort((a, b) => Number(a.revision || 0) - Number(b.revision || 0));
  const initialFen = entries.find((entry) => !entry.uci)?.fen || entries.find((entry) => Number(entry.revision || 0) === 0)?.fen || START_FEN;
  try {
    const game = new Chess(initialFen);
    for (const entry of entries) {
      if (!entry.uci || Number(entry.revision || 0) === 0) continue;
      const uci = String(entry.uci);
      game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
    }
    if (game.fen() === room?.board?.fen) return game;
  } catch {}
  return new Chess(room?.board?.fen || START_FEN);
}

function automaticRoomResult(chess) {
  if (chess.isCheckmate()) return { type: "checkmate", winnerColor: chess.turn() === "w" ? "black" : "white" };
  if (chess.isStalemate()) return { type: "stalemate", winnerColor: null };
  if (chess.isInsufficientMaterial()) return { type: "insufficient-material", winnerColor: null };
  const halfMoves = Number(chess.fen().split(/\s+/)[4] || 0);
  if (halfMoves >= 150) return { type: "seventy-five-move", winnerColor: null };
  return null;
}

export async function createAdminMatch(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  const operationId = requireOperationId(request.data?.operationId);
  const requestedMode = request.data?.clockMode === "unlimited" ? "unlimited" : "minutes";
  const rawMinutes = Number(request.data?.clockMinutes);
  const minutes = requestedMode === "unlimited" ? 0 : Math.max(1, Math.min(180, Math.floor(Number.isFinite(rawMinutes) ? rawMinutes : 10)));
  const clockMode = requestedMode === "unlimited" || minutes === 0 ? "unlimited" : "minutes";
  const hash = sha256({ callerUid, action: "createAdminMatch", clockMinutes: minutes, clockMode });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return matchUrls(prior.roomId, prior.expiresAt);
  }
  const roomId = `m_${sha256({ callerUid, operationId }).slice(0, 30)}`;
  const createdAt = Date.now();
  const expiresAt = createdAt + MATCH_TTL_MS;
  const initialMs = clockMode === "unlimited" ? 0 : minutes * 60 * 1000;
  const teacher = await authAdmin().getUser(callerUid);
  const room = {
    roomType: "adminMatch",
    ownerUid: callerUid,
    meta: {
      createdBy: callerUid,
      createdByEmail: teacher.email || null,
      createdAt,
      expiresAt,
      shareMode: "private",
      matchSeats: {}
    },
    participants: {},
    spectators: {},
    status: "pending",
    gameConfig: { locked: true, configuredBy: callerUid, clockMinutes: minutes, clockMode },
    clockState: {
      status: "ready", activeColor: "white", whiteMs: initialMs, blackMs: initialMs,
      startedAt: null, revision: 0, clockMode, minutes, autoStartOnFirstMove: true
    },
    board: { fen: START_FEN, lastActionBy: null, updatedAt: createdAt, rev: 0 },
    history: { initial: { fen: START_FEN, by: callerUid, ts: createdAt, revision: 0 } }
  };
  const receipt = { callerUid, operationId, requestHash: hash, roomId, expiresAt, completedAt: createdAt };
  const updates = {
    [`rooms/${roomId}`]: room,
    [`authorization/teacherRooms/${callerUid}/${roomId}`]: {
      roomId,
      roomType: "adminMatch",
      status: "pending",
      participants: [],
      participantsMap: {},
      meta: { createdAt, expiresAt, shareMode: "private" }
    },
    [receiptPath]: receipt
  };
  await db().ref().update(updates);
  const verified = (await db().ref(receiptPath).get()).val();
  const storedRoom = (await db().ref(`rooms/${roomId}/ownerUid`).get()).val();
  if (verified?.requestHash !== hash || storedRoom !== callerUid) throw new HttpsError("data-loss", "Room creation verification failed.");
  return matchUrls(roomId, expiresAt);
}

export async function createPlayRoom(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const operationId = requireOperationId(request.data?.operationId);
  const fenInput = String(request.data?.initialFen || START_FEN);
  let fen;
  try { fen = new Chess(fenInput === "startpos" ? START_FEN : fenInput).fen(); }
  catch { throw new HttpsError("invalid-argument", "The room starting position is invalid."); }
  const hash = sha256({ callerUid, action: "createPlayRoom", fen });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return { roomId: prior.roomId };
  }
  const roomId = `p_${sha256({ callerUid, operationId }).slice(0, 30)}`;
  const now = Date.now();
  const user = await authAdmin().getUser(callerUid);
  const receipt = { callerUid, operationId, requestHash: hash, roomId, action: "create-play-room", completedAt: now };
  const updates = {
    [`rooms/${roomId}`]: {
      roomType: "playInvite",
      ownerUid: callerUid,
      meta: { createdBy: callerUid, createdByEmail: user.email || null, createdAt: now, shareMode: "private" },
      status: "pending",
      participants: { [callerUid]: user.email || null },
      spectators: {},
      board: { fen, lastActionBy: null, updatedAt: now, rev: 0 },
      history: { initial: { fen, by: callerUid, ts: now, revision: 0 } },
      requests: {},
      permissions: {}
    },
    [receiptPath]: receipt
  };
  await db().ref().update(updates);
  const verified = (await db().ref(receiptPath).get()).val();
  if (verified?.requestHash !== hash || (await db().ref(`rooms/${roomId}/ownerUid`).get()).val() !== callerUid) {
    throw new HttpsError("data-loss", "Play room creation verification failed.");
  }
  return { roomId };
}

// Create the room, lock its game configuration, publish the challenge, and
// attach the inviter's room pointer as one retry-safe operation. Keeping these
// writes together prevents a visible challenge from pointing at an unusable
// or partially configured room.
export async function sendPlayInvite(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const operationId = requireOperationId(request.data?.operationId);
  const targetUid = String(request.data?.targetUid || "");
  const requestedColor = request.data?.inviterColor === "black" ? "black" : "white";
  const clockMode = request.data?.clockMode === "minutes" ? "minutes" : "unlimited";
  const rawMinutes = Number(request.data?.minutes);
  const minutes = clockMode === "minutes" ? Math.floor(rawMinutes) : null;
  const fenInput = String(request.data?.initialFen || START_FEN);
  let fen;
  try { fen = new Chess(fenInput === "startpos" ? START_FEN : fenInput).fen(); }
  catch { throw new HttpsError("invalid-argument", "The room starting position is invalid."); }
  if (!targetUid || targetUid === callerUid || (clockMode === "minutes" && (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 180))) {
    throw new HttpsError("invalid-argument", "A valid opponent, color, and clock mode are required.");
  }
  const target = (await db().ref(`authorization/users/${targetUid}`).get()).val() || {};
  if (target.accountStatus && !["active", "missing"].includes(target.accountStatus)) {
    throw new HttpsError("failed-precondition", "Opponent account is not active.");
  }
  const hash = sha256({ callerUid, targetUid, inviterColor: requestedColor, clockMode, minutes, fen, action: "send-play-invite" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different invite request.");
    return { roomId: prior.roomId, expiresAt: prior.expiresAt };
  }

  const roomId = `p_${sha256({ callerUid, operationId, action: "send-play-invite" }).slice(0, 30)}`;
  const now = Date.now();
  const expiresAt = now + PLAY_INVITE_TTL_MS;
  const inviter = await authAdmin().getUser(callerUid);
  const whiteUid = requestedColor === "white" ? callerUid : targetUid;
  const blackUid = requestedColor === "white" ? targetUid : callerUid;
  const ms = minutes ? minutes * 60_000 : 0;
  const gameConfig = { whiteUid, blackUid, clockMode, minutes, ms: minutes ? ms : null, configuredBy: callerUid, locked: true, configuredAt: now };
  const challengeFencePath = `retentionFences/challenges/${targetUid}/${callerUid}`;
  const room = {
    roomType: "playInvite", ownerUid: callerUid,
     meta: { createdBy: callerUid, createdByEmail: inviter.email || null, createdAt: now, inviteExpiresAt: expiresAt,
       shareMode: "private", retentionSchemaVersion: 1, challengeTargetUid: targetUid, challengeFromUid: callerUid },
    status: "pending", participants: { [callerUid]: inviter.email || null }, spectators: {},
    gameConfig,
    clockState: { status: "ready", activeColor: "white", whiteMs: ms, blackMs: ms, startedAt: null, revision: 0, clockMode, minutes, autoStartOnFirstMove: true },
    board: { fen, lastActionBy: null, updatedAt: now, rev: 0 },
    history: { initial: { fen, by: callerUid, ts: now, revision: 0 } }, requests: {}, permissions: {}
  };
  const receipt = { callerUid, operationId, requestHash: hash, roomId, expiresAt, action: "send-play-invite", completedAt: now };
  const updates = {
    [`rooms/${roomId}`]: room,
    [`challenges/${targetUid}/${callerUid}`]: {
      from: callerUid, fromEmail: inviter.email || null, roomId, fen,
      createdAt: now, status: "pending", expiresAt,
      gameConfig: { inviterColor: requestedColor, clockMode, minutes }, retentionSchemaVersion: 1
    },
    [challengeFencePath]: null,
    [`userRooms/${callerUid}`]: { roomId, updatedAt: now },
    [receiptPath]: receipt
  };
  const challengeGate = await acquireChallengeGate(targetUid, callerUid);
  try {
    await verifyChallengeGate(challengeGate);
    const challengeFence = (await db().ref(challengeFencePath).get()).val();
    updates[`challenges/${targetUid}/${callerUid}`].generation = Number(challengeFence?.generation || 0) + 1;
    updates[`challenges/${targetUid}/${callerUid}`].retentionBytes = Buffer.byteLength(JSON.stringify(updates[`challenges/${targetUid}/${callerUid}`]), "utf8");
    await db().ref().update(updates);
  } finally {
    await releaseChallengeGate(challengeGate);
  }
  const [storedReceipt, storedRoom, storedChallenge, pointer] = await Promise.all([
    db().ref(receiptPath).get(), db().ref(`rooms/${roomId}/ownerUid`).get(),
    db().ref(`challenges/${targetUid}/${callerUid}`).get(), db().ref(`userRooms/${callerUid}`).get()
  ]);
  if (storedReceipt.val()?.requestHash !== hash || storedRoom.val() !== callerUid
    || storedChallenge.val()?.roomId !== roomId || storedChallenge.val()?.status !== "pending"
    || pointer.val()?.roomId !== roomId) {
    throw new HttpsError("data-loss", "Play invite creation verification failed.");
  }
  return { roomId, expiresAt };
}

/** Legacy direct-client challenge creation, coordinated with permanent cleanup. */
export async function writeChallenge(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const data = request.data ?? {};
  const allowedKeys = new Set(["targetUid", "roomId", "fen", "expiresAt", "operationId"]);
  if (!data || typeof data !== "object" || Array.isArray(data)
    || Buffer.byteLength(JSON.stringify(data), "utf8") > 8 * 1024
    || Object.keys(data).some((key) => !allowedKeys.has(key))) {
    throw new HttpsError("invalid-argument", "The challenge request is invalid or too large.");
  }
  const targetUid = String(data.targetUid || "");
  const roomId = data.roomId == null ? null : String(data.roomId);
  const fenInput = String(data.fen || START_FEN);
  if (fenInput.length > 128) throw new HttpsError("invalid-argument", "The challenge position is too large.");
  let fen;
  try { fen = new Chess(fenInput === "startpos" ? START_FEN : fenInput).fen(); }
  catch { throw new HttpsError("invalid-argument", "The challenge position is invalid."); }
  const now = Date.now();
  const expiresAt = Number(data.expiresAt);
  if (!/^[A-Za-z0-9_:-]{1,128}$/.test(targetUid) || targetUid === callerUid
    || (roomId !== null && !/^p_[a-f0-9]{30}$/.test(roomId))
    || !Number.isSafeInteger(expiresAt) || expiresAt <= now || expiresAt > now + PLAY_INVITE_TTL_MS + 10_000) {
    throw new HttpsError("invalid-argument", "A valid target, optional room, and future expiry are required.");
  }
  const operationId = requireOperationId(data.operationId);
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const requestHash = sha256({ callerUid, targetUid, roomId, fen, expiresAt, action: "write-challenge" });
  const priorReceipt = (await db().ref(receiptPath).get()).val();
  if (priorReceipt) {
    if (priorReceipt.requestHash !== requestHash || priorReceipt.action !== "write-challenge") {
      throw new HttpsError("already-exists", "operationId was used for a different challenge request.");
    }
    return { targetUid, sent: true, createdAt: priorReceipt.createdAt };
  }
  const challenge = {
    from: callerUid,
    fromEmail: typeof request.auth.token.email === "string" ? request.auth.token.email : null,
    roomId,
    fen,
    createdAt: now,
    status: "pending",
    expiresAt,
    retentionSchemaVersion: 1
  };
  challenge.retentionBytes = Buffer.byteLength(JSON.stringify(challenge), "utf8");
  const retentionFenceRef = db().ref(`retentionFences/challenges/${targetUid}/${callerUid}`);
  const receipt = { callerUid, operationId, requestHash, action: "write-challenge", targetUid, createdAt: now };
  const gate = await acquireChallengeGate(targetUid, callerUid);
  try {
    await verifyChallengeGate(gate);
    const retentionFence = (await retentionFenceRef.get()).val();
    challenge.generation = Number(retentionFence?.generation || 0) + 1;
    challenge.retentionBytes = Buffer.byteLength(JSON.stringify(challenge), "utf8");
    const marker = (await db().ref(`managementDeletedChallenges/${targetUid}/${callerUid}`).get()).val();
    if (marker?.status === "pending") throw new HttpsError("failed-precondition", "The prior challenge deletion needs recovery before a new challenge can be sent.");
    const current = (await db().ref(`challenges/${targetUid}/${callerUid}`).get()).val();
    if (current?.status === "pending" || current?.status === "accepted") {
      throw new HttpsError("failed-precondition", "A pending or accepted challenge already exists for this pair.");
    }
    await verifyChallengeGate(gate);
    await db().ref().update({
      [`challenges/${targetUid}/${callerUid}`]: challenge,
      [`retentionFences/challenges/${targetUid}/${callerUid}`]: null,
      [`managementDeletedChallenges/${targetUid}/${callerUid}`]: null,
      [receiptPath]: receipt
    });
  } finally {
    await releaseChallengeGate(gate);
  }
  const [storedChallenge, storedReceipt] = await Promise.all([
    db().ref(`challenges/${targetUid}/${callerUid}`).get(), db().ref(receiptPath).get()
  ]);
  if (storedChallenge.val()?.createdAt !== now || storedReceipt.val()?.requestHash !== requestHash) {
    throw new HttpsError("data-loss", "Challenge creation could not be verified.");
  }
  return { targetUid, sent: true, createdAt: now };
}

export async function transitionChallenge(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const targetUid = String(request.data?.targetUid || "");
  const fromUid = String(request.data?.fromUid || "");
  const roomId = String(request.data?.roomId || "");
  const nextStatus = String(request.data?.nextStatus || "");
  if (!targetUid || !fromUid || !roomId || !["expired", "rejected"].includes(nextStatus)
    || (callerUid !== targetUid && callerUid !== fromUid)) {
    throw new HttpsError("invalid-argument", "The challenge transition is invalid.");
  }
  const ref = db().ref(`challenges/${targetUid}/${fromUid}`);
  const now = Date.now();
  const gate = await acquireChallengeGate(targetUid, fromUid);
  try {
    await verifyChallengeGate(gate);
    const tx = await ref.transaction((current) => {
      if (current?.status !== "pending" || current.roomId !== roomId) return;
      if (nextStatus === "expired" && Number(current.expiresAt || 0) > now) return;
      const next = { ...current, status: nextStatus, [`${nextStatus}At`]: now };
      next.retentionBytes = Buffer.byteLength(JSON.stringify(next), "utf8");
      return next;
    }, undefined, false);
    return tx.committed;
  } finally {
    await releaseChallengeGate(gate);
  }
}

function playInviteAccountView(invite, uid, role) {
  return {
    inviteId: invite.inviteId,
    role,
    status: invite.status,
    senderUid: invite.senderUid,
    senderEmail: invite.senderEmail || null,
    targetUid: invite.targetUid,
    targetEmail: invite.targetEmail || null,
    inviterColor: invite.inviterColor,
    gameConfig: invite.gameConfig,
    initialFen: invite.initialFen,
    createdAt: invite.createdAt,
    expiresAt: invite.expiresAt,
    ...(invite.roomId ? { roomId: invite.roomId } : {})
  };
}

async function removePlayInviteIndexes(invite) {
  if (!invite?.inviteId) return;
  await db().ref().update({
    [`playInviteAccounts/${invite.senderUid}/${invite.inviteId}`]: null,
    [`playInviteAccounts/${invite.targetUid}/${invite.inviteId}`]: null
  });
  await Promise.all([invite.senderUid, invite.targetUid].map(async (uid) => {
    await clearActivePlayInvite(uid, invite.inviteId);
  }));
}

async function clearActivePlayInvite(uid, inviteId) {
  const activeRef = db().ref(`activePlayInvites/${uid}`);
  await activeRef.transaction((current) => {
    if (current === null) return null;
    const value = current;
    return value?.inviteId === inviteId ? null : value;
  }, undefined, false);
}

async function expirePlayInvitation(invite) {
  const inviteRef = db().ref(`playInvites/${invite.inviteId}`);
  const finalizerToken = `expire_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const now = Date.now();
  const finalizerRef = db().ref(`playInvitationClaims/${invite.inviteId}`);
  const claim = await finalizerRef.transaction((current) => {
    if (current && Number(current.expiresAt || 0) > now) return;
    return { operationId: "expire-play-invitation", token: finalizerToken, expiresAt: now + 30_000 };
  }, undefined, false);
  if (!claim.committed) return (await inviteRef.get()).val();
  try {
    const current = (await inviteRef.get()).val();
    if (current?.status !== "pending" || Number(current.expiresAt || 0) > now) return current;
    const next = { ...current, status: "expired", expiredAt: Number(current.expiresAt) };
    next.retentionBytes = Buffer.byteLength(JSON.stringify(next), "utf8");
    await inviteRef.set(next);
    const verified = (await inviteRef.get()).val();
    if (verified?.status === "expired" && Number(verified.expiredAt) === Number(verified.expiresAt)) {
      await removePlayInviteIndexes(verified);
    }
    return verified;
  } finally {
    await releasePlayInvitationFinalizer(invite.inviteId, finalizerToken);
  }
}

async function clearUserRoomPointer(uid, expectedRoomId) {
  const pointerRef = db().ref(`userRooms/${uid}`);
  await pointerRef.transaction((current) => {
    if (current === null) return null;
    const value = current;
    if (value?.roomId !== expectedRoomId) return value;
    return null;
  }, undefined, false);
}

async function ensurePlayAccountAvailable(uid, roomId) {
  const pointerSnap = await db().ref(`userRooms/${uid}`).get();
  const pointer = pointerSnap.val();
  if (!pointer?.roomId || pointer.roomId === roomId) return;
  const roomSnap = await db().ref(`rooms/${pointer.roomId}`).get();
  const room = roomSnap.val();
  if (room?.roomType === "adminMatch" && ["pending", "active"].includes(room.status)) {
    throw new HttpsError("failed-precondition", "This account already has an online game open. Exit it before joining another game.");
  }
  if (room?.status === "active" && !room.meta?.closedAt
    && Object.prototype.hasOwnProperty.call(room.participants || {}, uid)) {
    throw new HttpsError("failed-precondition", "This account is already playing an online game. Exit it before joining another game.");
  }

  // Clean up a legacy pending invite created before invitation IDs were introduced.
  if (room?.roomType === "playInvite" && room.status === "pending" && room.ownerUid === uid) {
    const config = room.gameConfig || {};
    const opponentUid = config.whiteUid === uid ? config.blackUid : config.blackUid === uid ? config.whiteUid : "";
    const closedAt = Date.now();
    const updates = {
      [`rooms/${pointer.roomId}/status`]: "cancelled",
      [`rooms/${pointer.roomId}/meta/closedAt`]: closedAt,
      [`rooms/${pointer.roomId}/meta/closedBy`]: uid,
      [`rooms/${pointer.roomId}/participants`]: null
    };
    if (opponentUid) {
      const gate = await acquireChallengeGate(opponentUid, uid);
      try {
        await verifyChallengeGate(gate);
        const challengeRef = db().ref(`challenges/${opponentUid}/${uid}`);
        const challenge = (await challengeRef.get()).val();
        if (challenge?.roomId === pointer.roomId && challenge.status === "pending") {
          const cancelled = { ...challenge, status: "cancelled", cancelledAt: Date.now() };
          cancelled.retentionBytes = Buffer.byteLength(JSON.stringify(cancelled), "utf8");
          updates[`challenges/${opponentUid}/${uid}`] = cancelled;
        }
        await verifyChallengeGate(gate);
        await db().ref().update(updates);
      } finally {
        await releaseChallengeGate(gate);
      }
    } else {
      await db().ref().update(updates);
    }
    await markRetiredRoom(pointer.roomId, "cancelled", closedAt);
  }
  await clearUserRoomPointer(uid, pointer.roomId);
}

async function claimPlayRoomSlot(uid, inviteId, roomId) {
  const claimRef = db().ref(`playRoomClaims/${uid}`);
  const now = Date.now();
  const tx = await claimRef.transaction((current) => {
    const value = current;
    if (value && value.inviteId !== inviteId && Number(value.expiresAt || 0) > now) return;
    return { inviteId, roomId, claimedAt: now, expiresAt: now + 30_000 };
  }, undefined, false);
  if (!tx.committed && tx.snapshot.val()?.inviteId !== inviteId) {
    throw new HttpsError("aborted", "This account is joining another game. Retry the invite in a moment.");
  }
}

async function releasePlayRoomSlot(uid, inviteId) {
  const claimRef = db().ref(`playRoomClaims/${uid}`);
  await claimRef.transaction((current) => {
    if (current === null) return null;
    const value = current;
    return value?.inviteId === inviteId ? null : value;
  }, undefined, false);
}

async function releasePlayInvitationFinalizer(inviteId, token) {
  const lockRef = db().ref(`playInvitationClaims/${inviteId}`);
  await lockRef.transaction((current) => {
    if (current === null) return null;
    const value = current;
    return value?.token === token ? null : value;
  }, undefined, false);
}

export async function createPlayInvitation(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const operationId = requireOperationId(request.data?.operationId);
  const targetUid = String(request.data?.targetUid || "");
  const inviterColor = request.data?.inviterColor === "black" ? "black" : "white";
  const clockMode = request.data?.clockMode === "minutes" ? "minutes" : "unlimited";
  const rawMinutes = Number(request.data?.minutes);
  const minutes = clockMode === "minutes" ? Math.floor(rawMinutes) : null;
  const fenInput = String(request.data?.initialFen || START_FEN);
  let initialFen;
  try { initialFen = new Chess(fenInput === "startpos" ? START_FEN : fenInput).fen(); }
  catch { throw new HttpsError("invalid-argument", "The game starting position is invalid."); }
  if (!targetUid || targetUid === callerUid
    || (clockMode === "minutes" && (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 180))) {
    throw new HttpsError("invalid-argument", "Choose a different player and a valid clock setting.");
  }

  const hash = sha256({ callerUid, targetUid, inviterColor, clockMode, minutes, initialFen, action: "create-play-invitation" });
  const inviteId = `i_${sha256({ callerUid, operationId, action: "play-invitation" }).slice(0, 30)}`;
  const inviteFence = (await db().ref(`retentionFences/playInvites/${inviteId}`).get()).val();
  if (inviteFence) throw new HttpsError("failed-precondition", "This invitation operation was already retired.");
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used for a different invitation.");
    return { inviteId: prior.inviteId, status: "pending", expiresAt: prior.expiresAt };
  }

  await ensurePlayAccountAvailable(callerUid, "");
  await ensurePlayAccountAvailable(targetUid, "");

  const inviteRef = db().ref(`playInvites/${inviteId}`);
  const claimedInviteUids = [];
  for (const uid of [callerUid, targetUid].sort()) {
    const activeRef = db().ref(`activePlayInvites/${uid}`);
    const active = (await activeRef.get()).val();
    if (active?.inviteId && active.inviteId !== inviteId) {
      const activeInvite = (await db().ref(`playInvites/${active.inviteId}`).get()).val();
      if (activeInvite?.status === "pending" && Number(activeInvite.expiresAt || 0) > Date.now()) {
        await Promise.all(claimedInviteUids.map((claimedUid) => clearActivePlayInvite(claimedUid, inviteId)));
        const message = uid === callerUid
          ? "You already have a pending invitation. Cancel it before sending or accepting another one."
          : "This player already has a pending invitation. Try again after they answer it.";
        throw new HttpsError("failed-precondition", message);
      }
      if (activeInvite?.status === "pending") await expirePlayInvitation(activeInvite);
      else {
        await activeRef.transaction((current) => {
          if (current === null) return null;
          const value = current;
          return value?.inviteId === active.inviteId ? null : value;
        }, undefined, false);
      }
    }
    const activeTx = await activeRef.transaction((current) => {
      const value = current;
      if (value?.inviteId && value.inviteId !== inviteId) return;
      return { inviteId, role: uid === callerUid ? "sender" : "recipient", createdAt: Date.now() };
    }, undefined, false);
    if (!activeTx.committed && activeTx.snapshot.val()?.inviteId !== inviteId) {
      await Promise.all(claimedInviteUids.map((claimedUid) => clearActivePlayInvite(claimedUid, inviteId)));
      const message = uid === callerUid
        ? "You already have a pending invitation. Cancel it before sending or accepting another one."
        : "This player already has a pending invitation. Try again after they answer it.";
      throw new HttpsError("failed-precondition", message);
    }
    claimedInviteUids.push(uid);
  }

  const now = Date.now();
  const expiresAt = now + PLAY_INVITE_TTL_MS;
  const [sender, target] = await Promise.all([authAdmin().getUser(callerUid), authAdmin().getUser(targetUid)]);
  const whiteUid = inviterColor === "white" ? callerUid : targetUid;
  const blackUid = inviterColor === "white" ? targetUid : callerUid;
  const gameConfig = {
    whiteUid, blackUid, clockMode, minutes, ms: minutes ? minutes * 60_000 : null,
    configuredBy: callerUid, locked: true, configuredAt: now
  };
  const invite = {
    inviteId, senderUid: callerUid, senderEmail: sender.email || null,
    targetUid, targetEmail: target.email || null, inviterColor, gameConfig,
    initialFen, status: "pending", createdAt: now, expiresAt, requestHash: hash, retentionSchemaVersion: 1
  };
  invite.retentionBytes = Buffer.byteLength(JSON.stringify(invite), "utf8");
  const receipt = { callerUid, operationId, requestHash: hash, inviteId, expiresAt, action: "create-play-invitation", completedAt: now };
  const updates = {
    [`playInvites/${inviteId}`]: invite,
    [`playInviteAccounts/${callerUid}/${inviteId}`]: playInviteAccountView(invite, callerUid, "sender"),
    [`playInviteAccounts/${targetUid}/${inviteId}`]: playInviteAccountView(invite, targetUid, "recipient"),
    [receiptPath]: receipt
  };
  // Index only records that meet the read-only management boundary. The canonical
  // invitation workflow remains available for legacy-compatible records outside it.
  if (isIndexablePlayInvitation(invite)) {
    updates[`managementDirectory/playInvites/${inviteId}`] = buildPlayInvitationDirectoryEntry(invite);
  }
  const finalizerToken = `create_${operationId}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const finalizerRef = db().ref(`playInvitationClaims/${inviteId}`);
  const finalizerNow = Date.now();
  const finalizerTx = await finalizerRef.transaction((current) => {
    if (current && Number(current.expiresAt || 0) > finalizerNow) return;
    return { operationId, token: finalizerToken, expiresAt: finalizerNow + 30_000 };
  }, undefined, false);
  if (!finalizerTx.committed) {
    await Promise.all(claimedInviteUids.map((uid) => clearActivePlayInvite(uid, inviteId)));
    throw new HttpsError("unavailable", "This invitation is being changed. Retry shortly.");
  }
  try {
    if ((await db().ref(`retentionFences/playInvites/${inviteId}`).get()).exists()) {
      throw new HttpsError("failed-precondition", "This invitation operation was already retired.");
    }
    await db().ref().update(updates);
  } catch (error) {
    await Promise.all(claimedInviteUids.map((uid) => clearActivePlayInvite(uid, inviteId)));
    throw error;
  } finally {
    await releasePlayInvitationFinalizer(inviteId, finalizerToken);
  }
  const [storedInvite, storedReceipt, senderIndex, targetIndex, managementIndex] = await Promise.all([
    inviteRef.get(), db().ref(receiptPath).get(),
    db().ref(`playInviteAccounts/${callerUid}/${inviteId}`).get(),
    db().ref(`playInviteAccounts/${targetUid}/${inviteId}`).get(),
    isIndexablePlayInvitation(invite)
      ? db().ref(`managementDirectory/playInvites/${inviteId}`).get()
      : Promise.resolve(null)
  ]);
  if (storedInvite.val()?.requestHash !== hash || storedReceipt.val()?.inviteId !== inviteId
    || senderIndex.val()?.role !== "sender" || targetIndex.val()?.role !== "recipient"
    || (managementIndex && managementIndex.val()?.inviteId !== inviteId)) {
    throw new HttpsError("data-loss", "Play invitation creation could not be verified.");
  }
  return { inviteId, status: "pending", expiresAt };
}

async function waitForPlayInvitation(inviteId, acceptorUid, timeoutMs = 5_000) {
  const inviteRef = db().ref(`playInvites/${inviteId}`);
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const invite = (await inviteRef.get()).val();
    if (invite?.status === "accepted" && invite.acceptedBy === acceptorUid) return invite;
    if (invite?.status === "declined" || invite?.status === "cancelled" || invite?.status === "expired") return invite;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return (await inviteRef.get()).val();
}

export async function acceptPlayInvitation(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const inviteId = String(request.data?.inviteId || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!inviteId) throw new HttpsError("invalid-argument", "inviteId is required.");
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  const requestHash = sha256({ callerUid, inviteId, action: "accept-play-invitation" });
  if (prior) {
    if (prior.requestHash !== requestHash) throw new HttpsError("already-exists", "operationId was used for a different invitation.");
    return prior;
  }

  const inviteRef = db().ref(`playInvites/${inviteId}`);
  let invite = (await inviteRef.get()).val();
  if (!invite || invite.targetUid !== callerUid) {
    throw new HttpsError("permission-denied", "This invitation was not sent to this account.");
  }
  if (invite.status === "accepted" && invite.acceptedBy === callerUid && invite.roomId) {
    const receipt = await writeVerifiedReceipt(receiptPath, {
      callerUid, operationId, requestHash, inviteId, roomId: invite.roomId,
      action: "accept-play-invitation", alreadyAccepted: true, completedAt: Date.now()
    });
    return receipt;
  }
  if (invite.status === "pending" && Number(invite.expiresAt || 0) <= Date.now()) {
    await expirePlayInvitation(invite);
    throw new HttpsError("deadline-exceeded", "This invitation expired. Ask the player to send a new invite.");
  }
  if (invite.status === "accepting" && invite.acceptedBy === callerUid
    && invite.acceptingOperationId !== operationId) {
    const outcome = await waitForPlayInvitation(inviteId, callerUid);
    if (outcome?.status === "accepted" && outcome.roomId) {
      return writeVerifiedReceipt(receiptPath, {
        callerUid, operationId, requestHash, inviteId, roomId: outcome.roomId,
        action: "accept-play-invitation", alreadyAccepted: true, completedAt: Date.now()
      });
    }
    throw new HttpsError("unavailable", "This invitation is being accepted on another device. Retry in a moment.");
  }
  if (invite.status !== "pending" && !(invite.status === "accepting" && invite.acceptedBy === callerUid && invite.acceptingOperationId === operationId)) {
    throw new HttpsError("failed-precondition", "This invitation is no longer available. Ask the player to send a new invite.");
  }

  const roomId = `p_${sha256({ inviteId, action: "accepted-play-room" }).slice(0, 30)}`;
  const finalizerToken = `${operationId}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const finalizerRef = db().ref(`playInvitationClaims/${inviteId}`);
  const finalizerNow = Date.now();
  const finalizerTx = await finalizerRef.transaction((current) => {
    const value = current;
    if (value && Number(value.expiresAt || 0) > finalizerNow) return;
    return { operationId, token: finalizerToken, expiresAt: finalizerNow + 30_000 };
  }, undefined, false);
  if (!finalizerTx.committed) {
    const outcome = await waitForPlayInvitation(inviteId, callerUid);
    if (outcome?.status === "accepted" && outcome.roomId) {
      return writeVerifiedReceipt(receiptPath, {
        callerUid, operationId, requestHash, inviteId, roomId: outcome.roomId,
        action: "accept-play-invitation", alreadyAccepted: true, completedAt: Date.now()
      });
    }
    throw new HttpsError("unavailable", "This invitation is being accepted on another device. Retry in a moment.");
  }

  const claimedUids = [];
  try {
    const latestInvite = (await inviteRef.get()).val();
    if (latestInvite?.status === "accepted" && latestInvite.acceptedBy === callerUid && latestInvite.roomId) {
      return writeVerifiedReceipt(receiptPath, {
        callerUid, operationId, requestHash, inviteId, roomId: latestInvite.roomId,
        action: "accept-play-invitation", alreadyAccepted: true, completedAt: Date.now()
      });
    }
    if (latestInvite?.status === "accepting" && latestInvite.acceptedBy === callerUid && latestInvite.acceptingOperationId === operationId) {
      invite = latestInvite;
    } else {
      if (latestInvite?.status !== "pending" || latestInvite.targetUid !== callerUid || Number(latestInvite.expiresAt || 0) <= Date.now()) {
        throw new HttpsError("failed-precondition", "This invitation was accepted or changed on another device. Refresh and try again.");
      }
      invite = { ...latestInvite, status: "accepting", acceptedBy: callerUid,
        acceptingOperationId: operationId, roomId, acceptingAt: Date.now() };
      await inviteRef.set(invite);
      invite = (await inviteRef.get()).val();
      if (invite?.status !== "accepting" || invite.acceptedBy !== callerUid || invite.acceptingOperationId !== operationId) {
        throw new HttpsError("failed-precondition", "This invitation was accepted or changed on another device. Refresh and try again.");
      }
    }

    const senderUid = String(invite.senderUid || "");
    const participantUids = [senderUid, callerUid].sort();
    await Promise.all(participantUids.map((uid) => ensurePlayAccountAvailable(uid, roomId)));
    for (const uid of participantUids) {
      await claimPlayRoomSlot(uid, inviteId, roomId);
      claimedUids.push(uid);
    }

    const now = Date.now();
    const [sender, target] = await Promise.all([authAdmin().getUser(senderUid), authAdmin().getUser(callerUid)]);
    const ms = invite.gameConfig?.clockMode === "minutes" ? Number(invite.gameConfig?.minutes || 0) * 60_000 : 0;
    const room = {
      roomType: "playInvite", ownerUid: senderUid,
      meta: { createdBy: senderUid, createdByEmail: sender.email || null, createdAt: invite.createdAt || now, inviteId, shareMode: "private" },
      status: "active",
      participants: { [senderUid]: sender.email || null, [callerUid]: target.email || null },
      spectators: {}, gameConfig: invite.gameConfig,
      clockState: { status: "ready", activeColor: "white", whiteMs: ms, blackMs: ms, startedAt: null, revision: 0, clockMode: invite.gameConfig?.clockMode || "unlimited", minutes: invite.gameConfig?.minutes ?? null, autoStartOnFirstMove: true },
      board: { fen: invite.initialFen || START_FEN, lastActionBy: null, updatedAt: now, rev: 0 },
      history: { initial: { fen: invite.initialFen || START_FEN, by: senderUid, ts: now, revision: 0 } },
      requests: {}, permissions: {}
    };
    const acceptedInvite = { ...invite, status: "accepted", roomId, acceptedBy: callerUid, acceptedAt: now };
    delete acceptedInvite.acceptingOperationId;
    delete acceptedInvite.acceptingAt;
    acceptedInvite.retentionBytes = Buffer.byteLength(JSON.stringify(acceptedInvite), "utf8");
    const receipt = { callerUid, operationId, requestHash, inviteId, roomId, action: "accept-play-invitation", completedAt: now };
    const updates = {
      [`rooms/${roomId}`]: room,
      [`playInvites/${inviteId}`]: acceptedInvite,
      [`playInviteAccounts/${senderUid}/${inviteId}`]: null,
      [`playInviteAccounts/${callerUid}/${inviteId}`]: null,
      [`activePlayInvites/${senderUid}`]: null,
      [`activePlayInvites/${callerUid}`]: null,
      [`userRooms/${senderUid}`]: { roomId, inviteId, updatedAt: now },
      [`userRooms/${callerUid}`]: { roomId, inviteId, updatedAt: now },
      [receiptPath]: receipt
    };
    await db().ref().update(updates);
    const [storedInvite, storedRoom, senderPointer, targetPointer, storedReceipt] = await Promise.all([
      inviteRef.get(), db().ref(`rooms/${roomId}`).get(),
      db().ref(`userRooms/${senderUid}`).get(), db().ref(`userRooms/${callerUid}`).get(),
      db().ref(receiptPath).get()
    ]);
    if (storedInvite.val()?.status !== "accepted" || storedInvite.val()?.roomId !== roomId
      || storedRoom.val()?.status !== "active" || senderPointer.val()?.roomId !== roomId
      || targetPointer.val()?.roomId !== roomId || storedReceipt.val()?.requestHash !== requestHash) {
      throw new HttpsError("data-loss", "The accepted game room could not be verified.");
    }
    return { roomId, inviteId, action: "accept-play-invitation", alreadyAccepted: false, completedAt: now };
  } catch (error) {
    const current = (await inviteRef.get()).val();
    if (current?.status === "accepting" && current.acceptedBy === callerUid && current.acceptingOperationId === operationId) {
      const latest = (await inviteRef.get()).val();
      if (latest?.status === "accepting" && latest.acceptedBy === callerUid && latest.acceptingOperationId === operationId) {
        const restored = { ...latest, status: "pending" };
        delete restored.acceptedBy;
        delete restored.acceptingOperationId;
        delete restored.acceptingAt;
        delete restored.roomId;
        await inviteRef.set(restored);
      }
    }
    throw error;
  } finally {
    await Promise.all([
      ...claimedUids.map((uid) => releasePlayRoomSlot(uid, inviteId)),
      releasePlayInvitationFinalizer(inviteId, finalizerToken)
    ]);
  }
}

async function closePlayInvitation(request, action) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const inviteId = String(request.data?.inviteId || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!inviteId) throw new HttpsError("invalid-argument", "inviteId is required.");
  const requestHash = sha256({ callerUid, inviteId, action: `close-play-invitation:${action}` });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== requestHash) throw new HttpsError("already-exists", "operationId was used for another invitation action.");
    return prior;
  }
  const inviteRef = db().ref(`playInvites/${inviteId}`);
  const finalizerToken = `close_${operationId}_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const finalizerRef = db().ref(`playInvitationClaims/${inviteId}`);
  const finalizerNow = Date.now();
  const finalizerTx = await finalizerRef.transaction((current) => {
    if (current && Number(current.expiresAt || 0) > finalizerNow) return;
    return { operationId, token: finalizerToken, expiresAt: finalizerNow + 30_000 };
  }, undefined, false);
  if (!finalizerTx.committed) throw new HttpsError("unavailable", "This invitation is being changed. Retry shortly.");
  try {
    if ((await db().ref(`retentionFences/playInvites/${inviteId}`).get()).exists()) {
      throw new HttpsError("failed-precondition", "This invitation has already been permanently retired.");
    }
    const before = (await inviteRef.get()).val();
    if (!before) return { closed: false };
    const isSender = before.senderUid === callerUid;
    const isTarget = before.targetUid === callerUid;
    if ((action === "cancel" && !isSender) || (action === "decline" && !isTarget)) {
      throw new HttpsError("permission-denied", "This account cannot close that invitation.");
    }
    const nextStatus = before.expiresAt && Date.now() >= Number(before.expiresAt)
      ? "expired"
      : action === "cancel" ? "cancelled" : "declined";
    if (before.status !== "pending") {
      if (["cancelled", "declined", "expired"].includes(before.status)) {
        await removePlayInviteIndexes(before);
        return { closed: false, status: before.status };
      }
      throw new HttpsError("failed-precondition", "This invitation has already been accepted or is being accepted.");
    }
    const now = Date.now();
    const tx = await inviteRef.transaction((current) => {
      if (!current || current.status !== "pending") return current;
      const terminalAt = nextStatus === "expired" ? Number(current.expiresAt) : now;
      const next = { ...current, status: nextStatus, [`${nextStatus}At`]: terminalAt, [`${action}By`]: callerUid };
      next.retentionBytes = Buffer.byteLength(JSON.stringify(next), "utf8");
      return next;
    }, undefined, false);
    const invite = tx.snapshot.val();
    if (invite?.status !== nextStatus) throw new HttpsError("failed-precondition", "This invitation is already being accepted or has changed.");
    await removePlayInviteIndexes(invite);
    const receipt = { callerUid, operationId, requestHash, inviteId, status: invite.status, action: `close-play-invitation:${action}`, completedAt: now };
    return { ...(await writeVerifiedReceipt(receiptPath, receipt)), closed: true };
  } finally {
    await releasePlayInvitationFinalizer(inviteId, finalizerToken);
  }
}

export async function cancelPlayInvitation(request) {
  return closePlayInvitation(request, "cancel");
}

export async function declinePlayInvitation(request) {
  return closePlayInvitation(request, "decline");
}

export async function finishRoomByClock(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  if (!roomId) throw new HttpsError("invalid-argument", "roomId is required.");
  const roomRef = db().ref(`rooms/${roomId}`);
  const snapshot = (await roomRef.get()).val();
  if (!snapshot) throw new HttpsError("not-found", "Room was not found.");
  const guest = request.auth.token?.firebase?.sign_in_provider === "anonymous";
  if (guest) {
    const identity = await authAdmin().getUser(callerUid);
    if (identity.providerData?.length || snapshot.roomType !== "adminMatch" || !callerIsRoomMember(snapshot, callerUid)) {
      throw new HttpsError("permission-denied", "This account cannot finish this room.");
    }
  } else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const now = Date.now();
  const tx = await roomRef.transaction((current) => {
    if (current === null) return null;
    const room = current;
    const clock = room?.clockState;
    if (!room || room.status !== "active" || !callerIsRoomMember(room, callerUid)
      || !clock || clock.status !== "running" || clock.clockMode === "unlimited" || !clock.startedAt) return;
    const activeColor = clock.activeColor === "black" ? "black" : "white";
    const field = activeColor === "white" ? "whiteMs" : "blackMs";
    const remaining = Number(clock[field] || 0) - Math.max(0, now - Number(clock.startedAt));
    if (remaining > 0) return;
    const winnerColor = activeColor === "white" ? "black" : "white";
    const clockState = { ...clock, [field]: 0, status: "ended", startedAt: null, revision: Number(clock.revision || 0) + 1 };
    const gameResult = { type: "timeout", winnerColor, by: callerUid, ts: now };
    return { ...room, status: "ended", meta: { ...(room.meta || {}), retentionEndedAt: now }, clockState,
      clockResult: { winner: winnerColor, endedAt: now, by: callerUid }, result: gameResult,
      redoStack: null, permissions: null, requests: { ...(room.requests || {}), gameResult: null } };
  }, undefined, false);
  if (!tx.committed && tx.snapshot.val()?.status !== "ended") {
    throw new HttpsError("failed-precondition", "The room clock has not expired or the game has already ended.");
  }
  await markEndedRoomLifecycle(roomId, Number(tx.snapshot.val()?.meta?.retentionEndedAt));
  return { status: "ended", result: tx.snapshot.val()?.result || null };
}

export async function configurePlayInvite(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const roomId = String(request.data?.roomId || "");
  const targetUid = String(request.data?.targetUid || "");
  const whiteUid = String(request.data?.whiteUid || "");
  const blackUid = String(request.data?.blackUid || "");
  const operationId = requireOperationId(request.data?.operationId);
  const clockMode = request.data?.clockMode === "minutes" ? "minutes" : "unlimited";
  const minutes = clockMode === "minutes" ? Math.floor(Number(request.data?.minutes)) : null;
  if (!roomId || !targetUid || targetUid === callerUid || ![callerUid, targetUid].includes(whiteUid)
    || ![callerUid, targetUid].includes(blackUid) || whiteUid === blackUid
    || (clockMode === "minutes" && (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 180))) {
    throw new HttpsError("invalid-argument", "A valid room, opponent, color assignment, and clock mode are required.");
  }
  const target = (await db().ref(`authorization/users/${targetUid}`).get()).val() || {};
  if (target.accountStatus && target.accountStatus !== "active" && target.accountStatus !== "missing") {
    throw new HttpsError("failed-precondition", "Opponent account is not active.");
  }
  const expiresAt = Date.now() + MATCH_TTL_MS;
  const hash = sha256({ callerUid, roomId, targetUid, whiteUid, blackUid, clockMode, minutes, action: "configure-play-invite" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room configuration.");
    return prior;
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  let current = (await roomRef.get()).val() || {};
  if (current.pendingEvent) {
    const pending = current.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    current = (await roomRef.get()).val() || {};
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, operationId, roomId, action: "configure-play-invite" });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const room = value;
    if (!room || room.pendingEvent || room.roomType !== "playInvite" || room.ownerUid !== callerUid
      || room.status !== "pending" || room.gameConfig?.locked === true
      || !callerIsRoomMember(room, callerUid)) return;
    const config = { whiteUid, blackUid, clockMode, minutes, ms: minutes ? minutes * 60_000 : null, configuredBy: callerUid, locked: true, configuredAt: now };
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "configure-play-invite", targetUid, expiresAt, createdAt: now };
    return {
      ...room,
      gameConfig: config,
      meta: { ...room.meta, inviteExpiresAt: expiresAt },
      clockState: { status: "ready", activeColor: "white", whiteMs: minutes ? minutes * 60_000 : 0, blackMs: minutes ? minutes * 60_000 : 0, startedAt: null, revision: 0, clockMode, minutes, autoStartOnFirstMove: true },
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event, userRoomUid: callerUid }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Room is not an available invite owned by this account.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

async function drainRoomPending(roomId, pending) {
  const auditRef = db().ref(`authorization/roomAudit/${roomId}/${pending.eventKey}`);
  await auditRef.transaction((current) => current || pending.event, undefined, false);
  const audit = (await auditRef.get()).val();
  if (audit?.requestHash !== pending.requestHash || audit?.operationId !== pending.operationId) {
    throw new HttpsError("data-loss", "Room event verification failed.");
  }
  if (pending.userRoomUid && pending.event?.action === "leave") {
    const userRoomRef = db().ref(`userRooms/${pending.userRoomUid}`);
    if ((await userRoomRef.get()).val()?.roomId === roomId) {
      await userRoomRef.transaction((current) => {
        if (current === null) return null;
        const value = current;
        if (value?.roomId !== roomId) return;
        return null;
      }, undefined, false);
    }
  } else if (pending.userRoomUid) {
    const userRoomRef = db().ref(`userRooms/${pending.userRoomUid}`);
    await userRoomRef.set({ roomId, updatedAt: pending.event.createdAt });
    const index = (await userRoomRef.get()).val();
    if (index?.roomId !== roomId) throw new HttpsError("data-loss", "Room membership index verification failed.");
  }
  if (Array.isArray(pending.userRoomUids)) {
    await Promise.all(pending.userRoomUids.map(async (uid) => {
      const pointerRef = db().ref(`userRooms/${uid}`);
      if ((await pointerRef.get()).val()?.roomId === roomId) {
        await pointerRef.transaction((current) => {
          if (current === null) return null;
          const value = current;
          if (value?.roomId !== roomId) return;
          return null;
        }, undefined, false);
      }
    }));
  }
  if (pending.challengeTargetUid && pending.challengeId && pending.event?.action === "invite-accept") {
    const gate = await acquireChallengeGate(pending.challengeTargetUid, pending.challengeId);
    try {
      await verifyChallengeGate(gate);
      const challengeRef = db().ref(`challenges/${pending.challengeTargetUid}/${pending.challengeId}`);
      const challengeTx = await challengeRef.transaction((current) => {
        if (current === null) return null;
        const value = current;
        if (value?.status === "accepted" && value.acceptedBy === pending.event.callerUid && value.roomId === roomId) return value;
        if (value?.status !== "pending" || value.roomId !== roomId || value.from !== pending.challengeId) return;
        const next = { ...value, status: "accepted", acceptedBy: pending.event.callerUid, acceptedAt: pending.event.createdAt };
        next.retentionBytes = Buffer.byteLength(JSON.stringify(next), "utf8");
        return next;
      }, undefined, false);
      const challenge = challengeTx.snapshot.val();
      if (!challenge?.status || challenge.status !== "accepted" || challenge.acceptedBy !== pending.event.callerUid) {
        throw new HttpsError("failed-precondition", "The invite could not be finalized; room recovery is required.");
      }
    } finally {
      await releaseChallengeGate(gate);
    }
  }
  const receipt = {
    callerUid: pending.callerUid,
    roomId,
    operationId: pending.operationId,
    requestHash: pending.requestHash,
    action: pending.event.action,
    seat: pending.event.seat || null,
    paired: pending.event.paired === true,
    ...(pending.event.action === "configure-play-invite" ? { expiresAt: pending.event.expiresAt } : {}),
    ...(pending.event.action === "status-transition" ? { nextStatus: pending.event.nextStatus } : {}),
    ...(pending.event.action === "move" ? { fen: pending.event.board?.fen, rev: pending.event.board?.rev, lastMove: pending.event.board?.lastMove } : {}),
    ...(pending.event.action === "board-reset" ? { fen: pending.event.board?.fen, rev: pending.event.board?.rev } : {}),
    completedAt: pending.event.createdAt
  };
  if (["seat-claim", "move", "room-cancel", "board-reset"].includes(pending.event.action)) {
    const room = (await db().ref(`rooms/${roomId}`).get()).val() || {};
    if (room.roomType === "adminMatch") {
      await db().ref(`authorization/teacherRooms/${room.ownerUid}/${roomId}`).update({
        status: room.status || "pending",
        participants: Object.keys(room.participants || {}),
        participantsMap: room.participants || {},
        ...(pending.event.action === "move" || pending.event.action === "board-reset" ? { board: pending.event.board, lastMoveAt: pending.event.createdAt } : {})
      });
    }
    if (pending.event.action === "move" || pending.event.action === "board-reset") {
      const boardSummary = {
        fen: pending.event.board?.fen || null,
        drawings: pending.event.board?.drawings || null,
        source: pending.event.action === "board-reset" && pending.event.adminAction === "reset" ? "admin" : "room",
        adminAction: pending.event.action === "board-reset" ? pending.event.adminAction || null : null,
        page: "play",
        roomId,
        lastActionBy: pending.event.callerUid,
        lastMove: pending.event.board?.lastMove || null,
        lastSan: pending.event.board?.lastSan || null,
        lastUci: pending.event.board?.lastUci || null,
        updatedAt: pending.event.createdAt
      };
      const updates = {};
      for (const uid of Object.keys(room.participants || {})) {
        for (const [field, value] of Object.entries(boardSummary)) {
          updates[`liveBoards/${uid}/${field}`] = value;
          updates[`adminWatchIndex/students/${uid}/${field}`] = value;
        }
        updates[`adminWatchIndex/students/${uid}/uid`] = uid;
      }
      await db().ref().update(updates);
    }
  }
  const verified = await writeVerifiedReceipt(roomReceiptPath(pending.callerUid, pending.operationId), receipt);
  const roomRef = db().ref(`rooms/${roomId}`);
  const cleanup = await roomRef.transaction((current) => {
    if (current === null) return null;
    const value = current;
    if (value?.pendingEvent?.operationId !== pending.operationId
      || value.pendingEvent.requestHash !== pending.requestHash) return;
    const next = { ...value };
    delete next.pendingEvent;
    return next;
  }, undefined, false);
  if (!cleanup.committed && cleanup.snapshot.val()?.pendingEvent?.operationId === pending.operationId) {
    throw new HttpsError("unavailable", "Room event cleanup requires recovery.");
  }
  const retiredStatus = pending.event.action === "room-cancel" ? "cancelled"
    : pending.event.action === "status-transition" ? pending.event.nextStatus : null;
  if (RETIRED_ROOM_STATES.has(retiredStatus)) {
    await markRetiredRoom(roomId, retiredStatus, pending.event.createdAt);
  }
  return verified;
}

export async function setRoomBoard(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const operationId = requireOperationId(request.data?.operationId);
  const expectedRevision = request.data?.expectedRevision == null ? null : Number(request.data.expectedRevision);
  if (expectedRevision !== null && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) throw new HttpsError("invalid-argument", "expectedRevision must be a nonnegative integer.");
  if (!roomId) throw new HttpsError("invalid-argument", "roomId is required.");
  let fen;
  try { fen = new Chess(String(request.data?.fen || "")).fen(); }
  catch { throw new HttpsError("invalid-argument", "A valid FEN is required."); }
  const drawings = Array.isArray(request.data?.drawings) ? request.data.drawings.slice(0, 48) : [];
  const lastMove = Array.isArray(request.data?.lastMove) ? request.data.lastMove.slice(0, 2) : [];
  const isAdminReset = request.data?.adminAction === "reset";
  const hash = sha256({ callerUid, roomId, fen, drawings, lastMove, expectedRevision, action: "board-reset" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different board update.");
    return prior;
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  let callerAccount = null;
  if (isAdminReset) callerAccount = await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  else if (room.roomType === "adminMatch") await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const callerOwnsRoom = (room.ownerUid || room.meta?.createdBy) === callerUid;
  const roomParticipantUids = Object.keys(room.participants || {}).filter((uid) => uid !== callerUid);
  let adminCanReset = false;
  if (isAdminReset && roomParticipantUids.length > 0) {
    if (callerAccount?.roles?.platformAdmin === true) {
      adminCanReset = true;
    } else {
      const assignments = await Promise.all(roomParticipantUids.map((uid) =>
        db().ref(`authorization/teacherStudentPairs/${callerUid}/${uid}`).get()
      ));
      adminCanReset = assignments.some((snapshot) => {
        const pair = snapshot.val() || {};
        return pair.assignment?.active === true && pair.watch?.enabled === true
          && Number(pair.watch?.leaseUntil || 0) > Date.now();
      });
    }
  }
  if (!callerOwnsRoom && !adminCanReset) throw new HttpsError("permission-denied", "Only the room owner can replace its board.");
  const boardResetAllowed = room.roomType === "adminMatch" || isAdminReset
    ? ["pending", "active"].includes(room.status) : room.status === "pending";
  if (!boardResetAllowed || room.meta?.retentionLockGeneration) {
    throw new HttpsError("failed-precondition", "Board replacement is unavailable after the room becomes terminal.");
  }
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "board-reset" });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    const currentOwner = current?.ownerUid || current?.meta?.createdBy;
    const currentAdminCanReset = isAdminReset && Object.keys(current?.participants || {}).length > 0;
    if (!current || current.pendingEvent || (currentOwner !== callerUid && !currentAdminCanReset)
      || current.meta?.retentionLockGeneration
      || ((current.roomType === "adminMatch" || isAdminReset)
        ? !["pending", "active"].includes(current.status) : current.status !== "pending")
      || (expectedRevision !== null && Number(current.board?.rev || 0) !== expectedRevision)) return;
    const board = {
      ...(current.board || {}), fen, drawings, lastMove,
      lastActionBy: callerUid, updatedAt: now, rev: Number(current.board?.rev || 0) + 1,
      lastSan: null, lastUci: null,
      ...(isAdminReset ? { adminAction: "reset" } : {})
    };
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "board-reset", board, adminAction: isAdminReset ? "reset" : null, createdAt: now };
    const clockState = current.clockState ? {
      ...current.clockState,
      status: "ready", activeColor: "white", startedAt: null,
      revision: Number(current.clockState.revision || 0) + 1
    } : null;
    return {
      ...current,
      board,
      history: { [eventKey]: { fen, by: callerUid, ts: now, lastMove, revision: board.rev, operationId } },
      redoStack: null,
      ...(clockState ? { clockState } : {}),
      clockResult: null,
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Room ownership or lifecycle changed during board replacement.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

export async function cancelPlayRoom(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId) throw new HttpsError("invalid-argument", "roomId is required.");
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  if (["ended", ...RETIRED_ROOM_STATES].includes(room.status) || room.meta?.retentionLockGeneration) {
    throw new HttpsError("failed-precondition", "A terminal room cannot be closed again.");
  }
  const ownerUid = room.ownerUid || room.meta?.createdBy;
  if (room.roomType === "adminMatch") await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const hash = sha256({ callerUid, roomId, action: "room-cancel" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return prior;
  }
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  const callerOwnsRoom = ownerUid === callerUid;
  if (room.roomType === "adminMatch" && !callerOwnsRoom) {
    throw new HttpsError("permission-denied", "Only the room owner can close this Admin match.");
  }
  if (!callerOwnsRoom && !callerIsRoomMember(room, callerUid)) {
    throw new HttpsError("permission-denied", "Only a room participant can reset this room.");
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "room-cancel" });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    if (!current || current.pendingEvent || ["ended", ...RETIRED_ROOM_STATES].includes(current.status)
      || current.meta?.retentionLockGeneration) return;
    const currentOwnerUid = current.ownerUid || current.meta?.createdBy;
    const currentCallerOwnsRoom = currentOwnerUid === callerUid;
    if (!currentCallerOwnsRoom && (current.roomType === "adminMatch" || !callerIsRoomMember(current, callerUid))) return;
    const userRoomUids = Object.keys(current.participants || {});
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "room-cancel", userRoomUids, createdAt: now };
    return {
      ...current,
      status: "cancelled",
      meta: { ...current.meta, closedAt: now, closedBy: callerUid },
      participants: {},
      spectators: {},
      requests: {},
      redoStack: null,
      permissions: null,
      voiceCall: null,
      clockState: current.clockState ? { ...current.clockState, status: "stopped", startedAt: null, revision: Number(current.clockState.revision || 0) + 1 } : null,
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event, userRoomUids }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("aborted", "Room changed while it was being closed.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

export async function transitionPlayRoomStatus(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const nextStatus = String(request.data?.nextStatus || "");
  const expectedStatuses = Array.isArray(request.data?.expectedStatuses) ? request.data.expectedStatuses.map(String) : [String(request.data?.expectedStatuses || "")];
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId || !["rejected", "expired"].includes(nextStatus) || expectedStatuses.some((value) => value !== "pending")) {
    throw new HttpsError("invalid-argument", "Only pending Play invites may transition to rejected or expired.");
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room) return false;
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const owner = (room.ownerUid || room.meta?.createdBy) === callerUid;
  const participant = callerIsRoomMember(room, callerUid);
  const challenges = (await db().ref(`challenges/${callerUid}`).get()).val() || {};
  const hasTargetedChallenge = Object.values(challenges).some((challenge) => challenge?.roomId === roomId && challenge?.status === "pending");
  if (!owner && !participant && !hasTargetedChallenge) throw new HttpsError("permission-denied", "Caller has no room or invite relationship.");
  if (nextStatus === "expired" && Date.now() < Number(room.meta?.inviteExpiresAt || 0)) {
    throw new HttpsError("failed-precondition", "Invite has not expired yet.");
  }
  const hash = sha256({ callerUid, roomId, expectedStatuses, nextStatus, action: "status-transition" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room transition.");
    return prior;
  }
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) return false;
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "status-transition" });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    if (!current || current.pendingEvent || !expectedStatuses.includes(current.status || "pending")) return;
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "status-transition", nextStatus, createdAt: now };
    return { ...current, status: nextStatus, requests: {}, redoStack: null, permissions: null, voiceCall: null,
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event } };
  }, undefined, false);
  if (!tx.committed) return false;
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

/** Apply terminal Play Online actions through a trusted write boundary. */
export async function finishPlayRoomAction(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const action = String(request.data?.action || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId || !["resign", "draw", "rematch"].includes(action)) {
    throw new HttpsError("invalid-argument", "A room and supported finish action are required.");
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  const room = (await roomRef.get()).val();
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  const anonymousGuest = request.auth.token?.firebase?.sign_in_provider === "anonymous";
  if (anonymousGuest) {
    const identity = await authAdmin().getUser(callerUid);
    if (identity.providerData?.length || room.roomType !== "adminMatch" || !callerIsRoomMember(room, callerUid)) {
      throw new HttpsError("permission-denied", "This account cannot finish this room.");
    }
  } else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  if (room.roomType !== "playInvite" && room.roomType !== "adminMatch") {
    throw new HttpsError("failed-precondition", "This room does not support Play Online finish actions.");
  }
  if (!callerIsRoomMember(room, callerUid)) throw new HttpsError("permission-denied", "Only a room participant may finish this match.");
  const hash = sha256({ callerUid, roomId, action, operationId });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room action.");
    return prior;
  }
  const participantUids = Object.keys(room.participants || {}).sort();
  if (participantUids.length < 2) throw new HttpsError("failed-precondition", "Both players must be present.");
  const now = Date.now();
  let expiredRequest = false;
  let authoritativeResult = null;
  let rematchRoomId = null;
  const tx = await roomRef.transaction((current) => {
    expiredRequest = false;
    authoritativeResult = null;
    // RTDB may begin a transaction before the server value has reached this
    // worker's cache. Returning null requests the server retry with that row.
    if (current === null) return null;
    if (!current || current.pendingEvent || current.meta?.retentionLockGeneration
      || !callerIsRoomMember(current, callerUid)) return;
    const currentParticipants = Object.keys(current.participants || {}).sort();
    if (currentParticipants.length < 2 || currentParticipants.join("\n") !== participantUids.join("\n")) return;
    const lastNotice = current.requests?.lastNotice;
    if (lastNotice?.operationId === operationId && lastNotice?.type === action) return current;
    const requests = { ...(current.requests || {}) };
    if (action === "resign") {
      if (current.status !== "active") return;
      const gameConfig = current.gameConfig || {};
      const seats = current.meta?.matchSeats || {};
      const seat = gameConfig.whiteUid === callerUid || seats.white?.uid === callerUid ? "white"
        : gameConfig.blackUid === callerUid || seats.black?.uid === callerUid ? "black" : null;
      if (!seat) return;
      const gameResult = { type: "resign", by: callerUid, resignedColor: seat,
        winnerColor: seat === "white" ? "black" : "white", ts: now };
      requests.gameResult = gameResult;
      requests.lastNotice = { type: action, status: "resigned", by: callerUid,
        to: currentParticipants.find((uid) => uid !== callerUid) || "", ts: now, operationId };
    } else {
      const requestValue = current.requests?.[action];
      const requestAt = Number(requestValue?.ts || 0);
      if (requestValue && (!Number.isSafeInteger(requestAt) || requestAt <= 0 || requestAt > now
        || now - requestAt >= 60_000)) {
        expiredRequest = true;
        delete requests[action];
        return { ...current, requests };
      }
      const approvals = requestValue?.approvals || {};
      if (!requestValue || currentParticipants.some((uid) => approvals[uid] !== true)) return;
      if (action === "draw") {
        if (current.status !== "active") return;
        const gameResult = { type: "draw", by: requestValue.by || null, ts: now };
        authoritativeResult = gameResult;
        requests.gameResult = null;
        requests.lastNotice = { type: action, status: "accepted", by: requestValue.by || null,
          to: requestValue.by || null, ts: now, operationId };
        delete requests.draw;
      } else {
        if (current.status !== "ended") return;
        const endedAt = Number(current.meta?.retentionEndedAt);
        if (Number.isSafeInteger(endedAt) && endedAt > 0 && now >= endedAt + RETENTION_DAYS_MS) return;
        const rematchAt = Number(requestValue.ts);
        if (!Number.isSafeInteger(rematchAt) || rematchAt <= 0 || rematchAt > now) return;
        rematchRoomId = `r_${sha256({ roomId, rematchAt }).slice(0, 30)}`;
        requests.lastNotice = { type: action, status: "accepted", by: requestValue.by || null,
          to: requestValue.by || null, ts: now, operationId, rematchRoomId };
        delete requests.rematch;
        return {
          ...current,
          requests
        };
      }
    }
    if (action === "resign") {
      authoritativeResult = requests.gameResult;
      requests.gameResult = null;
    }
    return { ...current, status: "ended", meta: { ...(current.meta || {}), retentionEndedAt: now },
      result: authoritativeResult, redoStack: null, permissions: null,
      clockState: current.clockState ? { ...current.clockState, status: "stopped", startedAt: null,
        revision: Number(current.clockState.revision || 0) + 1 } : current.clockState,
      requests };
  }, undefined, false);
  const updated = tx.snapshot.val();
  if (tx.committed && expiredRequest) {
    return { callerUid, roomId, operationId, requestHash: hash, action, status: "expired", completedAt: now };
  }
  const successfulRetry = updated?.requests?.lastNotice?.operationId === operationId
    && updated.requests.lastNotice.type === action;
  if (!tx.committed && !successfulRetry) {
    throw new HttpsError("failed-precondition", "The room action is no longer available or lacks all participant approvals.");
  }
  if (action === "rematch") {
    rematchRoomId = rematchRoomId || updated?.requests?.lastNotice?.rematchRoomId || null;
    if (!rematchRoomId) throw new HttpsError("data-loss", "The approved rematch room could not be identified.");
    const oldSeats = updated.meta?.matchSeats || {};
    const oldWhiteUid = oldSeats.white?.uid || updated.gameConfig?.whiteUid || null;
    const oldBlackUid = oldSeats.black?.uid || updated.gameConfig?.blackUid || null;
    const swappedSeats = {
      white: { ...(oldSeats.black || {}), claimedAt: Number(oldSeats.black?.claimedAt) || now },
      black: { ...(oldSeats.white || {}), claimedAt: Number(oldSeats.white?.claimedAt) || now }
    };
    const mode = updated.gameConfig?.clockMode === "unlimited" || Number(updated.gameConfig?.clockMinutes) === 0
      ? "unlimited" : "minutes";
    const rawMinutes = Number(updated.gameConfig?.clockMinutes ?? updated.clockState?.minutes ?? 5);
    const minutes = mode === "unlimited" ? 0 : Math.max(1, Math.min(180,
      Number.isFinite(rawMinutes) && rawMinutes > 0 ? rawMinutes : 5));
    const initialMs = mode === "unlimited" ? 0 : minutes * 60_000;
    const rematch = structuredClone(updated);
    rematch.status = "active";
    rematch.result = null;
    rematch.redoStack = null;
    rematch.board = { fen: START_FEN, lastMove: null, lastSan: null, lastUci: null, drawings: null,
      rev: 0, updatedAt: now };
    rematch.history = { initial: { fen: START_FEN, by: null, ts: now, revision: 0 } };
    rematch.requests = {};
    rematch.permissions = {};
    rematch.training = {};
    rematch.voiceCall = null;
    rematch.gameConfig = { ...(updated.gameConfig || {}), whiteUid: oldBlackUid,
      blackUid: oldWhiteUid };
    rematch.meta = { ...(updated.meta || {}), createdAt: now, matchSeats: swappedSeats, rematchOf: roomId };
    delete rematch.meta.retentionEndedAt;
    delete rematch.meta.retentionLockGeneration;
    if (updated.roomType === "adminMatch") rematch.meta.expiresAt = now + MATCH_TTL_MS;
    rematch.clockState = { ...(updated.clockState || {}), status: "ready", activeColor: "white",
      whiteMs: initialMs, blackMs: initialMs, startedAt: null,
      revision: Number(updated.clockState?.revision || 0) + 1,
      clockMode: mode, minutes, autoStartOnFirstMove: true };
    const rematchRef = db().ref(`rooms/${rematchRoomId}`);
    const create = await rematchRef.transaction((current) => {
      if (current === null) return rematch;
      if (current.meta?.rematchOf === roomId && current.status === "active") return current;
      return;
    }, undefined, false);
    if (!create.committed || create.snapshot.val()?.meta?.rematchOf !== roomId) {
      throw new HttpsError("aborted", "The rematch room could not be created safely.");
    }
    await Promise.all(Object.keys(updated.participants || {}).map(async (uid) => {
      const pointer = db().ref(`userRooms/${uid}`);
      await pointer.transaction((current) => current?.roomId === roomId
        ? { roomId: rematchRoomId, updatedAt: now } : current, undefined, false);
    }));
    if (updated.ownerUid && /^[A-Za-z0-9_:-]{1,128}$/.test(updated.ownerUid)) {
      await db().ref(`authorization/teacherRooms/${updated.ownerUid}/${rematchRoomId}`).set({
        roomId: rematchRoomId, roomType: updated.roomType, status: "active",
        participants: Object.keys(updated.participants || {}), participantsMap: updated.participants || {},
        meta: { createdAt: now, expiresAt: rematch.meta.expiresAt || null, shareMode: "private" }
      });
    }
  } else await markEndedRoomLifecycle(roomId, Number(updated?.meta?.retentionEndedAt));
  const receipt = { callerUid, roomId, operationId, requestHash: hash, action,
    status: updated?.status || "unknown", ...(rematchRoomId ? { rematchRoomId } : {}), completedAt: now };
  const verified = await writeVerifiedReceipt(receiptPath, receipt);
  return verified;
}

export async function listDiscoverablePlayRooms(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const rooms = (await db().ref("rooms").get()).val() || {};
  const visible = {};
  for (const [roomId, room] of Object.entries(rooms)) {
    if (room?.roomType !== "playInvite" || room?.meta?.shareMode !== "discoverable" || room?.status !== "active" || room?.meta?.closedAt) continue;
    visible[roomId] = {
      roomId,
      status: room.status,
      meta: { createdAt: room.meta?.createdAt || null },
      participants: Object.keys(room.participants || {}),
      participantsMap: room.participants || {},
      spectators: Object.keys(room.spectators || {}).length
    };
  }
  return { rooms: visible };
}

export async function setRoomSpectator(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const roomId = String(request.data?.roomId || "");
  const joined = request.data?.joined === true;
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId) throw new HttpsError("invalid-argument", "roomId is required.");
  const action = joined ? "spectator-join" : "spectator-leave";
  const hash = sha256({ callerUid, roomId, action });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different spectator request.");
    return prior;
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room || room.roomType !== "playInvite") throw new HttpsError("not-found", "Spectator room was not found.");
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) throw new HttpsError("not-found", "Spectator room was not found.");
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    if (!current || current.pendingEvent || current.roomType !== "playInvite" || current.status !== "active"
      || (current.meta?.shareMode !== "discoverable" && joined)
      || callerIsRoomMember(current, callerUid)) return;
    const spectators = { ...(current.spectators || {}) };
    if (joined) spectators[callerUid] = { joinedAt: now };
    else if (!spectators[callerUid]) return;
    else delete spectators[callerUid];
    const event = { callerUid, roomId, operationId, requestHash: hash, action, createdAt: now };
    return { ...current, spectators, pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event } };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("permission-denied", joined ? "Room is private or caller is already a participant." : "Caller is not a room spectator.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

export async function acceptPlayInvite(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const challengeId = String(request.data?.challengeId || "");
  const operationId = requireOperationId(request.data?.operationId);
  if (!challengeId || challengeId === callerUid) throw new HttpsError("invalid-argument", "A valid inviter challenge ID is required.");
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    const priorHash = sha256({ callerUid, challengeId, roomId: prior.roomId, action: "invite-accept" });
    if (prior.requestHash !== priorHash) throw new HttpsError("already-exists", "operationId was used with a different invite request.");
    return prior;
  }
  const challengeRef = db().ref(`challenges/${callerUid}/${challengeId}`);
  const challenge = (await challengeRef.get()).val();
  if (!challenge || challenge.from !== challengeId || !challenge.roomId) {
    throw new HttpsError("failed-precondition", "The challenge is not pending or is invalid.");
  }
  const roomId = String(challenge.roomId);
  const hash = sha256({ callerUid, challengeId, roomId, action: "invite-accept" });
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room || room.roomType !== "playInvite") throw new HttpsError("not-found", "Invite room was not found.");
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room || room.roomType !== "playInvite") throw new HttpsError("not-found", "Invite room was not found.");

  // An invite can be open on several devices for the same account. Once one
  // device accepts, another device must attach to that same room instead of
  // treating the now-accepted challenge as a failed invite.
  if (challenge.status === "accepted" && challenge.acceptedBy === callerUid) {
    const config = room.gameConfig || {};
    if (room.ownerUid !== challengeId || room.status !== "active"
      || !callerIsRoomMember(room, callerUid) || !callerIsRoomMember(room, challengeId)
      || config.locked !== true || ![config.whiteUid, config.blackUid].includes(callerUid)
      || ![config.whiteUid, config.blackUid].includes(challengeId)) {
      throw new HttpsError("failed-precondition", "This accepted invite no longer has an active room for your account.");
    }
    const now = Date.now();
    const pointerRef = db().ref(`userRooms/${callerUid}`);
    const pointerTx = await pointerRef.transaction((current) => {
      if (current === null) return null;
      const value = current;
      return value?.roomId === roomId ? value : { roomId, updatedAt: now };
    }, undefined, false);
    if (!pointerTx.committed && pointerTx.snapshot.val()?.roomId !== roomId) {
      throw new HttpsError("unavailable", "Could not attach this device to the accepted room.");
    }
    const receipt = await writeVerifiedReceipt(receiptPath, {
      callerUid, roomId, operationId, requestHash: hash, action: "invite-accept",
      paired: true, completedAt: now
    });
    return { ...receipt, alreadyAccepted: true };
  }
  if (challenge.status !== "pending") {
    throw new HttpsError("failed-precondition", "This invite is no longer pending. It may have expired, been declined, or been accepted by another account.");
  }
  const now = Date.now();
  const inviterUid = String(challenge.from);
  const eventKey = sha256({ callerUid, roomId, operationId, action: "invite-accept" });
  const user = await authAdmin().getUser(callerUid);
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    if (!current || current.pendingEvent || current.roomType !== "playInvite"
      || (current.status !== "pending" && !(current.status === "active" && callerIsRoomMember(current, callerUid)))
      || current.ownerUid !== inviterUid || !callerIsRoomMember(current, inviterUid)
      || current.meta?.closedAt || Number(current.meta?.inviteExpiresAt || 0) <= now) return;
    const config = current.gameConfig || {};
    if (config.locked !== true || ![config.whiteUid, config.blackUid].includes(callerUid)
      || ![config.whiteUid, config.blackUid].includes(inviterUid)) return;
    const participants = { ...(current.participants || {}), [callerUid]: user.email || null };
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "invite-accept", inviterUid, createdAt: now };
    return {
      ...current,
      participants,
      status: "active",
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event, userRoomUid: callerUid, challengeTargetUid: callerUid, challengeId }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Invite expired, was already accepted, or the room changed.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

export async function joinPlayInviteRoom(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const roomId = String(request.data?.roomId || "");
  const requestedSeat = request.data?.seat === "white" || request.data?.seat === "black" ? request.data.seat : null;
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId) throw new HttpsError("invalid-argument", "roomId is required.");
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    const hash = sha256({ callerUid, roomId, requestedSeat, action: "link-join" });
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return prior;
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room || room.roomType !== "playInvite") throw new HttpsError("not-found", "Private Play invite room was not found.");
  const hash = sha256({ callerUid, roomId, requestedSeat, action: "link-join" });
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) throw new HttpsError("not-found", "Private Play invite room was not found.");
  const now = Date.now();
  const user = await authAdmin().getUser(callerUid);
  const roomExpiryAt = roomLifecycleExpiryAt(room);
  const participantOnline = roomExpiryAt && roomExpiryAt <= now
    ? await roomHasFreshParticipantConnection(room, now) : false;
  if (roomExpiryAt && roomExpiryAt <= now && !participantOnline) {
    throw new HttpsError("failed-precondition", "This room has expired and cannot be resumed.");
  }
  const eventKey = sha256({ callerUid, roomId, operationId, action: "link-join" });
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    const currentExpiryAt = roomLifecycleExpiryAt(current);
    if (!current || current.pendingEvent || current.roomType !== "playInvite"
      || (current.status !== "pending" && !(current.status === "active" && callerIsRoomMember(current, callerUid)))
      || (currentExpiryAt && currentExpiryAt <= now && !participantOnline)
      || current.meta?.closedAt || (current.status === "pending" && Number(current.meta?.inviteExpiresAt || 0) <= now)) return;
    const config = current.gameConfig || {};
    if (config.locked !== true || ![config.whiteUid, config.blackUid].includes(callerUid)
      || !callerIsRoomMember(current, current.ownerUid)) return;
    const color = config.whiteUid === callerUid ? "white" : "black";
    if (requestedSeat && requestedSeat !== color) return;
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "link-join", seat: color, createdAt: now };
    return {
      ...current,
      participants: { ...(current.participants || {}), [callerUid]: current.participants?.[callerUid] || user.email || null },
      meta: { ...(current.meta || {}), lastVerifiedActivityAt: now },
      status: "active",
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event, userRoomUid: callerUid }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Room is expired, already joined, or the account is not the assigned player.");
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
}

export async function applyRoomMove(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const move = request.data?.move || {};
  const promotion = typeof move.promotion === "string" ? move.promotion.toLowerCase() : "q";
  const operationId = requireOperationId(request.data?.operationId);
  const expectedRevision = Number(request.data?.expectedRevision);
  const drawings = Array.isArray(request.data?.drawings) ? request.data.drawings.slice(0, 48) : [];
  if (!roomId || !/^[a-h][1-8]$/.test(move.from || "") || !/^[a-h][1-8]$/.test(move.to || "")
    || !["q", "r", "b", "n"].includes(promotion) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new HttpsError("invalid-argument", "A room, square coordinates, promotion, and expected revision are required.");
  }
  const hash = sha256({ callerUid, roomId, move: { from: move.from, to: move.to, promotion }, expectedRevision, drawings, action: "move" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different move request.");
    return prior;
  }

  const roomRef = db().ref(`rooms/${roomId}`);
  let room = (await roomRef.get()).val();
  if (!room) throw new HttpsError("not-found", "Room was not found.");
  const guest = request.auth.token?.firebase?.sign_in_provider === "anonymous";
  if (guest) {
    const identity = await authAdmin().getUser(callerUid);
    if (identity.providerData?.length) throw new HttpsError("permission-denied", "Guest identity was not verified.");
    if (room.roomType !== "adminMatch" || !callerIsRoomMember(room, callerUid)) throw new HttpsError("permission-denied", "Guests may move only in their explicitly joined Admin match.");
  } else {
    await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  }

  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) {
      await drainRoomPending(roomId, pending);
      return (await db().ref(receiptPath).get()).val();
    }
    await drainRoomPending(roomId, pending);
    room = (await roomRef.get()).val();
  }
  if (!room) throw new HttpsError("not-found", "Room was not found.");

  const now = Date.now();
  const roomExpiryAt = roomLifecycleExpiryAt(room);
  const participantOnline = roomExpiryAt && roomExpiryAt <= now
    ? await roomHasFreshParticipantConnection(room, now) : false;
  if (roomExpiryAt && roomExpiryAt <= now && !participantOnline) {
    throw new HttpsError("failed-precondition", "This game has expired after inactivity and cannot be resumed.");
  }
  const eventKey = sha256({ callerUid, roomId, operationId, action: "move" });
  const tx = await roomRef.transaction((candidate) => {
    if (candidate === null) return null;
    const value = candidate;
    const currentExpiryAt = roomLifecycleExpiryAt(value);
    if (value.pendingEvent || !callerIsRoomMember(value, callerUid) || value.status !== "active"
      || (currentExpiryAt && currentExpiryAt <= now && !participantOnline)) return;
    const board = value.board || {};
    if (Number(board.rev || 0) !== expectedRevision) return;
    const matchSeats = value.meta?.matchSeats || {};
    const seats = Object.keys(matchSeats).length ? matchSeats : value.seats || {};
    let assignedColor = null;
    if (seats.white?.uid === callerUid) assignedColor = "white";
    if (seats.black?.uid === callerUid) {
      if (assignedColor) return;
      assignedColor = "black";
    }
    const config = value.gameConfig || {};
    if (!assignedColor && config.locked === true) {
      if (config.whiteUid === callerUid) assignedColor = "white";
      if (config.blackUid === callerUid) {
        if (assignedColor) return;
        assignedColor = "black";
      }
    }
    if (!assignedColor) return;
    const currentClock = value.clockState;
    if (currentClock?.status === "running" && currentClock.clockMode !== "unlimited" && currentClock.startedAt) {
      const active = currentClock.activeColor === "black" ? "black" : "white";
      const field = active === "white" ? "whiteMs" : "blackMs";
      if (active !== assignedColor || Number(currentClock[field] || 0) - Math.max(0, now - Number(currentClock.startedAt)) <= 0) return;
    }
    let chess;
    try {
      chess = chessFromRoomHistory(value);
      if (automaticRoomResult(chess) || (chess.turn() === "w" ? "white" : "black") !== assignedColor) return;
    } catch { return; }
    let made;
    try { made = chess.move({ from: move.from, to: move.to, promotion }); } catch { return; }
    if (!made) return;

    const nextColor = chess.turn() === "w" ? "white" : "black";
    const clock = value.clockState && typeof value.clockState === "object" ? { ...value.clockState } : null;
    if (clock?.status === "running" && clock.clockMode !== "unlimited" && clock.startedAt) {
      const active = clock.activeColor === "black" ? "black" : "white";
      const elapsed = Math.max(0, now - Number(clock.startedAt));
      const field = active === "white" ? "whiteMs" : "blackMs";
      clock[field] = Math.max(0, Number(clock[field] || 0) - elapsed);
      clock.activeColor = nextColor;
      clock.startedAt = now;
      clock.revision = Number(clock.revision || 0) + 1;
    } else if (clock?.status === "ready" && clock.autoStartOnFirstMove === true) {
      clock.status = "running";
      clock.activeColor = nextColor;
      clock.startedAt = now;
      clock.revision = Number(clock.revision || 0) + 1;
    }
    const nextBoard = {
      ...board,
      fen: chess.fen(),
      lastActionBy: callerUid,
      updatedAt: now,
      drawings,
      lastMove: [made.from, made.to],
      lastSan: made.san || null,
      lastUci: `${made.from}${made.to}${made.promotion || ""}`,
      rev: expectedRevision + 1
    };
    const nextHistory = { ...(value.history || {}) };
    nextHistory[eventKey] = {
      fen: nextBoard.fen, by: callerUid, ts: now, san: nextBoard.lastSan, uci: nextBoard.lastUci,
      lastMove: nextBoard.lastMove, revision: nextBoard.rev, operationId
    };
    const result = automaticRoomResult(chess);
    const nextClock = clock ? { ...clock } : null;
    if (result && nextClock) {
      nextClock.status = "ended";
      nextClock.startedAt = null;
      nextClock.revision = Number(nextClock.revision || 0) + 1;
    }
    const requests = { ...(value.requests || {}), gameResult: null };
    const authoritativeResult = result ? { ...result, by: callerUid, ts: now } : null;
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "move", board: nextBoard, createdAt: now };
    return {
      ...value,
      board: nextBoard,
      history: nextHistory,
      meta: { ...(value.meta || {}), lastVerifiedActivityAt: now },
      ...(result ? { status: "ended", meta: { ...(value.meta || {}), retentionEndedAt: now }, requests,
        permissions: null } : {}),
      redoStack: null,
      ...(result ? { result: authoritativeResult } : {}),
      ...(nextClock ? { clockState: nextClock } : {}),
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Move is illegal, stale, out of turn, or room membership changed.");
  await drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
  if (tx.snapshot.val()?.status === "ended") await markEndedRoomLifecycle(roomId, Number(tx.snapshot.val()?.meta?.retentionEndedAt));
  return (await db().ref(receiptPath).get()).val();
}

export async function claimRoomDraw(request) {
  const callerUid = requireCaller(request);
  const roomId = String(request.data?.roomId || "");
  const reason = String(request.data?.reason || "");
  const expectedRevision = Number(request.data?.expectedRevision);
  if (!roomId || !["threefold-repetition", "fifty-move"].includes(reason)
    || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) {
    throw new HttpsError("invalid-argument", "A room, eligible draw reason, and board revision are required.");
  }
  const roomRef = db().ref(`rooms/${roomId}`);
  const snapshot = (await roomRef.get()).val();
  if (!snapshot) throw new HttpsError("not-found", "Room was not found.");
  const guest = request.auth.token?.firebase?.sign_in_provider === "anonymous";
  if (guest) {
    const identity = await authAdmin().getUser(callerUid);
    if (identity.providerData?.length || snapshot.roomType !== "adminMatch" || !callerIsRoomMember(snapshot, callerUid)) {
      throw new HttpsError("permission-denied", "This account cannot claim a draw in this room.");
    }
  } else {
    await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  }
  if (snapshot.pendingEvent) {
    await drainRoomPending(roomId, snapshot.pendingEvent);
    const refreshed = (await roomRef.get()).val();
    if (!refreshed) throw new HttpsError("not-found", "Room was not found.");
    Object.assign(snapshot, refreshed);
  }
  const now = Date.now();
  const tx = await roomRef.transaction((value) => {
    if (value === null) return null;
    const current = value;
    if (!current || current.status !== "active" || !callerIsRoomMember(current, callerUid)
      || Number(current.board?.rev || 0) !== expectedRevision) return;
    let chess;
    try { chess = chessFromRoomHistory(current); } catch { return; }
    const eligible = reason === "threefold-repetition" ? chess.isThreefoldRepetition() : chess.isDrawByFiftyMoves();
    if (!eligible || automaticRoomResult(chess)) return;
    const requests = { ...(current.requests || {}), gameResult: null };
    const result = { type: reason, winnerColor: null, by: callerUid, ts: now };
    const clockState = current.clockState ? { ...current.clockState, status: "ended", startedAt: null, revision: Number(current.clockState.revision || 0) + 1 } : current.clockState;
    return { ...current, status: "ended", meta: { ...(current.meta || {}), retentionEndedAt: now },
      requests, result, redoStack: null, permissions: null, ...(clockState ? { clockState } : {}) };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "This position does not allow that draw claim, or the board has changed.");
  await markEndedRoomLifecycle(roomId, Number(tx.snapshot.val()?.meta?.retentionEndedAt));
  return { result: tx.snapshot.val()?.result || null, status: "ended", revision: expectedRevision };
}

export async function joinAdminMatchSeat(request) {
  const callerUid = requireCaller(request);
  const anonymousGuest = request.auth.token?.firebase?.sign_in_provider === "anonymous";
  if (!anonymousGuest) await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  const roomId = String(request.data?.roomId || "");
  const seat = request.data?.seat;
  const operationId = requireOperationId(request.data?.operationId);
  if (!roomId || !["white", "black"].includes(seat)) throw new HttpsError("invalid-argument", "A match room and white/black seat are required.");
  const hash = sha256({ callerUid, roomId, seat, action: "seat-claim" });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const existing = (await db().ref(receiptPath).get()).val();
  if (existing) {
    if (existing.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return existing;
  }

  const roomRef = db().ref(`rooms/${roomId}`);
  let snapshot = (await roomRef.get()).val();
  if (!snapshot || snapshot.roomType !== "adminMatch") throw new HttpsError("not-found", "Admin match was not found.");
  if (snapshot.pendingEvent) {
    const pending = snapshot.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
    snapshot = (await roomRef.get()).val();
  }
  const now = Date.now();
  const user = await authAdmin().getUser(callerUid);
  if (anonymousGuest && user.providerData?.length) throw new HttpsError("permission-denied", "Anonymous guest identity was not verified.");
  const eventKey = sha256({ callerUid, roomId, operationId, action: "seat-claim" });
  const tx = await roomRef.transaction((candidate) => {
    if (candidate === null) return null;
    const room = candidate;
    if (room.roomType !== "adminMatch" || room.pendingEvent || room.meta?.closedAt || room.status === "cancelled") return;
    if (Number(room.meta?.expiresAt || 0) <= now) return;
    const seats = { ...(room.meta?.matchSeats || {}) };
    const existingSeat = Object.keys(seats).find((color) => seats[color]?.uid === callerUid);
    if (existingSeat && existingSeat !== seat) return;
    if (seats[seat]?.uid && seats[seat].uid !== callerUid) return;
    const opposite = seat === "white" ? "black" : "white";
    if (seats[opposite]?.uid === callerUid) return;
    seats[seat] = { uid: callerUid, email: user.email || null, claimedAt: now };
    const participants = { ...(room.participants || {}), [callerUid]: { seat, email: user.email || null, joinedAt: now } };
    const paired = Boolean(seats.white?.uid && seats.black?.uid && seats.white.uid !== seats.black.uid);
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "seat-claim", seat, paired, createdAt: now };
    return {
      ...room,
      meta: { ...room.meta, matchSeats: seats },
      participants,
      status: paired ? "active" : "pending",
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event, userRoomUid: callerUid }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Seat is occupied, expired, or the room state changed.");
  const pending = tx.snapshot.val().pendingEvent;
  return drainRoomPending(roomId, pending);
}
