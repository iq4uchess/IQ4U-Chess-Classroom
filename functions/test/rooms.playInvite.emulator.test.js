import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";
import { sha256 } from "../src/shared.js";
import { sendPlayInvite, acceptPlayInvite, createPlayInvitation, acceptPlayInvitation, cancelPlayInvitation, declinePlayInvitation,
  applyRoomMove, cancelPlayRoom, finishPlayRoomAction } from "../src/rooms.js";

const PROJECT = "demo-iq4u-admin";
const DATABASE_NAMESPACE = `${PROJECT}-default-rtdb`;
const enabled = process.env.RUN_FIREBASE_EMULATOR_TESTS === "true";
if (enabled && process.env.GCLOUD_PROJECT !== PROJECT) {
  throw new Error(`Refusing Play room Emulator tests outside explicit project ${PROJECT}.`);
}
if (enabled) {
  process.env.GCLOUD_PROJECT = PROJECT;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
  process.env.FIREBASE_DATABASE_EMULATOR_HOST = "127.0.0.1:9000";
}

let app;
let auth;
let db;
const createdUids = [];
const testOrSkip = (name, options, fn) => test(name, { ...options, skip: !enabled }, fn);

before(async () => {
  if (!enabled) return;
  app = initializeApp({
    projectId: PROJECT,
    databaseURL: `http://127.0.0.1:9000?ns=${DATABASE_NAMESPACE}`
  });
  auth = getAuth(app);
  db = getDatabase(app);
});

after(async () => {
  if (!enabled) return;
  await Promise.all(createdUids.map((uid) => auth.deleteUser(uid).catch(() => {})));
  if (app) await deleteApp(app);
});

async function createStudent(label) {
  const uid = `${label}_${Date.now()}_${randomUUID().slice(0, 8)}`;
  await auth.createUser({ uid, email: `${uid}@example.test`, password: "synthetic-only-123" });
  createdUids.push(uid);
  await db.ref(`authorization/users/${uid}`).set({
    accountStatus: "active",
    revokedAfterAuthTimeSeconds: 0,
    roles: { student: true }
  });
  return {
    uid,
    email: `${uid}@example.test`,
    password: "synthetic-only-123",
    request: (data) => ({
      auth: { uid, token: { auth_time: Math.floor(Date.now() / 1000) } },
      data
    })
  };
}

async function authenticateDevice(actor) {
  const response = await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: actor.email, password: actor.password, returnSecureToken: true })
  });
  assert.equal(response.ok, true, "Auth Emulator should sign in each synthetic player device");
  return (await response.json()).idToken;
}

function listenUntil(path, idToken, predicate) {
  const controller = new AbortController();
  const url = new URL(`http://127.0.0.1:9000/${path}.json`);
  url.searchParams.set("ns", DATABASE_NAMESPACE);
  url.searchParams.set("auth", idToken);
  const value = (async () => {
    const response = await fetch(url, {
      headers: { accept: "text/event-stream" },
      signal: controller.signal
    });
    if (!response.ok || !response.body) throw new Error(`Authenticated RTDB listener failed (${response.status}) for ${path}`);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value: chunk } = await reader.read();
      if (done) throw new Error(`Authenticated RTDB listener closed before ${path} matched.`);
      buffer += decoder.decode(chunk, { stream: true });
      const frames = buffer.split("\n\n");
      buffer = frames.pop() || "";
      for (const frame of frames) {
        const dataLine = frame.split("\n").find((line) => line.startsWith("data:"));
        if (!dataLine) continue;
        const event = JSON.parse(dataLine.slice(5).trim());
        if (event.path === "/" && predicate(event.data)) return event.data;
      }
    }
  })().finally(() => controller.abort());
  return { value, off: () => controller.abort() };
}

testOrSkip("retired invitation ID cannot be recreated by a stale create retry", {}, async () => {
  const sender = await createStudent("retired_invite_sender");
  const target = await createStudent("retired_invite_target");
  const operationId = randomUUID();
  const inviteId = `i_${sha256({ callerUid: sender.uid, operationId, action: "play-invitation" }).slice(0, 30)}`;
  const fencePath = `retentionFences/playInvites/${inviteId}`;
  await db.ref(fencePath).set({ status: "permanent", sourceHash: "test-only" });
  await assert.rejects(createPlayInvitation(sender.request({ targetUid: target.uid, operationId, inviterColor: "white", clockMode: "unlimited" })),
    /already retired/i);
  assert.equal((await db.ref(`playInvites/${inviteId}`).get()).exists(), false);
});

