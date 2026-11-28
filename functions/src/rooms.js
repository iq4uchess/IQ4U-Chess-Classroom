import { HttpsError } from "firebase-functions/v2/https";
import { Chess } from "chess.js";
import { authAdmin, db, requireCaller, requireOperationId, requireAnyRole, sha256, writeVerifiedReceipt } from "./shared.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const MATCH_TTL_MS = 12 * 60 * 60 * 1000;
const roomReceiptPath = (uid, operationId) => `authorization/roomOperations/${uid}/${sha256(operationId)}`;

function matchUrls(roomId, expiresAt) {
  return { roomId, expiresAt };
}

function callerIsRoomMember(room, uid) {
  return Boolean(room?.participants && Object.prototype.hasOwnProperty.call(room.participants, uid));
}

export async function createAdminMatch(request) {
  const callerUid = requireCaller(request);
  await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  const operationId = requireOperationId(request.data?.operationId);
  const minutes = Math.max(1, Math.min(180, Math.floor(Number(request.data?.clockMinutes) || 10)));
  const hash = sha256({ callerUid, action: "createAdminMatch", clockMinutes: minutes });
  const receiptPath = roomReceiptPath(callerUid, operationId);
  const prior = (await db().ref(receiptPath).get()).val();
  if (prior) {
    if (prior.requestHash !== hash) throw new HttpsError("already-exists", "operationId was used with a different room request.");
    return matchUrls(prior.roomId, prior.expiresAt);
  }
  const roomId = `m_${sha256({ callerUid, operationId }).slice(0, 30)}`;
  const createdAt = Date.now();
  const expiresAt = createdAt + MATCH_TTL_MS;
  const initialMs = minutes * 60 * 1000;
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
    gameConfig: { locked: true, configuredBy: callerUid, clockMinutes: minutes },
    clockState: {
      status: "ready", activeColor: "white", whiteMs: initialMs, blackMs: initialMs,
      startedAt: null, revision: 0, clockMode: "minutes", minutes, autoStartOnFirstMove: true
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
    [`userRooms/${callerUid}`]: { roomId, updatedAt: now },
    [receiptPath]: receipt
  };
  await db().ref().update(updates);
  const verified = (await db().ref(receiptPath).get()).val();
  if (verified?.requestHash !== hash || (await db().ref(`rooms/${roomId}/ownerUid`).get()).val() !== callerUid) {
    throw new HttpsError("data-loss", "Play room creation verification failed.");
  }
  return { roomId };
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
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, operationId, roomId, action: "configure-play-invite" });
  const tx = await roomRef.transaction((room) => {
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
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event }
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
    const current = (await userRoomRef.get()).val();
    if (current?.roomId === roomId) await userRoomRef.remove();
  } else if (pending.userRoomUid) {
    const userRoomRef = db().ref(`userRooms/${pending.userRoomUid}`);
    await userRoomRef.set({ roomId, updatedAt: pending.event.createdAt });
    const index = (await userRoomRef.get()).val();
    if (index?.roomId !== roomId) throw new HttpsError("data-loss", "Room membership index verification failed.");
  }
  if (Array.isArray(pending.userRoomUids)) {
    await Promise.all(pending.userRoomUids.map(async (uid) => {
      const pointerRef = db().ref(`userRooms/${uid}`);
      const pointer = (await pointerRef.get()).val();
      if (pointer?.roomId === roomId) await pointerRef.remove();
    }));
  }
  if (pending.challengeTargetUid && pending.challengeId && pending.event?.action === "invite-accept") {
    const challengeRef = db().ref(`challenges/${pending.challengeTargetUid}/${pending.challengeId}`);
    const challengeTx = await challengeRef.transaction((current) => {
      if (current?.status === "accepted" && current.acceptedBy === pending.event.callerUid && current.roomId === roomId) return current;
      if (current?.status !== "pending" || current.roomId !== roomId || current.from !== pending.challengeId) return;
      return { ...current, status: "accepted", acceptedBy: pending.event.callerUid, acceptedAt: pending.event.createdAt };
    }, undefined, false);
    const challenge = challengeTx.snapshot.val();
    if (!challenge?.status || challenge.status !== "accepted" || challenge.acceptedBy !== pending.event.callerUid) {
      throw new HttpsError("failed-precondition", "The invite could not be finalized; room recovery is required.");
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
    if (pending.event.action === "move") {
      await Promise.all(Object.keys(room.participants || {}).map((uid) => db().ref(`liveBoards/${uid}`).update({
        fen: pending.event.board?.fen || null,
        drawings: pending.event.board?.drawings || null,
        source: "room",
        page: "play",
        roomId,
        lastActionBy: pending.event.callerUid,
        lastMove: pending.event.board?.lastMove || null,
        lastSan: pending.event.board?.lastSan || null,
        lastUci: pending.event.board?.lastUci || null,
        updatedAt: pending.event.createdAt
      })));
    }
  }
  const verified = await writeVerifiedReceipt(roomReceiptPath(pending.callerUid, pending.operationId), receipt);
  const roomRef = db().ref(`rooms/${roomId}`);
  const cleanup = await roomRef.transaction((current) => {
    if (current?.pendingEvent?.operationId !== pending.operationId
      || current.pendingEvent.requestHash !== pending.requestHash) return;
    const next = { ...current };
    delete next.pendingEvent;
    return next;
  }, undefined, false);
  if (!cleanup.committed && cleanup.snapshot.val()?.pendingEvent?.operationId === pending.operationId) {
    throw new HttpsError("unavailable", "Room event cleanup requires recovery.");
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
  if (room.roomType === "adminMatch") await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  if ((room.ownerUid || room.meta?.createdBy) !== callerUid) throw new HttpsError("permission-denied", "Only the room owner can replace its board.");
  if (room.roomType !== "adminMatch" && room.status !== "pending") throw new HttpsError("failed-precondition", "An active Play room accepts legal moves only; board replacement is limited to setup.");
  if (room.pendingEvent) {
    const pending = room.pendingEvent;
    if (pending.operationId === operationId && pending.requestHash === hash) return drainRoomPending(roomId, pending);
    await drainRoomPending(roomId, pending);
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "board-reset" });
  const tx = await roomRef.transaction((current) => {
    if (!current || current.pendingEvent || (current.ownerUid || current.meta?.createdBy) !== callerUid
      || (current.roomType !== "adminMatch" && current.status !== "pending")
      || (expectedRevision !== null && Number(current.board?.rev || 0) !== expectedRevision)) return;
    const board = {
      ...(current.board || {}), fen, drawings, lastMove,
      lastActionBy: callerUid, updatedAt: now, rev: Number(current.board?.rev || 0) + 1,
      lastSan: null, lastUci: null
    };
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "board-reset", board, createdAt: now };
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
  const ownerUid = room.ownerUid || room.meta?.createdBy;
  if (room.roomType === "adminMatch") await requireAnyRole(callerUid, ["teacher", "platformAdmin"], request.auth.token);
  else await requireAnyRole(callerUid, ["student", "teacher", "platformAdmin"], request.auth.token);
  if (ownerUid !== callerUid) throw new HttpsError("permission-denied", "Only the room owner can close this room.");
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
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "room-cancel" });
  const tx = await roomRef.transaction((current) => {
    if (!current || current.pendingEvent || (current.ownerUid || current.meta?.createdBy) !== callerUid) return;
    const userRoomUids = Object.keys(current.participants || {});
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "room-cancel", userRoomUids, createdAt: now };
    return {
      ...current,
      status: "cancelled",
      meta: { ...current.meta, closedAt: now, closedBy: callerUid },
      participants: {},
      spectators: {},
      requests: {},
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
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "status-transition" });
  const tx = await roomRef.transaction((current) => {
    if (!current || current.pendingEvent || !expectedStatuses.includes(current.status || "pending")) return;
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "status-transition", nextStatus, createdAt: now };
    return { ...current, status: nextStatus, pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event } };
  }, undefined, false);
  if (!tx.committed) return false;
  return drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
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
  }
  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action });
  const tx = await roomRef.transaction((current) => {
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
  if (!challenge || challenge.from !== challengeId || challenge.status !== "pending" || !challenge.roomId) {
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
  const now = Date.now();
  const inviterUid = String(challenge.from);
  const eventKey = sha256({ callerUid, roomId, operationId, action: "invite-accept" });
  const user = await authAdmin().getUser(callerUid);
  const tx = await roomRef.transaction((current) => {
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
  const now = Date.now();
  const user = await authAdmin().getUser(callerUid);
  const eventKey = sha256({ callerUid, roomId, operationId, action: "link-join" });
  const tx = await roomRef.transaction((current) => {
    if (!current || current.pendingEvent || current.roomType !== "playInvite"
      || (current.status !== "pending" && !(current.status === "active" && callerIsRoomMember(current, callerUid)))
      || current.meta?.closedAt || (current.status === "pending" && Number(current.meta?.inviteExpiresAt || 0) <= now)) return;
    const config = current.gameConfig || {};
    if (config.locked !== true || ![config.whiteUid, config.blackUid].includes(callerUid)
      || !callerIsRoomMember(current, current.ownerUid)) return;
    const color = config.whiteUid === callerUid ? "white" : "black";
    if (requestedSeat && requestedSeat !== color) return;
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "link-join", seat: color, createdAt: now };
    return {
      ...current,
      participants: { ...(current.participants || {}), [callerUid]: user.email || null },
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

  const now = Date.now();
  const eventKey = sha256({ callerUid, roomId, operationId, action: "move" });
  const tx = await roomRef.transaction((current) => {
    const value = current || {};
    if (value.pendingEvent || !callerIsRoomMember(value, callerUid) || value.status !== "active") return;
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
    let chess;
    try {
      chess = new Chess(board.fen || "start");
      if (chess.isGameOver() || (chess.turn() === "w" ? "white" : "black") !== assignedColor) return;
    } catch { return; }
    let made;
    try { made = chess.move({ from: move.from, to: move.to, promotion }); } catch { return; }
    if (!made) return;

    const nextColor = chess.turn() === "w" ? "white" : "black";
    const clock = value.clockState && typeof value.clockState === "object" ? { ...value.clockState } : null;
    if (clock?.status === "running" && clock.startedAt) {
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
    const event = { callerUid, roomId, operationId, requestHash: hash, action: "move", board: nextBoard, createdAt: now };
    return {
      ...value,
      board: nextBoard,
      history: nextHistory,
      redoStack: null,
      ...(clock ? { clockState: clock } : {}),
      pendingEvent: { callerUid, operationId, requestHash: hash, eventKey, event }
    };
  }, undefined, false);
  if (!tx.committed) throw new HttpsError("failed-precondition", "Move is illegal, stale, out of turn, or room membership changed.");
  await drainRoomPending(roomId, tx.snapshot.val().pendingEvent);
  return (await db().ref(receiptPath).get()).val();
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
  const tx = await roomRef.transaction((current) => {
    const room = current || {};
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