testOrSkip("Play Online resignation and mutually accepted draw persist terminal RTDB results", {}, async () => {
  const white = await createStudent("terminal_result_white");
  const black = await createStudent("terminal_result_black");
  const resignRoomId = `r_${randomUUID().replaceAll("-", "").slice(0, 28)}`;
  const drawRoomId = `r_${randomUUID().replaceAll("-", "").slice(0, 28)}`;
  const resignPath = `rooms/${resignRoomId}`;
  const drawPath = `rooms/${drawRoomId}`;
  const resignOperationId = randomUUID();
  const drawOperationId = randomUUID();
  const resignReceiptPath = `authorization/roomOperations/${white.uid}/${sha256(resignOperationId)}`;
  const drawReceiptPath = `authorization/roomOperations/${white.uid}/${sha256(drawOperationId)}`;
  const participants = { [white.uid]: { role: "player" }, [black.uid]: { role: "player" } };
  const gameConfig = { whiteUid: white.uid, blackUid: black.uid };
  try {
    await Promise.all([
      db.ref(resignPath).set({ roomId: resignRoomId, roomType: "playInvite", status: "active", participants, gameConfig, meta: {},
        clockState: { status: "running", startedAt: Date.now(), revision: 0 }, requests: {} }),
      db.ref(drawPath).set({ roomId: drawRoomId, roomType: "playInvite", status: "active", participants, gameConfig, meta: {},
        clockState: { status: "running", startedAt: Date.now(), revision: 0 },
        requests: { draw: { by: white.uid, ts: Date.now(), approvals: { [white.uid]: true, [black.uid]: true } } } })
    ]);

    await finishPlayRoomAction(white.request({ roomId: resignRoomId, action: "resign", operationId: resignOperationId }));
    const resigned = (await db.ref(resignPath).get()).val();
    assert.equal(resigned.status, "ended");
    assert.equal(resigned.result.type, "resign");
    assert.equal(resigned.result.resignedColor, "white");
    assert.equal(resigned.result.winnerColor, "black");
    assert.equal(resigned.meta.retentionEndedAt > 0, true);

    await finishPlayRoomAction(black.request({ roomId: drawRoomId, action: "draw", operationId: drawOperationId }));
    const drawn = (await db.ref(drawPath).get()).val();
    assert.equal(drawn.status, "ended");
    assert.equal(drawn.result.type, "draw");
    assert.equal(drawn.result.winnerColor, undefined);
    assert.equal(drawn.meta.retentionEndedAt > 0, true);
  } finally {
    await Promise.all([
      db.ref(resignPath).remove(), db.ref(drawPath).remove(),
      db.ref(resignReceiptPath).remove(), db.ref(drawReceiptPath).remove(),
      db.ref(`userRooms/${white.uid}`).remove(), db.ref(`userRooms/${black.uid}`).remove()
    ]);
  }
});

testOrSkip("a stale close request cannot mutate an invitation after its permanent retention fence", {}, async () => {
  const sender = await createStudent("retention_fenced_close_sender");
  const target = await createStudent("retention_fenced_close_target");
  const created = await createPlayInvitation(sender.request({ targetUid: target.uid, operationId: randomUUID(),
    inviterColor: "white", clockMode: "unlimited" }));
  const fencePath = `retentionFences/playInvites/${created.inviteId}`;
  await db.ref(fencePath).set({ status: "permanent", sourceHash: "test-only" });
  await assert.rejects(cancelPlayInvitation(sender.request({ inviteId: created.inviteId, operationId: randomUUID() })),
    /permanently retired/i);
  assert.equal((await db.ref(`playInvites/${created.inviteId}/status`).get()).val(), "pending");
});

testOrSkip("Play invite accepts idempotently across devices and both seats receive synced moves", { timeout: 30000 }, async () => {
  const inviter = await createStudent("inviter");
  const invitee = await createStudent("invitee");
  const inviterToken = await authenticateDevice(inviter);
  const inviteeDeviceOneToken = await authenticateDevice(invitee);
  const inviteeDeviceTwoToken = await authenticateDevice(invitee);
  const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const sendOperationId = randomUUID();
  const inviteRequest = {
    operationId: sendOperationId, targetUid: invitee.uid, inviterColor: "white",
    clockMode: "minutes", minutes: 5, initialFen: startFen
  };
  const invite = await sendPlayInvite(inviter.request(inviteRequest));
  console.log("room-test: sent invite");
  const retryInvite = await sendPlayInvite(inviter.request(inviteRequest));
  console.log("room-test: retried invite");
  assert.equal(retryInvite.roomId, invite.roomId);
  assert.ok(invite.roomId);

  const challengePath = `challenges/${invitee.uid}/${inviter.uid}`;
  const challenge = (await db.ref(challengePath).get()).val();
  assert.equal(challenge.roomId, invite.roomId);
  assert.equal(challenge.status, "pending");
  assert.equal((await db.ref(`userRooms/${inviter.uid}/roomId`).get()).val(), invite.roomId);
  const pendingRoom = (await db.ref(`rooms/${invite.roomId}`).get()).val();
  assert.equal(pendingRoom.roomType, "playInvite");
  assert.equal(pendingRoom.pendingEvent, undefined);
  assert.equal(pendingRoom.status, "pending");
  assert.equal(pendingRoom.ownerUid, inviter.uid);
  assert.equal(pendingRoom.meta.createdBy, inviter.uid);
  assert.equal(pendingRoom.meta.closedAt, undefined);
  assert.ok(pendingRoom.participants?.[inviter.uid] !== undefined);
  assert.equal(pendingRoom.gameConfig.locked, true);
  assert.equal(pendingRoom.gameConfig.whiteUid, inviter.uid);
  assert.equal(pendingRoom.gameConfig.blackUid, invitee.uid);
  assert.ok(Number(pendingRoom.meta.inviteExpiresAt) > Date.now());

  const firstAccept = await acceptPlayInvite(invitee.request({
    operationId: randomUUID(), challengeId: inviter.uid
  }));
  console.log("room-test: first accept");
  assert.equal(firstAccept.roomId, invite.roomId);

  // A second device has its own operation id but the same authenticated UID.
  const secondDeviceAccept = await acceptPlayInvite(invitee.request({
    operationId: randomUUID(), challengeId: inviter.uid
  }));
  console.log("room-test: second accept");
  assert.equal(secondDeviceAccept.roomId, invite.roomId);
  assert.equal(secondDeviceAccept.alreadyAccepted, true);

  const roomPath = `rooms/${invite.roomId}`;
  const room = (await db.ref(roomPath).get()).val();
  assert.equal(room.status, "active");
  assert.deepEqual(Object.keys(room.participants).sort(), [inviter.uid, invitee.uid].sort());
  assert.equal(room.gameConfig.whiteUid, inviter.uid);
  assert.equal(room.gameConfig.blackUid, invitee.uid);
  assert.equal(room.gameConfig.clockMode, "minutes");
  assert.equal(room.gameConfig.minutes, 5);
  assert.equal((await db.ref(`userRooms/${invitee.uid}/roomId`).get()).val(), invite.roomId);

  // Authenticated Web SDK clients model the inviter, invitee, and a second
  // device signed into the same invitee account.
  const inviterPointer = listenUntil(`userRooms/${inviter.uid}/roomId`, inviterToken, (value) => value === invite.roomId);
  const inviteePointerOne = listenUntil(`userRooms/${invitee.uid}/roomId`, inviteeDeviceOneToken, (value) => value === invite.roomId);
  const inviteePointerTwo = listenUntil(`userRooms/${invitee.uid}/roomId`, inviteeDeviceTwoToken, (value) => value === invite.roomId);
  const inviterView = listenUntil(`${roomPath}/board`, inviterToken, (value) => Number(value?.rev || 0) === 2);
  const inviteeDeviceOne = listenUntil(`${roomPath}/board`, inviteeDeviceOneToken, (value) => Number(value?.rev || 0) === 2);
  const inviteeDeviceTwo = listenUntil(`${roomPath}/board`, inviteeDeviceTwoToken, (value) => Number(value?.rev || 0) === 2);
  try {
    const pointers = await Promise.all([inviterPointer.value, inviteePointerOne.value, inviteePointerTwo.value]);
    console.log("room-test: listeners connected");
    assert.deepEqual(pointers, [invite.roomId, invite.roomId, invite.roomId]);
    await applyRoomMove(inviter.request({
      roomId: invite.roomId,
      move: { from: "e2", to: "e4", promotion: "q" },
      drawings: [], expectedRevision: 0, operationId: randomUUID()
    }));
    console.log("room-test: first move");
    await applyRoomMove(invitee.request({
      roomId: invite.roomId,
      move: { from: "e7", to: "e5", promotion: "q" },
      drawings: [], expectedRevision: 1, operationId: randomUUID()
    }));
    console.log("room-test: second move");
    const synchronized = await Promise.all([inviterView.value, inviteeDeviceOne.value, inviteeDeviceTwo.value]);
    assert.equal(synchronized[0].fen, synchronized[1].fen);
    assert.equal(synchronized[1].fen, synchronized[2].fen);
    assert.equal(synchronized[0].rev, 2);
  } finally {
    inviterPointer.off();
    inviteePointerOne.off();
    inviteePointerTwo.off();
    inviterView.off();
    inviteeDeviceOne.off();
    inviteeDeviceTwo.off();
  }

  const finalRoom = (await db.ref(roomPath).get()).val();
  assert.equal(finalRoom.board.rev, 2);
  assert.equal(finalRoom.board.fen.split(" ")[1], "w");
  assert.equal(Object.keys(finalRoom.history).length, 3);

  await cancelPlayRoom(invitee.request({ roomId: invite.roomId, operationId: randomUUID() }));
  const closedRoom = (await db.ref(roomPath).get()).val();
  // Below 30 legal plies (only 2 plies played), explicit cancel immediately deletes the cancelled room & references.
  assert.equal(closedRoom, null);
  assert.equal((await db.ref(`retentionFences/roomHistory/${invite.roomId}/status`).get()).val(), "cancelled");
  assert.equal((await db.ref(`userRooms/${inviter.uid}`).get()).exists(), false);
  assert.equal((await db.ref(`userRooms/${invitee.uid}`).get()).exists(), false);
});

testOrSkip("Play invitation IDs create one shared room after acceptance and sync every same-account device", { timeout: 30000 }, async () => {
  const inviter = await createStudent("invite_id_sender");
  const invitee = await createStudent("invite_id_target");
  const otherSender = await createStudent("invite_id_other");
  const inviterToken = await authenticateDevice(inviter);
  const inviteeDeviceOneToken = await authenticateDevice(invitee);
  const inviteeDeviceTwoToken = await authenticateDevice(invitee);
  const startFen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
  const payload = {
    targetUid: invitee.uid, inviterColor: "white", clockMode: "minutes", minutes: 3, initialFen: startFen
  };
  const sent = await createPlayInvitation(inviter.request({ ...payload, operationId: randomUUID() }));
  assert.ok(sent.inviteId);
  assert.equal(sent.status, "pending");
  const inviteRef = db.ref(`playInvites/${sent.inviteId}`);
  assert.equal((await inviteRef.child("roomId").get()).exists(), false);
  assert.equal((await db.ref(`userRooms/${inviter.uid}`).get()).exists(), false);
  assert.equal((await db.ref(`playInviteAccounts/${inviter.uid}/${sent.inviteId}/role`).get()).val(), "sender");
  assert.equal((await db.ref(`playInviteAccounts/${invitee.uid}/${sent.inviteId}/role`).get()).val(), "recipient");
  const senderOutbox = listenUntil(`playInviteAccounts/${inviter.uid}`, inviterToken, (value) => value?.[sent.inviteId]?.role === "sender");
  const inviteeInbox = listenUntil(`playInviteAccounts/${invitee.uid}`, inviteeDeviceOneToken, (value) => value?.[sent.inviteId]?.role === "recipient");
  try {
    await Promise.all([senderOutbox.value, inviteeInbox.value]);
  } finally {
    senderOutbox.off();
    inviteeInbox.off();
  }

  await assert.rejects(
    createPlayInvitation(otherSender.request({ ...payload, operationId: randomUUID(), targetUid: invitee.uid })),
    /pending invitation/i
  );

  const cancelled = await cancelPlayInvitation(inviter.request({ inviteId: sent.inviteId, operationId: randomUUID() }));
  assert.equal(cancelled.status, "cancelled");
  assert.equal((await inviteRef.child("status").get()).val(), "cancelled");
  assert.equal((await db.ref(`playInviteAccounts/${inviter.uid}/${sent.inviteId}`).get()).exists(), false);
  assert.equal((await db.ref(`playInviteAccounts/${invitee.uid}/${sent.inviteId}`).get()).exists(), false);

  const fresh = await createPlayInvitation(inviter.request({ ...payload, operationId: randomUUID() }));
  const freshInvite = (await db.ref(`playInvites/${fresh.inviteId}`).get()).val();
  assert.equal(freshInvite.roomId, undefined);
  const [accepted, duplicateDeviceAccept] = await Promise.all([
    acceptPlayInvitation(invitee.request({ inviteId: fresh.inviteId, operationId: randomUUID() })),
    acceptPlayInvitation(invitee.request({ inviteId: fresh.inviteId, operationId: randomUUID() }))
  ]);
  assert.ok(accepted.roomId);
  assert.equal(duplicateDeviceAccept.roomId, accepted.roomId);

  const roomPath = `rooms/${accepted.roomId}`;
  const room = (await db.ref(roomPath).get()).val();
  assert.equal(room.status, "active");
  assert.deepEqual(Object.keys(room.participants).sort(), [inviter.uid, invitee.uid].sort());
  assert.equal(room.gameConfig.whiteUid, inviter.uid);
  assert.equal(room.gameConfig.blackUid, invitee.uid);
  assert.equal(room.clockState.status, "ready");
  assert.equal(room.clockState.whiteMs, 180000);
  assert.equal((await db.ref(`userRooms/${inviter.uid}/roomId`).get()).val(), accepted.roomId);
  assert.equal((await db.ref(`userRooms/${invitee.uid}/roomId`).get()).val(), accepted.roomId);

  const boardPath = `${roomPath}/board`;
  const inviterBoard = listenUntil(boardPath, inviterToken, (value) => Number(value?.rev || 0) === 2);
  const inviteeBoardOne = listenUntil(boardPath, inviteeDeviceOneToken, (value) => Number(value?.rev || 0) === 2);
  const inviteeBoardTwo = listenUntil(boardPath, inviteeDeviceTwoToken, (value) => Number(value?.rev || 0) === 2);
  try {
    const first = await applyRoomMove(inviter.request({
      roomId: accepted.roomId, move: { from: "e2", to: "e4", promotion: "q" },
      drawings: [], expectedRevision: 0, operationId: randomUUID()
    }));
    assert.equal(first.rev, 1);
    const second = await applyRoomMove(invitee.request({
      roomId: accepted.roomId, move: { from: "e7", to: "e5", promotion: "q" },
      drawings: [], expectedRevision: 1, operationId: randomUUID()
    }));
    assert.equal(second.rev, 2);
    const boards = await Promise.all([inviterBoard.value, inviteeBoardOne.value, inviteeBoardTwo.value]);
    assert.equal(boards[0].fen, boards[1].fen);
    assert.equal(boards[1].fen, boards[2].fen);
  } finally {
    inviterBoard.off();
    inviteeBoardOne.off();
    inviteeBoardTwo.off();
  }

  const syncedRoom = (await db.ref(roomPath).get()).val();
  assert.equal(syncedRoom.board.rev, 2);
  assert.equal(Object.keys(syncedRoom.history).length, 3);
  assert.equal(syncedRoom.clockState.status, "running");
  assert.equal(syncedRoom.clockState.activeColor, "white");

  const finishMove = async (actor, from, to, expectedRevision) => applyRoomMove(actor.request({
    roomId: accepted.roomId, move: { from, to, promotion: "q" },
    drawings: [], expectedRevision, operationId: randomUUID()
  }));
  await finishMove(inviter, "d1", "h5", 2);
  await finishMove(invitee, "b8", "c6", 3);
  await finishMove(inviter, "f1", "c4", 4);
  await finishMove(invitee, "g8", "f6", 5);
  await finishMove(inviter, "h5", "f7", 6);
  const completedRoom = (await db.ref(roomPath).get()).val();
  assert.equal(completedRoom.status, "ended");
  assert.equal(completedRoom.requests?.gameResult ?? null, null, "the processed game-result request is removed");
  assert.equal(completedRoom.result.type, "checkmate", "the authoritative result is retained with the game");
  assert.equal(completedRoom.result.winnerColor, "white");
  assert.equal(completedRoom.clockState.status, "ended");
  assert.equal(completedRoom.board.rev, 7);

  await assert.rejects(cancelPlayRoom(inviter.request({ roomId: accepted.roomId, operationId: randomUUID() })),
    (error) => error.code === "failed-precondition", "a finished game cannot be rewritten as cancelled");
  const closed = (await db.ref(roomPath).get()).val();
  assert.equal(closed.status, "ended");
  assert.equal(closed.clockState.status, "ended");
  const retirement = (await db.ref(`retentionFences/roomHistory/${accepted.roomId}`).get()).val();
  assert.equal(retirement.status, "ended");
  assert.equal(retirement.retiredAt, closed.meta.retentionEndedAt);
  await db.ref(`${roomPath}/requests/rematch`).set({ by: inviter.uid, ts: Date.now(),
    approvals: { [inviter.uid]: true, [invitee.uid]: true } });
  const beforeRematch = (await db.ref(roomPath).get()).val();
  assert.equal(beforeRematch.status, "ended");
  assert.equal(beforeRematch.pendingEvent, undefined);
  assert.equal(beforeRematch.meta.retentionLockGeneration, undefined);
  assert.ok(Date.now() < Number(beforeRematch.meta.retentionEndedAt) + 48 * 60 * 60 * 1000);
  assert.deepEqual(Object.keys(beforeRematch.participants || {}).sort(), [inviter.uid, invitee.uid].sort());
  assert.deepEqual(beforeRematch.requests.rematch.approvals, { [inviter.uid]: true, [invitee.uid]: true });
  const rematchReceipt = await finishPlayRoomAction(inviter.request({ roomId: accepted.roomId, action: "rematch", operationId: randomUUID() }));
  const preservedGame = (await db.ref(roomPath).get()).val();
  const rematch = (await db.ref(`rooms/${rematchReceipt.rematchRoomId}`).get()).val();
  assert.equal(preservedGame.status, "ended", "the original room remains reviewable for 48 hours");
  assert.equal(preservedGame.result.type, "checkmate");
  assert.equal(Object.keys(preservedGame.history).length, 8);
  assert.equal((await db.ref(`retentionFences/roomHistory/${accepted.roomId}`).get()).exists(), true,
    "the original room keeps its expiry generation");
  assert.notEqual(rematchReceipt.rematchRoomId, accepted.roomId);
  assert.equal(rematch.status, "active");
  assert.equal(rematch.meta.rematchOf, accepted.roomId);
  assert.equal(Object.keys(rematch.history).length, 1);
  assert.equal((await db.ref(`userRooms/${inviter.uid}/roomId`).get()).val(), rematchReceipt.rematchRoomId);
  assert.equal((await db.ref(`userRooms/${invitee.uid}/roomId`).get()).val(), rematchReceipt.rematchRoomId);
});

testOrSkip("Play invitation decline, expiry, and recipient validation work", { timeout: 30000 }, async () => {
  const sender = await createStudent("invite_terminal_sender");
  const target = await createStudent("invite_terminal_target");
  const another = await createStudent("invite_terminal_another");
  const payload = { targetUid: target.uid, inviterColor: "black", clockMode: "unlimited", initialFen: "startpos" };

  const declinedInvite = await createPlayInvitation(sender.request({ ...payload, operationId: randomUUID() }));
  const declined = await declinePlayInvitation(target.request({ inviteId: declinedInvite.inviteId, operationId: randomUUID() }));
  assert.equal(declined.status, "declined");
  assert.equal((await db.ref(`playInvites/${declinedInvite.inviteId}/status`).get()).val(), "declined");
  assert.equal((await db.ref(`activePlayInvites/${sender.uid}`).get()).exists(), false);
  assert.equal((await db.ref(`activePlayInvites/${target.uid}`).get()).exists(), false);

  const expiredInvite = await createPlayInvitation(sender.request({ ...payload, operationId: randomUUID() }));
  const expiredAt = Date.now() - 1;
  await db.ref(`playInvites/${expiredInvite.inviteId}`).update({
    createdAt: expiredAt - 10 * 60 * 1000,
    expiresAt: expiredAt
  });
  await assert.rejects(
    acceptPlayInvitation(target.request({ inviteId: expiredInvite.inviteId, operationId: randomUUID() })),
    /expired/i
  );
  assert.equal((await db.ref(`playInvites/${expiredInvite.inviteId}/status`).get()).val(), "expired");
  assert.equal((await db.ref(`playInviteAccounts/${target.uid}/${expiredInvite.inviteId}`).get()).exists(), false);

  const wrongRecipientInvite = await createPlayInvitation(sender.request({ ...payload, operationId: randomUUID() }));
  await assert.rejects(
    acceptPlayInvitation(another.request({ inviteId: wrongRecipientInvite.inviteId, operationId: randomUUID() })),
    /not sent to this account/i
  );
  await cancelPlayInvitation(sender.request({ inviteId: wrongRecipientInvite.inviteId, operationId: randomUUID() }));
});
