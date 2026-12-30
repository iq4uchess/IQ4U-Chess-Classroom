import { db, sha256, RETENTION_MS } from "./shared.js";
import { acquireChallengeGate, releaseChallengeGate, verifyChallengeGate } from "./managementWriterGates.js";
import { eligibleAtFromVerifiedTimestamp, expiryQueueKey, lifecycleGenerationFor, RETENTION_DELETE_ENABLED,
  refreshRoomActivityExpiryQueue, roomLifecycleActivityAt, roomLifecycleExpiryAt } from "./rtdbRetention.js";
import { isBoundedBoardAnnotation, isBoundedChallenge, isBoundedPlayInvitation, isBoundedSavedPlayGame, isBoundedTacticsReview, isShellSavedRecord } from "./retentionSchemas.js";
import { authoritativeSavedCompletionAt, computeRecordHash, countRoomLegalPlies, LEFT_RETENTION_MIN_PLIES,
  retentionRecordByteLength } from "./retentionLifecycle.js";
import { withLocalGameMutationLock } from "./localGameMutationLock.js";

const CLOSED_INVITES = new Set(["accepted", "cancelled", "declined", "expired"]);
const MAX_INVITE_BYTES = 16 * 1024;
const MAX_CHALLENGE_BYTES = 8 * 1024;
const MAX_ANNOTATION_BYTES = 16 * 1024;

function bytes(value) { return Buffer.byteLength(JSON.stringify(value), "utf8"); }

function verifiedTimestampValue(value) {
  const timestamp = Number(value);
  return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : 0;
}

function validTimestamp(value) {
  const timestamp = Number(value);
  return Number.isSafeInteger(timestamp) && timestamp > 0 ? timestamp : null;
}

function savedGameRetentionAt(record, now = Date.now()) {
  return authoritativeSavedCompletionAt(record, now) || null;
}

function freshPresenceValue(presence, now) {
  const connectionFresh = Object.values(presence?.connections || {}).some((connection) => {
    const lastActive = validTimestamp(connection?.lastActive ?? connection?.lastActiveAt);
    return connection?.online !== false && lastActive !== null
      && lastActive <= now && now - lastActive <= 90_000;
  });
  if (connectionFresh) return true;
  const own = validTimestamp(presence?.lastActive ?? presence?.lastActiveAt);
  return presence?.online === true && own !== null && own <= now && now - own <= 90_000;
}

function cleanupGeneration(category, identity, record, allowLegacyRecord) {
  const current = lifecycleGenerationFor(category, identity, record);
  if (current) return current;
  return allowLegacyRecord && record && typeof record === "object" ? `legacy:${sha256(record)}` : null;
}

async function localGameLastActivityAt(database, path) {
  // Local-game session callables overwrite this field with server time for
  // each genuine save/claim. Other timestamps are client supplied and ignored.
  const snapshot = await database.ref(`${path}/meta/lastActivityAt`).get();
  return validTimestamp(snapshot.val()) || 0;
}

async function verifiedRoomRetentionTimestamp(database, roomId) {
  if (!roomId) return null;
  const root = `rooms/${roomId}`;
  const [status, pending, markerSnapshot] = await Promise.all([
    database.ref(`${root}/status`).get(), database.ref(`${root}/pendingEvent`).get(),
    database.ref(`retentionFences/roomHistory/${roomId}`).get()
  ]);
  const marker = markerSnapshot.val();
  if (pending.exists() || !marker || marker.schemaVersion !== 1 || marker.roomId !== roomId
    || !["cancelled", "expired", "rejected", "ended"].includes(marker.status)
    || !Number.isSafeInteger(Number(marker.retiredAt)) || Number(marker.retiredAt) <= 0
    || typeof marker.retentionGeneration !== "string") return null;
  if (!status.exists()) {
    // The room itself was already deleted by retention; the verified fence
    // is the surviving proof of retirement. Without this, annotations whose
    // roomHistory entry processed first could never be deleted.
    return Number(marker.retiredAt);
  }
  if (status.val() !== marker.status) return null;
  if (marker.status === "ended") {
    const [endedAt, lockGeneration] = await Promise.all([
      database.ref(`${root}/meta/retentionEndedAt`).get(),
      database.ref(`${root}/meta/retentionLockGeneration`).get()
    ]);
    if (Number(endedAt.val()) !== Number(marker.retiredAt)
      || (lockGeneration.exists() && lockGeneration.val() !== marker.retentionGeneration)) return null;
  }
  // An ended room can be rematched under the same room ID, so it is not a
  // permanent closure for retention purposes.
  return Number(marker.retiredAt);
}

async function verifiedInvitationRoomCreated(database, roomId, expectedIdentity, targetUid = null, acceptedAt = null) {
  if (!roomId) return false;
  const room = (await database.ref(`rooms/${roomId}`).get()).val();
  if (!room) {
    // Room already deleted by retention: a fence retiring at/after the
    // acceptance proves the linked room existed past the acceptance.
    const fence = (await database.ref(`retentionFences/roomHistory/${roomId}`).get()).val();
    const accepted = Number(acceptedAt);
    return Boolean(fence?.schemaVersion === 1 && fence.roomId === roomId
      && Number.isSafeInteger(Number(fence.retiredAt)) && Number(fence.retiredAt) > 0
      && Number.isSafeInteger(accepted) && accepted > 0 && Number(fence.retiredAt) >= accepted);
  }
  if (room.pendingEvent || room.meta?.inviteId !== expectedIdentity) return false;
  if (!["active", "ended", "cancelled", "expired", "rejected"].includes(room.status)) return false;
  // The inviteId link proves creation. Participant membership is only
  // required while the room is live; terminal rooms may have pruned their
  // participant list, and the invitation is no longer needed either way.
  if (room.status === "active" && targetUid && !Object.hasOwn(room.participants || {}, targetUid)) return false;
  return true;
}

export async function permanentlyDeleteClosedInvitation({ database = db(), inviteId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, allowLegacyRecord = false, expectedGeneration = null, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof inviteId !== "string" || !/^i_[A-Za-z0-9_-]{20,64}$/.test(inviteId)) return { deleted: false, reason: "invalid-id" };
  const finalizerRef = database.ref(`playInvitationClaims/${inviteId}`);
  const token = `retention_${now}_${Math.random().toString(36).slice(2)}`;
  const claim = await finalizerRef.transaction((current) => {
    if (current && Number(current.expiresAt || 0) > now) return;
    return { operationId: "retention", token, expiresAt: now + 5 * 60 * 1000 };
  }, undefined, false);
  if (!claim.committed) return { deleted: false, reason: "invitation-writer-active" };
  try {
  const inviteRef = database.ref(`playInvites/${inviteId}`);
  let invite = (await inviteRef.get()).val();
  if (!invite || invite.inviteId !== inviteId
    || (Number(invite.retentionSchemaVersion) !== 1 && !(allowLegacyRecord && invite.retentionSchemaVersion === undefined))
    || (invite.retentionBytes !== undefined && (!Number.isSafeInteger(Number(invite.retentionBytes)) || Number(invite.retentionBytes) > 4 * 1024))
    || !isBoundedPlayInvitation(invite, inviteId)) return { deleted: false, reason: "not-closed-or-unbounded" };
  const initialGeneration = cleanupGeneration("playInvites", inviteId, invite, allowLegacyRecord);
  if (!initialGeneration || (expectedGeneration && initialGeneration !== expectedGeneration)) return { deleted: false, reason: "generation-mismatch" };
  if (invite.status === "pending") {
    if (Number(invite.expiresAt) > now) return { deleted: false, reason: "pending-or-not-expired" };
    const transition = await inviteRef.transaction((current) => {
      if (current == null) return null;
      if (!current || current.status !== "pending" || Number(current.expiresAt) > now
        || cleanupGeneration("playInvites", inviteId, current, allowLegacyRecord) !== initialGeneration) return;
      const next = { ...current, status: "expired", expiredAt: Number(current.expiresAt) };
      next.retentionBytes = bytes(next);
      return next;
    }, undefined, false);
    if (!transition.committed) return { deleted: false, reason: "invite-expiry-transition-conflict" };
    invite = transition.snapshot.val();
  }
  if (!CLOSED_INVITES.has(invite.status) || !isBoundedPlayInvitation(invite, inviteId)) return { deleted: false, reason: "not-closed-or-unbounded" };
  let terminalAt = Number(invite[`${invite.status}At`]);
  if (invite.status === "accepted") {
    if (!await verifiedInvitationRoomCreated(database, invite.roomId, inviteId, invite.targetUid, invite.acceptedAt)) {
      return { deleted: false, reason: "room-not-created-or-unverified" };
    }
    terminalAt = Number(invite.acceptedAt);
  }
  const eligibleAt = Number.isSafeInteger(terminalAt) && terminalAt > 0 ? terminalAt : null;
  if (!eligibleAt || (manualCutoff ? eligibleAt > manualCutoff : eligibleAt > now) || bytes(invite) > MAX_INVITE_BYTES) return { deleted: false, reason: "unverified-or-unbounded" };
  const fenceRef = database.ref(`retentionFences/playInvites/${inviteId}`);
  const sourceHash = sha256(invite);
  const fence = await fenceRef.transaction((current) => {
    if (current && current.sourceHash !== sourceHash) return;
    return current || { sourceHash, fencedAt: now, status: "permanent" };
  }, undefined, false);
  if (!fence.committed && fence.snapshot.val()?.sourceHash !== sourceHash) return { deleted: false, reason: "fence-conflict" };
  const deletion = await inviteRef.transaction((current) => {
    if (current == null) return null;
    if (!current || cleanupGeneration("playInvites", inviteId, current, allowLegacyRecord) !== initialGeneration
      || sha256(current) !== sourceHash || !CLOSED_INVITES.has(current.status)
      || Number(current[`${current.status}At`]) > now) return;
    return null;
  }, undefined, false);
  if (!deletion.committed) return { deleted: false, reason: "source-changed-at-delete" };
  const queueKey = expiryQueueKey("playInvites", inviteId, initialGeneration);
  const updates = {
    [`managementDirectory/playInvites/${inviteId}`]: null,
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {}),
    [`playInviteAccounts/${invite.senderUid}/${inviteId}`]: null,
    [`playInviteAccounts/${invite.targetUid}/${inviteId}`]: null
  };
  await database.ref("/").update(updates);
  for (const uid of [invite.senderUid, invite.targetUid]) {
    await database.ref(`activePlayInvites/${uid}`).transaction((current) => current?.inviteId === inviteId ? null : current, undefined, false);
    await database.ref(`userRooms/${uid}`).transaction((current) => current?.inviteId === inviteId
      && current?.roomId !== invite.roomId ? null : current, undefined, false);
  }
  return { deleted: !(await inviteRef.get()).exists(), reason: "closed-invitation" };
  } finally {
    await finalizerRef.transaction((current) => current?.token === token ? null : current, undefined, false);
  }
}

export async function permanentlyDeleteClosedChallenge({ database = db(), targetUid, fromUid, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, allowLegacyRecord = false, expectedGeneration = null, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const gate = await acquireChallengeGate(targetUid, fromUid, undefined, database, { waitForReleaseMs: 2_500 });
  try {
    await verifyChallengeGate(gate);
  const ref = database.ref(`challenges/${targetUid}/${fromUid}`);
  let challenge = (await ref.get()).val();
  if (!challenge) {
    return { deleted: true, alreadyAbsent: true, reason: "challenge-already-absent" };
  }
  if (challenge.from !== fromUid
    || (Number(challenge.retentionSchemaVersion) !== 1 && !(allowLegacyRecord && challenge.retentionSchemaVersion === undefined))
    || (challenge.retentionBytes !== undefined && (!Number.isSafeInteger(Number(challenge.retentionBytes)) || Number(challenge.retentionBytes) > MAX_CHALLENGE_BYTES))
    || bytes(challenge) > MAX_CHALLENGE_BYTES
    || !isBoundedChallenge(challenge, fromUid)) return { deleted: false, reason: "not-terminal-or-unbounded" };
  const initialGeneration = cleanupGeneration("challenges", fromUid, challenge, allowLegacyRecord);
  if (!initialGeneration || (expectedGeneration && initialGeneration !== expectedGeneration)) return { deleted: false, reason: "generation-mismatch" };
  if (challenge.status === "pending") {
    if (Number(challenge.expiresAt) > now) return { deleted: false, reason: "pending-or-not-expired" };
    const transition = await ref.transaction((current) => {
      if (current == null) return null;
      if (!current || current.status !== "pending" || Number(current.expiresAt) > now
        || cleanupGeneration("challenges", fromUid, current, allowLegacyRecord) !== initialGeneration) return;
      const next = { ...current, status: "expired", expiredAt: Number(current.expiresAt) };
      next.retentionBytes = bytes(next);
      return next;
    }, undefined, false);
    if (!transition.committed) return { deleted: false, reason: "challenge-expiry-transition-conflict" };
    challenge = transition.snapshot.val();
  }
  const terminal = new Set(["accepted", "cancelled", "declined", "expired", "rejected"]);
  if (!terminal.has(challenge.status) || !isBoundedChallenge(challenge, fromUid)) return { deleted: false, reason: "not-terminal-or-unbounded" };
  const closedAt = Number(challenge[`${challenge.status}At`]);
  const eligibleAt = Number.isSafeInteger(closedAt) && closedAt > 0 ? closedAt : null;
  if (!eligibleAt || (manualCutoff ? eligibleAt > manualCutoff : eligibleAt > now) || bytes(challenge) > MAX_CHALLENGE_BYTES) return { deleted: false, reason: "unverified-or-unbounded" };
  if (challenge.roomId && challenge.status === "accepted") {
    const room = (await database.ref(`rooms/${challenge.roomId}`).get()).val();
    if (!room) {
      const fence = (await database.ref(`retentionFences/roomHistory/${challenge.roomId}`).get()).val();
      const acceptedAt = Number(challenge.acceptedAt);
      const verifiedByFence = Boolean(fence?.schemaVersion === 1 && fence.roomId === challenge.roomId
        && Number.isSafeInteger(Number(fence.retiredAt)) && Number(fence.retiredAt) > 0
        && Number.isSafeInteger(acceptedAt) && acceptedAt > 0 && Number(fence.retiredAt) >= acceptedAt);
      if (!verifiedByFence) return { deleted: false, reason: "room-not-created-or-unverified" };
    } else {
      const matchesChallengeParticipants = room.meta?.challengeFromUid === fromUid && room.meta?.challengeTargetUid === targetUid;
      const matchesCreatorAndTarget = room.meta?.createdBy === fromUid
        && (room.meta?.challengeTargetUid === targetUid || Boolean(room.participants?.[targetUid]));
      if (room.pendingEvent || !(matchesChallengeParticipants || matchesCreatorAndTarget)
        || !["active", "ended", "cancelled", "expired", "rejected"].includes(room.status)) {
        return { deleted: false, reason: "room-not-created-or-unverified" };
      }
    }
  }
  const fenceRef = database.ref(`retentionFences/challenges/${targetUid}/${fromUid}`);
  const sourceHash = sha256(challenge);
  const fence = await fenceRef.transaction((current) => {
    if (current && Number(current.generation || 0) > Number(challenge.generation || 0)) return;
    if (current && Number(current.generation || 0) === Number(challenge.generation || 0)
      && current.sourceHash && current.sourceHash !== sourceHash) return;
    return { generation: Number(challenge.generation || 0), sourceHash, deletedAt: now };
  }, undefined, false);
  const claimed = fence.snapshot.val();
  if (!claimed || claimed.sourceHash !== sourceHash) return { deleted: false, reason: "fence-conflict" };
  await verifyChallengeGate(gate);
  const latest = (await ref.get()).val();
  if (!latest || latest.generation !== challenge.generation || sha256(latest) !== sourceHash) return { deleted: false, reason: "source-changed" };
  const deletion = await ref.transaction((current) => {
    if (current == null) return null;
    if (!current || cleanupGeneration("challenges", fromUid, current, allowLegacyRecord) !== initialGeneration
      || sha256(current) !== sourceHash || !terminal.has(current.status)
      || Number(current[`${current.status}At`]) > now) return;
    return null;
  }, undefined, false);
  if (!deletion.committed) return { deleted: false, reason: "source-changed-at-delete" };
  const queueKey = expiryQueueKey("challenges", fromUid, initialGeneration, targetUid);
  await database.ref("/").update({
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {})
  });
  if (challenge.roomId && challenge.status !== "accepted") {
    await Promise.all([targetUid, fromUid].map((uid) => database.ref(`userRooms/${uid}`).transaction(
      (current) => current?.roomId === challenge.roomId ? null : current, undefined, false
    )));
  }
  return { deleted: true, reason: "closed-challenge" };
  } finally {
    await releaseChallengeGate(gate);
  }
}

export async function permanentlyDeleteClosedRoomAnnotation({ database = db(), roomId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const gate = await acquireRetentionGate(database, `managementGates/boardAnnotations/room/${roomId}`, now);
  if (!gate) return { deleted: false, reason: "writer-active" };
  try {
  const ref = database.ref(`boardAnnotations/rooms/${roomId}`);
  const annotation = (await ref.get()).val();
  const generation = lifecycleGenerationFor("roomAnnotations", roomId, annotation);
  const queueKey = generation ? expiryQueueKey("roomAnnotations", roomId, generation) : null;
  if (!annotation) {
    await database.ref("/").update({
      [`managementDirectory/boardAnnotations/room_${roomId}`]: null,
      ...(expectedGeneration ? { [`expiryQueue/${expiryQueueKey("roomAnnotations", roomId, expectedGeneration)}`]: null } : {})
    });
    return { deleted: true, reason: "annotation-already-absent" };
  }
  if (!generation || (expectedGeneration && generation !== expectedGeneration)) return { deleted: false, reason: "generation-mismatch" };
  const updatedAt = Number(annotation?.updatedAt);
  if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || updatedAt > now
    || !isBoundedBoardAnnotation(annotation, "room", roomId) || bytes(annotation) > MAX_ANNOTATION_BYTES) return { deleted: false, reason: "unverified-or-unbounded" };
  const roomClosedAt = await verifiedRoomRetentionTimestamp(database, roomId);
    if (!roomClosedAt || (manualCutoff ? Math.max(roomClosedAt, updatedAt) > manualCutoff : Math.max(roomClosedAt, updatedAt) > now)) {
    return { deleted: false, reason: "room-still-live-or-unverified" };
  }
  const sourceHash = sha256(annotation);
  const fenceRef = database.ref(`retentionFences/boardAnnotations/rooms/${roomId}`);
  const fence = await fenceRef.transaction((current) => current || { sourceHash, deletedAt: now, status: "permanent" }, undefined, false);
  if (fence.snapshot.val()?.sourceHash !== sourceHash) return { deleted: false, reason: "fence-conflict" };
  const deletion = await ref.transaction((current) => {
    if (current == null) return null;
    if (!current || sha256(current) !== sourceHash
      || lifecycleGenerationFor("roomAnnotations", roomId, current) !== generation
      || !isBoundedBoardAnnotation(current, "room", roomId)
      || Number(current.updatedAt) > now) return;
    return null;
  }, undefined, false);
  if (!deletion.committed) return { deleted: false, reason: "source-changed-at-delete" };
  await database.ref("/").update({
    [`managementDirectory/boardAnnotations/room_${roomId}`]: null,
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {})
  });
  return { deleted: true, reason: "closed-room-annotation" };
  } finally {
    await releaseRetentionGate(gate);
  }
}

export async function permanentlyDeleteInactiveStudentAnnotation({ database = db(), uid, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const gate = await acquireRetentionGate(database, `managementGates/boardAnnotations/student/${uid}`, now);
  if (!gate) return { deleted: false, reason: "writer-active" };
  try {
    const path = `boardAnnotations/students/${uid}`;
    const ref = database.ref(path);
    const annotation = (await ref.get()).val();
    const directoryPath = `managementDirectory/boardAnnotations/student_${uid}`;
    const generation = lifecycleGenerationFor("studentAnnotations", uid, annotation);
    const queueKey = generation ? expiryQueueKey("studentAnnotations", uid, generation, uid) : null;
    if (!annotation) {
      const missingQueueKey = expectedGeneration ? expiryQueueKey("studentAnnotations", uid, expectedGeneration, uid) : null;
      await database.ref("/").update({ [directoryPath]: null,
        ...(missingQueueKey ? { [`expiryQueue/${missingQueueKey}`]: null } : {}) });
      return { deleted: true, reason: "student-annotation-already-absent" };
    }
    if (!generation || (expectedGeneration && generation !== expectedGeneration)) return { deleted: false, reason: "generation-mismatch" };
    const updatedAt = Number(annotation.updatedAt);
    if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || (manualCutoff ? updatedAt > manualCutoff : eligibleAtFromVerifiedTimestamp(updatedAt) > now)
      || !isBoundedBoardAnnotation(annotation, "student", uid) || bytes(annotation) > MAX_ANNOTATION_BYTES) {
      return { deleted: false, reason: "unverified-or-not-inactive" };
    }
    const sourceHash = sha256(annotation);
    const fenceRef = database.ref(`retentionFences/boardAnnotations/students/${uid}`);
    const fence = await fenceRef.transaction((current) => {
      if (!current) return { sourceHash, deletedAt: now, status: "permanent", generation: 1 };
      if (current.status === "reopened") return {
        ...current, sourceHash, deletedAt: now, status: "permanent", generation: Number(current.generation || 0) + 1
      };
      if (["permanent", "deleted"].includes(current.status) && current.sourceHash === sourceHash) return current;
      return;
    }, undefined, false);
    if (!fence.snapshot.exists() || fence.snapshot.val()?.sourceHash !== sourceHash
      || !["permanent", "deleted"].includes(fence.snapshot.val()?.status)) return { deleted: false, reason: "fence-conflict" };
    const deletion = await ref.transaction((current) => {
      if (current == null) return null;
      if (!current || sha256(current) !== sourceHash
        || lifecycleGenerationFor("studentAnnotations", uid, current) !== generation
        || !isBoundedBoardAnnotation(current, "student", uid)
        || eligibleAtFromVerifiedTimestamp(current.updatedAt) > now) return;
      return null;
    }, undefined, false);
    if (!deletion.committed) return { deleted: false, reason: "source-changed-at-delete" };
    await database.ref("/").update({ [directoryPath]: null,
      ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {}) });
    return { deleted: !(await ref.get()).exists(), reason: "inactive-student-annotation" };
  } finally {
    await releaseRetentionGate(gate);
  }
}

async function acquireRetentionGate(database, path, now) {
  const gateRef = database.ref(path);
  const owner = `retention_${now}_${Math.random().toString(36).slice(2)}`;
  const tx = await gateRef.transaction((current) => {
    if (current?.expiresAt > now) return;
    return { owner, generation: Number(current?.generation || 0) + 1, expiresAt: now + 5 * 60 * 1000 };
  }, undefined, false);
  return tx.committed ? { ref: gateRef, owner, generation: tx.snapshot.val().generation } : null;
}

async function releaseRetentionGate(gate) {
  await gate.ref.transaction((current) => current?.owner === gate.owner && current?.generation === gate.generation ? null : current, undefined, false);
}

async function permanentlyDeleteAbandonedSavedGame({ database, uid, gameId, now, deleteEnabled, expectedGeneration, deadlineAt, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const ref = database.ref(path);
  const source = (await ref.get()).val();
  if (!source) {
    const staleQueueKey = expectedGeneration ? expiryQueueKey("savedPlayGames", gameId, expectedGeneration, uid) : null;
    await database.ref("/").update({
      [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
      [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
      ...(staleQueueKey ? { [`expiryQueue/${staleQueueKey}`]: null } : {})
    });
    return { deleted: true, alreadyAbsent: true, reason: "saved-game-already-absent" };
  }
  if (isShellSavedRecord(source)) {
    const shellMigrationAt = source.retentionMigrationVersion === 1 ? validTimestamp(source.retentionMigrationAt) : null;
    const shellLifecycleAt = validTimestamp(source.retentionLifecycleAt);
    const shellStartedAt = validTimestamp(source.startedAt);
    const shellBoundAt = shellMigrationAt || (!shellLifecycleAt ? shellStartedAt : null);
    if (source.gameId !== gameId || ![1, 2].includes(source.retentionSchemaVersion)
      || !shellBoundAt || (shellLifecycleAt && shellLifecycleAt !== shellBoundAt)
      || retentionRecordByteLength(source) > 400 * 1024
      || (source.retentionBytes !== undefined && (!Number.isSafeInteger(source.retentionBytes) || source.retentionBytes <= 0 || source.retentionBytes > 400 * 1024))) {
      return { deleted: false, reason: "unverified-or-unbounded" };
    }
    const shellGeneration = shellMigrationAt ? `${gameId}:migration:${shellMigrationAt}` : `${gameId}:started:${shellStartedAt}`;
    if (expectedGeneration && shellGeneration !== expectedGeneration) {
      return { deleted: false, reason: "generation-mismatch" };
    }
    if (!eligibleAtFromVerifiedTimestamp(shellBoundAt) || (manualCutoff ? shellBoundAt > manualCutoff : eligibleAtFromVerifiedTimestamp(shellBoundAt) > now)) {
      return { deleted: false, reason: "not-eligible" };
    }
    const shellPresence = (await database.ref(`presence/${uid}`).get()).val();
    if (freshPresenceValue(shellPresence, now)) return { deleted: false, reason: "active-presence-present" };
    const shellSnapshot = (await database.ref(`liveBoards/${uid}/savedPlay`).get()).val();
    if (shellSnapshot?.gameId === gameId) {
      return { deleted: false, reason: "matching-savedPlay-snapshot-present" };
    }
    const shellHash = sha256(source);
    const shellFenceRef = database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`);
    const shellFence = await shellFenceRef.transaction((current) => {
      if (current?.status === "deleted") return current;
      if (current && (current.generation !== shellGeneration || current.status !== "permanent")) return;
      return current || { completedAt: shellBoundAt, generation: shellGeneration, fencedAt: now, status: "permanent" };
    }, undefined, false);
    if (!shellFence.snapshot.exists()) return { deleted: false, reason: "fence-conflict" };
    if (Date.now() >= deadlineAt) {
      if (!shellFence.snapshot.val()?.deletedAt) await shellFenceRef.remove();
      return { deleted: false, reason: "execution-budget" };
    }
    let shellChanged = false;
    const shellDeletion = await ref.transaction((current) => {
      shellChanged = false;
      if (current == null) return null;
      if (retentionRecordByteLength(current) > 400 * 1024 || sha256(current) !== shellHash || !isShellSavedRecord(current)
        || current.gameId !== gameId || ![1, 2].includes(current.retentionSchemaVersion)
        || (current.retentionMigrationVersion === 1 ? validTimestamp(current.retentionMigrationAt) : validTimestamp(current.startedAt)) !== shellBoundAt) {
        shellChanged = true;
        return;
      }
      return null;
    }, undefined, false);
    if (!shellDeletion.committed) {
      if (!shellFence.snapshot.val()?.deletedAt) await shellFenceRef.remove();
      return { deleted: false, reason: shellChanged ? "source-changed-at-delete" : "delete-conflict" };
    }
    await shellFenceRef.update({ deletedAt: now, status: "deleted" });
    const shellQueueKey = expiryQueueKey("savedPlayGames", gameId, shellGeneration, uid);
    await database.ref("/").update({
      [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
      [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
      ...(shellQueueKey ? { [`expiryQueue/${shellQueueKey}`]: null } : {})
    });
    return { deleted: true, reason: "abandoned-saved-shell" };
  }
  const migrationAt = source.retentionMigrationVersion === 1 ? validTimestamp(source.retentionMigrationAt) : null;
  const lifecycleAt = validTimestamp(source.retentionLifecycleAt);
  const leftAt = validTimestamp(source.leftAt);
  const startedAt = validTimestamp(source.startedAt);
  const isCompactLeft = source.retentionSchemaVersion === 2 && source.status === "left" && source.finished === false && lifecycleAt !== null;
  if (isCompactLeft) {
    if (source.retentionHash && computeRecordHash(source) !== source.retentionHash) {
      return { deleted: false, reason: "unverified-or-unbounded" };
    }
  }
  const boundAt = isCompactLeft ? lifecycleAt : (migrationAt || (!lifecycleAt ? startedAt : null));
  if (!["active", "left"].includes(source.status) || source.finished !== false
    || ![1, 2].includes(source.retentionSchemaVersion) || !boundAt
    || (!isCompactLeft && (migrationAt ? (lifecycleAt && lifecycleAt !== migrationAt) : lifecycleAt))
    || (source.retentionBytes !== undefined && (!Number.isSafeInteger(source.retentionBytes) || source.retentionBytes <= 0 || source.retentionBytes > 400 * 1024))
    || retentionRecordByteLength(source) > 400 * 1024 || !isBoundedSavedPlayGame(source, gameId)
    || (migrationAt && Number(source.updatedAt || 0) > migrationAt)) {
    return { deleted: false, reason: "unverified-or-unbounded" };
  }
  const initialGeneration = lifecycleGenerationFor("savedPlayGames", gameId, source);
  if (!initialGeneration || (expectedGeneration && initialGeneration !== expectedGeneration)) {
    return { deleted: false, reason: "generation-mismatch" };
  }
  const activityAt = isCompactLeft
    ? (leftAt || lifecycleAt)
    : migrationAt
      ? (validTimestamp(source.updatedAt) || migrationAt)
      : (validTimestamp(source.updatedAt) && Number(source.updatedAt) >= boundAt ? Number(source.updatedAt) : boundAt);
  const dueAt = validTimestamp(source.expiresAt) || eligibleAtFromVerifiedTimestamp(activityAt);
  if (!dueAt || (manualCutoff ? activityAt > manualCutoff : dueAt > now)) {
    return { deleted: false, reason: "not-eligible" };
  }
  const presence = (await database.ref(`presence/${uid}`).get()).val();
  if (!isCompactLeft && freshPresenceValue(presence, now)) return { deleted: false, reason: "active-presence-present" };
  const initialSourceHash = sha256(source);
  const sourceUpdatedAt = verifiedTimestampValue(source.updatedAt);
  const snapshotPath = `liveBoards/${uid}/savedPlay`;
  const snapshot = (await database.ref(snapshotPath).get()).val();
  const snapshotMatches = snapshot?.gameId === gameId;
  let initialSnapshotHash = null;
  let snapshotUpdatedAt = 0;
  if (snapshotMatches) {
    const snapMigrationAt = snapshot.retentionMigrationVersion === 1
      ? validTimestamp(snapshot.retentionMigrationAt) : null;
    const snapStartedAt = validTimestamp(snapshot.startedAt);
    const snapUpdated = validTimestamp(snapshot.updatedAt) || snapStartedAt || snapMigrationAt;
    if ((migrationAt && Number(snapshot.updatedAt || 0) > migrationAt)
      || (!isCompactLeft && (migrationAt ? snapMigrationAt !== migrationAt : snapStartedAt !== boundAt))
      || (snapshot.retentionBytes !== undefined && (!Number.isSafeInteger(snapshot.retentionBytes) || snapshot.retentionBytes > 400 * 1024))
      || !isBoundedSavedPlayGame(snapshot, gameId)
      || (!eligibleAtFromVerifiedTimestamp(snapUpdated) || eligibleAtFromVerifiedTimestamp(snapUpdated) > now)) {
      return { deleted: false, reason: "matching-savedPlay-snapshot-lifecycle-unverified" };
    }
    snapshotUpdatedAt = verifiedTimestampValue(snapshot.updatedAt);
    initialSnapshotHash = sha256(snapshot);
  }
  const fenceRef = database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`);
  const fence = await fenceRef.transaction((current) => {
    if (current?.status === "deleted") return current;
    if (current && (current.generation !== initialGeneration || current.status !== "permanent")) return;
    return current || { completedAt: boundAt, generation: initialGeneration, fencedAt: now, status: "permanent" };
  }, undefined, false);
  if (!fence.snapshot.exists()) return { deleted: false, reason: "fence-conflict" };
  if (Date.now() >= deadlineAt) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: "execution-budget" };
  }
  let changedAtDelete = false;
  const deletion = await ref.transaction((current) => {
    changedAtDelete = false;
    if (current == null) return null;
    const currentMigrationAt = current.retentionMigrationVersion === 1
      ? validTimestamp(current.retentionMigrationAt) : null;
    const currentLifecycleAt = validTimestamp(current.retentionLifecycleAt);
    const currentBoundAt = current.retentionSchemaVersion === 2 ? currentLifecycleAt : (currentMigrationAt || validTimestamp(current.startedAt));
    if (bytes(current) > 400 * 1024 || sha256(current) !== initialSourceHash
      || current.gameId !== gameId || !["active", "left"].includes(current.status) || current.finished !== false
      || ![1, 2].includes(current.retentionSchemaVersion)
      || currentBoundAt !== boundAt || (current.retentionSchemaVersion !== 2 && currentLifecycleAt && currentLifecycleAt !== boundAt)
      || verifiedTimestampValue(current.updatedAt) !== sourceUpdatedAt
      || lifecycleGenerationFor("savedPlayGames", gameId, current) !== initialGeneration) {
      changedAtDelete = true;
      return;
    }
    return null;
  }, undefined, false);
  if (!deletion.committed) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: changedAtDelete ? "source-changed-at-delete" : "delete-conflict" };
  }
  await fenceRef.update({ deletedAt: now, status: "deleted" });
  const queueKey = expiryQueueKey("savedPlayGames", gameId, initialGeneration, uid);
  await database.ref("/").update({
    [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
    [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {})
  });
  if (snapshotMatches) {
    await database.ref(snapshotPath).transaction((current) => {
      if (current == null) return null;
      if (bytes(current) > 400 * 1024 || current.gameId !== gameId
        || sha256(current) !== initialSnapshotHash
        || !["active", "left"].includes(current.status) || current.finished !== false
        || verifiedTimestampValue(current.updatedAt) !== snapshotUpdatedAt) return;
      return null;
    }, undefined, false);
  }
  return { deleted: true, reason: isCompactLeft ? "expired-left-saved-game" : "abandoned-saved-game" };
}

export async function permanentlyDeleteSavedGame({ database = db(), uid, gameId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, allowLegacyRecord = false, expectedGeneration = null, deadlineAt = Number.POSITIVE_INFINITY, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
  const ref = database.ref(path);
  const [status, finished, schema, size, lifecycleAtSnap, migrationAtSnap, migrationVersionSnap, startedAtSnap] = await Promise.all([
    database.ref(`${path}/status`).get(), database.ref(`${path}/finished`).get(),
    database.ref(`${path}/retentionSchemaVersion`).get(), database.ref(`${path}/retentionBytes`).get(),
    database.ref(`${path}/retentionLifecycleAt`).get(), database.ref(`${path}/retentionMigrationAt`).get(),
    database.ref(`${path}/retentionMigrationVersion`).get(), database.ref(`${path}/startedAt`).get()
  ]);
  if (!status.exists()) {
    const existing = (await ref.get()).val();
    if (!existing) {
      const staleQueueKey = expectedGeneration ? expiryQueueKey("savedPlayGames", gameId, expectedGeneration, uid) : null;
      await database.ref("/").update({
        [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
        [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
        ...(staleQueueKey ? { [`expiryQueue/${staleQueueKey}`]: null } : {})
      });
      return { deleted: true, alreadyAbsent: true, reason: "saved-game-already-absent" };
    }
    return permanentlyDeleteAbandonedSavedGame({ database, uid, gameId, now, deleteEnabled, expectedGeneration, deadlineAt });
  }
  if (["active", "left"].includes(status.val()) && finished.val() === false) {
    return permanentlyDeleteAbandonedSavedGame({ database, uid, gameId, now, deleteEnabled, expectedGeneration, deadlineAt });
  }
  if (!status.exists() || status.val() !== "finished" || finished.val() !== true
    || ![1, 2].includes(schema.val())
    || (size.exists() && (!Number.isSafeInteger(size.val()) || size.val() <= 0 || size.val() > 400 * 1024))) {
    return { deleted: false, reason: "unverified-or-unbounded" };
  }
  const initialSource = (await ref.get()).val();
  if (!initialSource || retentionRecordByteLength(initialSource) > 400 * 1024
    || !isBoundedSavedPlayGame(initialSource, gameId)
    || (initialSource.retentionSchemaVersion === 2 && initialSource.retentionHash && computeRecordHash(initialSource) !== initialSource.retentionHash)) {
    return { deleted: false, reason: "unverified-or-unbounded" };
  }
  const initialSourceHash = sha256(initialSource);
  const sourceUpdatedAt = Number((await database.ref(`${path}/updatedAt`).get()).val());
  const completedAtFieldSnap = await database.ref(`${path}/completedAt`).get();
  const completedAtField = Number.isSafeInteger(completedAtFieldSnap.val()) ? completedAtFieldSnap.val() : null;
  const migrationAt = migrationVersionSnap.val() === 1 && Number.isSafeInteger(migrationAtSnap.val()) ? migrationAtSnap.val() : null;
  const lifecycleAt = Number.isSafeInteger(lifecycleAtSnap.val()) ? lifecycleAtSnap.val() : null;
  const completedAt = authoritativeSavedCompletionAt({
    retentionLifecycleAt: lifecycleAt,
    completedAt: completedAtField,
    retentionMigrationVersion: migrationVersionSnap.val(),
    retentionMigrationAt: migrationAt
  }, now) || null;
  const initialRecord = { gameId, status: status.val(), finished: finished.val(),
    ...(validTimestamp(lifecycleAtSnap.val()) ? { retentionLifecycleAt: lifecycleAtSnap.val() } : {}),
    ...(validTimestamp(startedAtSnap.val()) ? { startedAt: startedAtSnap.val() } : {}),
    ...(migrationAt ? { retentionMigrationAt: migrationAt, retentionMigrationVersion: 1 } : {}),
    retentionSchemaVersion: Number(schema.val()) };
  const initialGeneration = lifecycleGenerationFor("savedPlayGames", gameId, initialRecord);
  if (!completedAt || !initialGeneration || (expectedGeneration && initialGeneration !== expectedGeneration)) {
    return { deleted: false, reason: "completion-lifecycle-unverified" };
  }
  const dueAt = validTimestamp(initialSource.expiresAt) || eligibleAtFromVerifiedTimestamp(completedAt);
  if (!dueAt || (manualCutoff ? completedAt > manualCutoff : dueAt > now)) return { deleted: false, reason: "not-eligible" };

  const snapshotPath = `liveBoards/${uid}/savedPlay`;
  const [snapshotGameId, snapshotStatus, snapshotFinished, snapshotLifecycleAt, snapshotSchema, snapshotSize, snapshotUpdatedAt,
    snapshotMigrationAt, snapshotMigrationVersion] = await Promise.all([
    database.ref(`${snapshotPath}/gameId`).get(), database.ref(`${snapshotPath}/status`).get(),
    database.ref(`${snapshotPath}/finished`).get(), database.ref(`${snapshotPath}/retentionLifecycleAt`).get(),
    database.ref(`${snapshotPath}/retentionSchemaVersion`).get(), database.ref(`${snapshotPath}/retentionBytes`).get(),
    database.ref(`${snapshotPath}/updatedAt`).get(), database.ref(`${snapshotPath}/retentionMigrationAt`).get(),
    database.ref(`${snapshotPath}/retentionMigrationVersion`).get()
  ]);
  const snapshotMatches = snapshotGameId.val() === gameId;
  let snapshotVerifiedAt = 0;
  let initialSnapshotHash = null;
  if (snapshotMatches) {
    if (snapshotStatus.val() !== "finished" || snapshotFinished.val() !== true) {
      return { deleted: false, reason: "matching-savedPlay-snapshot-not-finished" };
    }
    const snapshotCompletedAtSnap = await database.ref(`${snapshotPath}/completedAt`).get();
    const snapshotCompletedAt = Number.isSafeInteger(snapshotCompletedAtSnap.val()) ? snapshotCompletedAtSnap.val() : null;
    const snapshotLifecycleAtVal = Number.isSafeInteger(snapshotLifecycleAt.val()) ? snapshotLifecycleAt.val() : null;
    const snapshotMigrationAtVal = snapshotMigrationVersion.val() === 1 && Number.isSafeInteger(snapshotMigrationAt.val()) ? snapshotMigrationAt.val() : null;
    snapshotVerifiedAt = authoritativeSavedCompletionAt({
      retentionLifecycleAt: snapshotLifecycleAtVal,
      completedAt: snapshotCompletedAt,
      retentionMigrationVersion: snapshotMigrationVersion.val(),
      retentionMigrationAt: snapshotMigrationAtVal
    }, now) || null;
    if (!eligibleAtFromVerifiedTimestamp(snapshotVerifiedAt) || eligibleAtFromVerifiedTimestamp(snapshotVerifiedAt) > now
      || ![1, 2].includes(snapshotSchema.val())
      || (snapshotSize.exists() && (!Number.isSafeInteger(snapshotSize.val()) || snapshotSize.val() <= 0 || snapshotSize.val() > 400 * 1024))) {
      return { deleted: false, reason: "matching-savedPlay-snapshot-lifecycle-unverified" };
    }
    const initialSnapshot = (await database.ref(snapshotPath).get()).val();
    if (!initialSnapshot || bytes(initialSnapshot) > 400 * 1024
      || !isBoundedSavedPlayGame(initialSnapshot, gameId)) {
      return { deleted: false, reason: "matching-savedPlay-snapshot-unbounded-or-unverified" };
    }
    initialSnapshotHash = sha256(initialSnapshot);
  }
  const verifiedAt = completedAt;
  const fenceRef = database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`);
  const fence = await fenceRef.transaction((current) => {
    if (current?.status === "deleted") return current;
    if (current && (current.generation !== initialGeneration || current.status !== "permanent")) return;
    return current || { completedAt, generation: initialGeneration, fencedAt: now, status: "permanent" };
  }, undefined, false);
  if (!fence.snapshot.exists()) return { deleted: false, reason: "fence-conflict" };
  if (snapshotMatches) {
    const latestSnapshotGameId = await database.ref(`${snapshotPath}/gameId`).get();
    const latestSnapshotStatus = await database.ref(`${snapshotPath}/status`).get();
    const latestSnapshotFinished = await database.ref(`${snapshotPath}/finished`).get();
    const latestSnapshotLifecycleAt = await database.ref(`${snapshotPath}/retentionLifecycleAt`).get();
    const latestSnapshotSchema = await database.ref(`${snapshotPath}/retentionSchemaVersion`).get();
    const latestSnapshotUpdatedAt = await database.ref(`${snapshotPath}/updatedAt`).get();
    const latestSnapshotCompletedAt = await database.ref(`${snapshotPath}/completedAt`).get();
    const latestSnapshotMigrationAt = await database.ref(`${snapshotPath}/retentionMigrationAt`).get();
    const latestSnapshotMigrationVersion = await database.ref(`${snapshotPath}/retentionMigrationVersion`).get();
    const latestSnapshotVerifiedAt = authoritativeSavedCompletionAt({
      retentionLifecycleAt: latestSnapshotLifecycleAt.val(),
      completedAt: latestSnapshotCompletedAt.val(),
      retentionMigrationVersion: latestSnapshotMigrationVersion.val(),
      retentionMigrationAt: latestSnapshotMigrationAt.val()
    }, now) || null;
    if (latestSnapshotGameId.val() !== gameId || latestSnapshotStatus.val() !== "finished"
      || latestSnapshotFinished.val() !== true || latestSnapshotVerifiedAt !== snapshotVerifiedAt
      || ![1, 2].includes(latestSnapshotSchema.val())
      || verifiedTimestampValue(latestSnapshotLifecycleAt.val()) !== verifiedTimestampValue(snapshotLifecycleAt.val())
      || verifiedTimestampValue(latestSnapshotUpdatedAt.val()) !== verifiedTimestampValue(snapshotUpdatedAt.val())) {
      if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
      return { deleted: false, reason: "savedPlay-snapshot-changed" };
    }
  }
  if (Date.now() >= deadlineAt) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: "execution-budget" };
  }
  const [latestStatus, latestFinished, latestLifecycleAt, latestUpdatedAt, latestMigrationAt, latestMigrationVersion, latestCompletedAt] = await Promise.all([
    database.ref(`${path}/status`).get(), database.ref(`${path}/finished`).get(), database.ref(`${path}/retentionLifecycleAt`).get(),
    database.ref(`${path}/updatedAt`).get(), database.ref(`${path}/retentionMigrationAt`).get(),
    database.ref(`${path}/retentionMigrationVersion`).get(), database.ref(`${path}/completedAt`).get()
  ]);
  const latestVerifiedAt = authoritativeSavedCompletionAt({
    retentionLifecycleAt: latestLifecycleAt.val(),
    completedAt: latestCompletedAt.val(),
    retentionMigrationVersion: latestMigrationVersion.val(),
    retentionMigrationAt: latestMigrationAt.val()
  }, now) || null;
  if (latestStatus.val() !== "finished" || latestFinished.val() !== true || latestVerifiedAt !== completedAt
    || Number(latestUpdatedAt.val()) !== sourceUpdatedAt) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: "source-changed" };
  }
  let changedAtDelete = false;
  const deletion = await ref.transaction((current) => {
    changedAtDelete = false;
    if (current == null) return null;
    if (bytes(current) > 400 * 1024
      || sha256(current) !== initialSourceHash
      || current.gameId !== gameId || current.status !== "finished" || current.finished !== true
      || ![1, 2].includes(current.retentionSchemaVersion)
      || Number(current.updatedAt) !== sourceUpdatedAt
      || savedGameRetentionAt(current, now) !== completedAt
      || lifecycleGenerationFor("savedPlayGames", gameId, current) !== initialGeneration) {
      changedAtDelete = true;
      return;
    }
    return null;
  }, undefined, false);
  if (!deletion.committed) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: changedAtDelete ? "source-changed-at-delete" : "delete-conflict" };
  }
  await fenceRef.update({ deletedAt: now, status: "deleted" });
  const queueKey = expiryQueueKey("savedPlayGames", gameId, initialGeneration, uid);
  await database.ref("/").update({
    [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
    [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null,
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {})
  });
  if (snapshotMatches) {
    await database.ref(snapshotPath).transaction((current) => {
      if (current == null) return null;
      if (bytes(current) > 400 * 1024 || current.gameId !== gameId
        || sha256(current) !== initialSnapshotHash
        || current.status !== "finished" || current.finished !== true
        || savedGameRetentionAt(current, now) !== snapshotVerifiedAt
        || verifiedTimestampValue(current.updatedAt) !== verifiedTimestampValue(snapshotUpdatedAt.val())) return;
      return null;
    }, undefined, false);
  }
  return { deleted: true, reason: "completed-saved-game" };
}

async function permanentlyDeleteLocalGameLocked({ database, uid, gameId, now, deleteEnabled, allowLegacyRecord, expectedGeneration, deadlineAt, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  const path = `users/${uid}/playTraining/localGames/${gameId}`;
  const ref = database.ref(path);
  const metaPath = `${path}/meta`;
  const [status, schema, size, completedAtSnap, retentionGenerationSnap, canonicalGameId, kind, storedUid] = await Promise.all([
    database.ref(`${metaPath}/status`).get(), database.ref(`${metaPath}/retentionSchemaVersion`).get(),
    database.ref(`${metaPath}/retentionBytes`).get(), database.ref(`${metaPath}/retentionCompletedAt`).get(),
    database.ref(`${metaPath}/retentionGeneration`).get(),
    database.ref(`${metaPath}/gameId`).get(), database.ref(`${metaPath}/kind`).get(), database.ref(`${path}/uid`).get()
  ]);
  if (!status.exists()) {
    const indexRef = database.ref(`users/${uid}/playTraining/index`);
    await indexRef.transaction((current) => current?.currentLocalGameId === gameId
      ? { ...current, currentLocalGameId: null } : current, undefined, false);
    const queueKey = expectedGeneration ? expiryQueueKey("localGames", gameId, expectedGeneration, uid) : null;
    await database.ref("/").update({
      ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {}) });
    return { deleted: true, alreadyAbsent: true, reason: "local-game-already-absent" };
  }
  if (!new Set(["ended", "active", "abandoned"]).has(status.val())
    || canonicalGameId.val() !== gameId || kind.val() !== "local" || (storedUid.exists() && storedUid.val() !== uid)
    || schema.val() !== 1
    || !/^[A-Za-z0-9_-]{1,128}$/.test(String(retentionGenerationSnap.val() || ""))
    || (size.exists() && (!Number.isSafeInteger(size.val()) || size.val() <= 0 || size.val() > 512 * 1024))) {
    return { deleted: false, reason: "unverified-or-unbounded" };
  }
  const retentionGeneration = String(retentionGenerationSnap.val());
  if (expectedGeneration && retentionGeneration !== expectedGeneration) return { deleted: false, reason: "generation-mismatch" };
  let initialSource = (await ref.get()).val();
  if (!initialSource || bytes(initialSource) > 512 * 1024 || initialSource.uid !== uid
    || initialSource.meta?.retentionGeneration !== retentionGeneration) return { deleted: false, reason: "unverified-or-unbounded" };
  let initialSourceHash = sha256(initialSource);
  const lastActivityAt = await localGameLastActivityAt(database, path);
  const completionAt = Number.isSafeInteger(completedAtSnap.val()) ? completedAtSnap.val() : null;
  const migrationAt = initialSource.meta?.retentionMigrationVersion === 1
    && !validTimestamp(initialSource.meta?.retentionMigrationSupersededAt)
    ? validTimestamp(initialSource.meta?.retentionMigrationAt) : null;
  if (status.val() === "ended" && !completionAt && !migrationAt) return { deleted: false, reason: "completion-lifecycle-unverified" };
  if (status.val() !== "ended" && !lastActivityAt && !migrationAt) return { deleted: false, reason: "activity-lifecycle-unverified" };
  const verifiedAt = status.val() === "active" && lastActivityAt && (!migrationAt || lastActivityAt <= migrationAt)
    ? lastActivityAt
    : migrationAt || completionAt || lastActivityAt;
  if (!eligibleAtFromVerifiedTimestamp(verifiedAt) || (manualCutoff ? verifiedAt > manualCutoff : eligibleAtFromVerifiedTimestamp(verifiedAt) > now)) return { deleted: false, reason: "not-eligible" };
  const activeSessionsPath = `${path}/activeSessions`;
  const presenceSnapshot = await database.ref(`presence/${uid}`).get();
  const ownerOnlineFresh = freshPresenceValue(presenceSnapshot.val(), now);
  const staleSessionCutoff = now - RETENTION_MS;
  const activeSessions = async () => {
    const snap = await database.ref(activeSessionsPath).orderByKey().limitToFirst(25).get();
    const sessions = [];
    snap.forEach((child) => { sessions.push([child.key, child.val()]); });
    if (!sessions.length) return { live: false, untrusted: false };
    if (sessions.length >= 25) return { live: true, untrusted: true };
    let live = false;
    let untrusted = false;
    let pruned = 0;
    for (const [sessionId, marker] of sessions) {
      const lastActiveAt = marker?.lastActiveAt;
      const validMarkerTime = Number.isSafeInteger(lastActiveAt) && lastActiveAt > 0;
      const staleOfflineSession = validMarkerTime && !ownerOnlineFresh && lastActiveAt <= staleSessionCutoff;
      if (!validMarkerTime || (lastActiveAt > verifiedAt && !staleOfflineSession)) {
        live = true;
        const trustedShape = marker?.schemaVersion === 1 && marker.gameOwnerSessionId === sessionId
          && marker.trainingOwnerSessionId === initialSource.sync?.trainingOwnerSessionId
          && initialSource.sync?.gameOwnerSessionId === sessionId;
        if (!validMarkerTime || !trustedShape) untrusted = true;
        continue;
      }
      // Stale marker at/before verified lifecycle OR >48h offline abandoned marker: remove atomically.
      const sessionRef = database.ref(`${activeSessionsPath}/${sessionId}`);
      const observedHash = sha256(marker);
      await sessionRef.transaction((current) => {
        if (!current || sha256(current) !== observedHash) return current;
        const currentLastActiveAt = current.lastActiveAt;
        if (!Number.isSafeInteger(currentLastActiveAt) || currentLastActiveAt <= 0
          || (currentLastActiveAt > verifiedAt && !(!ownerOnlineFresh && currentLastActiveAt <= staleSessionCutoff))) return current;
        return null;
      }, undefined, false);
      if ((await sessionRef.get()).val()) {
        live = true;
        untrusted = true;
      } else {
        pruned += 1;
      }
    }
    if (pruned > 0 && !live) {
      const refreshed = (await ref.get()).val();
      if (!refreshed) {
        live = true;
        untrusted = true;
      } else {
        initialSource = refreshed;
        initialSourceHash = sha256(refreshed);
      }
    }
    return { live, untrusted };
  };
  const initialSessionState = await activeSessions();
  if (initialSessionState.live) return { deleted: false, reason: initialSessionState.untrusted ? "untrusted-session-present" : "active-session-present" };
  const fenceRef = database.ref(`retentionFences/localGames/${uid}/${gameId}`);
  const fence = await fenceRef.transaction((current) => {
    if (current?.status === "deleted") return current;
    if (current && current.retentionGeneration !== retentionGeneration) return;
    return current || { verifiedAt, retentionGeneration, fencedAt: now, status: "permanent" };
  }, undefined, false);
  if (!fence.snapshot.exists()) return { deleted: false, reason: "fence-conflict" };
  const finalSessionState = await activeSessions();
  if (finalSessionState.live) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: finalSessionState.untrusted ? "untrusted-session-present" : "active-session-present" };
  }
  if (Date.now() >= deadlineAt) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: "execution-budget" };
  }
  const [latestStatus, latestCompletedAt, latestMigrationAt, latestMigrationVersion, latestMigrationSupersededAt] = await Promise.all([
    database.ref(`${metaPath}/status`).get(), database.ref(`${metaPath}/retentionCompletedAt`).get(),
    database.ref(`${metaPath}/retentionMigrationAt`).get(), database.ref(`${metaPath}/retentionMigrationVersion`).get(),
    database.ref(`${metaPath}/retentionMigrationSupersededAt`).get()
  ]);
  const finalCompletionAt = validTimestamp(latestCompletedAt.val());
  const finalMigrationAt = latestMigrationVersion.val() === 1 && !validTimestamp(latestMigrationSupersededAt.val())
    ? validTimestamp(latestMigrationAt.val()) : null;
  const finalActivityAt = await localGameLastActivityAt(database, path);
  const finalVerifiedAt = latestStatus.val() === "active" && finalActivityAt
    && (!finalMigrationAt || finalActivityAt <= finalMigrationAt)
    ? finalActivityAt
    : finalMigrationAt || finalCompletionAt || finalActivityAt;
  if (latestStatus.val() !== status.val() || finalVerifiedAt !== verifiedAt) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: "source-changed" };
  }
  let changedAtDelete = false;
  const deletion = await ref.transaction((current) => {
    changedAtDelete = false;
      if (current == null) return null;
      if (bytes(current) > 512 * 1024 || current.uid !== uid
      || sha256(current) !== initialSourceHash
      || current.meta?.kind !== "local" || current.meta?.gameId !== gameId
      || current.meta?.status !== status.val()
      || current.meta?.retentionSchemaVersion !== 1
      || current.meta?.retentionGeneration !== retentionGeneration
      || Object.keys(current.activeSessions || {}).length > 0) {
      changedAtDelete = true;
      return;
    }
    const currentCompletionAt = Number.isSafeInteger(current.meta?.retentionCompletedAt)
      ? current.meta.retentionCompletedAt : null;
    const currentMigrationAt = current.meta?.retentionMigrationVersion === 1
      && !validTimestamp(current.meta?.retentionMigrationSupersededAt) ? validTimestamp(current.meta?.retentionMigrationAt) : null;
    const currentActivityAt = Number.isSafeInteger(current.meta?.lastActivityAt) ? current.meta.lastActivityAt : 0;
    const currentVerifiedAt = current.meta?.status === "active" && currentActivityAt
      && (!currentMigrationAt || currentActivityAt <= currentMigrationAt)
      ? currentActivityAt
      : currentMigrationAt || (current.meta?.status === "ended" ? currentCompletionAt || 0 : currentActivityAt);
    if (currentVerifiedAt !== verifiedAt) {
      changedAtDelete = true;
      return;
    }
    return null;
  }, undefined, false);
  if (!deletion.committed) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: changedAtDelete ? "source-changed-at-delete" : "delete-conflict" };
  }
  await fenceRef.update({ deletedAt: now, status: "deleted", verifiedAt, retentionGeneration,
    lifecycle: migrationAt ? "migration-grace" : completionAt ? "completed" : "abandoned",
    ...(migrationAt ? { migrationVersion: 1, migrationAt } : {}) });
  // Abandoned/unfinished Teacher review is tied to the same trusted local-game
  // activity deadline. Remove only the matching active/left review generation;
  // a completed review has its own completion-based queue and is left intact.
  if (!completionAt) {
    const reviewPath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
    const reviewRef = database.ref(reviewPath);
    const review = (await reviewRef.get()).val();
    if (review && ["active", "left"].includes(review.status) && review.finished === false
      && Number(review.updatedAt || 0) <= verifiedAt && review.gameId === gameId) {
      const reviewHash = sha256(review);
      let reviewApplied = false;
      const reviewDelete = await reviewRef.transaction((current) => {
        if (current == null) return null;
        if (sha256(current) === reviewHash && ["active", "left"].includes(current.status)
          && current.finished === false && Number(current.updatedAt || 0) <= verifiedAt
          && current.gameId === gameId) {
          reviewApplied = true;
          return null;
        }
        reviewApplied = false;
        return current;
      }, undefined, false);
      if (reviewDelete.committed && reviewApplied) {
        await database.ref("/").update({
          [`adminWatchIndex/savedGames/${uid}/${gameId}`]: null,
          [`managementDirectory/savedPlayGames/${uid}/${gameId}`]: null
        });
      }
    }
  }
  const indexRef = database.ref(`users/${uid}/playTraining/index`);
  await indexRef.transaction((current) => current?.currentLocalGameId === gameId
    ? { ...current, currentLocalGameId: null } : current, undefined, false);
  const queueKey = expiryQueueKey("localGames", gameId, retentionGeneration, uid);
  await database.ref("/").update({
    ...(queueKey ? { [`expiryQueue/${queueKey}`]: null } : {}) });
  return { deleted: true, reason: migrationAt ? "migration-grace-expired" : completionAt ? "completed-local-game" : "abandoned-local-game" };
}

export async function permanentlyDeleteLocalGame({ database = db(), uid, gameId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, allowLegacyRecord = false, expectedGeneration = null, deadlineAt = Number.POSITIVE_INFINITY, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  return withLocalGameMutationLock({ database, uid, gameId, now, waitForReleaseMs: 2_500 }, () =>
    permanentlyDeleteLocalGameLocked({ database, uid, gameId, now, deleteEnabled, allowLegacyRecord, expectedGeneration, deadlineAt, manualCutoff }));
}

async function roomHasFreshParticipantConnection(database, room, now) {
  const participantUids = Object.keys(room?.participants || {}).filter((uid) => /^[A-Za-z0-9_:-]{1,128}$/.test(uid));
  const rows = await Promise.all(participantUids.map(async (uid) => {
    const presence = (await database.ref(`presence/${uid}`).get()).val();
    const connectionRows = Object.values(presence?.connections || {});
    return connectionRows.some((connection) => {
      const lastActive = Number(connection?.lastActive);
      return connection?.online !== false && Number.isSafeInteger(lastActive)
        && lastActive > 0 && lastActive <= now && now - lastActive <= 90_000;
    }) || (presence?.online === true && Number.isSafeInteger(Number(presence.lastActive))
      && now - Number(presence.lastActive) <= 90_000);
  }));
  return rows.some(Boolean);
}

/** Expire unstarted or abandoned rooms from their verified creation/activity time. */
export async function permanentlyDeleteExpiredRoomActivity({ database = db(), roomId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, deadlineAt = Number.POSITIVE_INFINITY, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(roomId)) return { deleted: false, reason: "invalid-room-id" };
  const lock = await acquireRetentionGate(database, `managementGates/roomLifecycle/${roomId}`, now);
  if (!lock) return { deleted: false, reason: "room-lifecycle-writer-active" };
  try {
    const roomRef = database.ref(`rooms/${roomId}`);
    const room = (await roomRef.get()).val();
    if (!room || bytes(room) > 512 * 1024 || room.pendingEvent
      || !["pending", "active", "expired"].includes(room.status)) return { deleted: false, reason: "room-not-eligible-or-unverified" };
    const createdAt = validTimestamp(room.meta?.createdAt);
    const generation = createdAt ? `${roomId}:${createdAt}` : null;
    if (!generation || (expectedGeneration && expectedGeneration !== generation)) return { deleted: false, reason: "room-generation-mismatch" };

    if (room.status !== "expired") {
      const expiresAt = roomLifecycleExpiryAt(room);
      const activityAt = roomLifecycleActivityAt(room) || validTimestamp(room?.meta?.createdAt);
      if (manualCutoff ? (!activityAt || activityAt > manualCutoff) : (!expiresAt || expiresAt > now)) {
        await refreshRoomActivityExpiryQueue(roomId, database);
        return { deleted: false, reason: "room-not-expired" };
      }
      if (room.status === "active" && await roomHasFreshParticipantConnection(database, room, now)) {
        const protectedAt = now;
        const protectedRoom = await roomRef.transaction((current) => {
          if (current == null) return null;
          if (!current || current.status !== "active" || current.pendingEvent
            || Number(current.meta?.createdAt) !== createdAt) return;
          return { ...current, meta: { ...(current.meta || {}), retentionPresenceProtectedAt: protectedAt } };
        }, undefined, false);
        if (!protectedRoom.committed) return { deleted: false, reason: "room-changed-during-presence-check" };
        await refreshRoomActivityExpiryQueue(roomId, database);
        return { deleted: false, reason: "active-participant-online" };
      }
      if (Date.now() >= deadlineAt) return { deleted: false, reason: "room-lifecycle-execution-budget" };
      const expiredAt = now;
      const retirement = await roomRef.transaction((current) => {
        if (current == null) return null;
        if (!current || current.status !== room.status || current.pendingEvent
          || Number(current.meta?.createdAt) !== createdAt
          || roomLifecycleExpiryAt(current) > now) return;
        return { ...current, status: "expired", meta: { ...(current.meta || {}), retentionExpiredAt: expiredAt } };
      }, undefined, false);
      if (!retirement.committed) return { deleted: false, reason: "room-changed-at-expiry" };
    }

    const expiredRoom = (await roomRef.get()).val();
    if (!expiredRoom || expiredRoom.status !== "expired" || expiredRoom.pendingEvent
      || Number(expiredRoom.meta?.createdAt) !== createdAt) return { deleted: false, reason: "room-expiry-marker-unverified" };
    const retiredAt = validTimestamp(expiredRoom.meta?.retentionExpiredAt);
    if (!retiredAt || retiredAt > now) return { deleted: false, reason: "room-expiry-time-unverified" };
    const retentionGeneration = `rh_${sha256(`${roomId}\nexpired\n${retiredAt}`).slice(0, 32)}`;
    const markerRef = database.ref(`retentionFences/roomHistory/${roomId}`);
    const marker = await markerRef.transaction((current) => {
      if (current?.retentionGeneration === retentionGeneration) return current;
      if (current) return;
      return { schemaVersion: 1, roomId, status: "expired", retiredAt, retentionGeneration };
    }, undefined, false);
    if (marker.snapshot.val()?.retentionGeneration !== retentionGeneration) return { deleted: false, reason: "room-retirement-marker-conflict" };
    await permanentlyDeleteRetiredRoomHistory({ database, roomId, now, deleteEnabled: true,
      expectedGeneration: retentionGeneration, deadlineAt });
    return { deleted: !(await roomRef.get()).exists(), reason: "expired-unstarted-or-abandoned-room" };
  } finally {
    await releaseRetentionGate(lock);
  }
}

/** Remove a link at its exact expiry; a replacement generation is left intact. */
export async function permanentlyDeleteExpiredRoomLink({ database = db(), linkId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof linkId !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(linkId)) return { deleted: false, reason: "invalid-link-id" };
  const ref = database.ref(`roomLinks/${linkId}`);
  const row = (await ref.get()).val();
  if (!row) {
    const staleQueueKey = expectedGeneration ? expiryQueueKey("roomLinks", linkId, expectedGeneration) : null;
    if (staleQueueKey) await database.ref(`expiryQueue/${staleQueueKey}`).remove();
    return { deleted: true, alreadyAbsent: true, reason: "room-link-already-absent" };
  }
  const expiresAt = validTimestamp(row?.expiresAt);
  const generation = expiresAt && row?.roomId ? `${linkId}:${expiresAt}:${row.roomId}` : null;
  if (!generation || (expectedGeneration && generation !== expectedGeneration) || (manualCutoff ? expiresAt > manualCutoff : expiresAt > now)) return { deleted: false, reason: "link-not-expired-or-unverified" };
  const hash = sha256(row);
  const result = await ref.transaction((current) => {
    if (current == null) return null;
    if (!current || sha256(current) !== hash || Number(current.expiresAt) > now) return;
    return null;
  }, undefined, false);
  const deleted = result.committed && !result.snapshot.exists();
  if (deleted) {
    const queueKey = expiryQueueKey("roomLinks", linkId, generation);
    if (queueKey) await database.ref(`expiryQueue/${queueKey}`).remove();
  }
  return { deleted, reason: "expired-room-link" };
}

/** Expire unanswered voice signaling after 60 seconds without affecting answered calls. */
export async function permanentlyDeleteExpiredVoiceCall({ database = db(), roomId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(roomId)) return { deleted: false, reason: "invalid-room-id" };
  const callRef = database.ref(`rooms/${roomId}/voiceCall`);
  const call = (await callRef.get()).val();
  const createdAt = validTimestamp(call?.createdAt);
  const generation = createdAt && call?.callId ? `${roomId}:${call.callId}:${createdAt}` : null;
  if (!generation || (expectedGeneration && expectedGeneration !== generation) || call.active !== true || call.answer
    || now < createdAt + 60_000) return { deleted: false, reason: "voice-call-not-expired-or-protected" };
  const hash = sha256(call);
  const result = await callRef.transaction((current) => {
    if (current == null) return null;
    if (!current || sha256(current) !== hash || current.answer || current.active !== true
      || Number(current.createdAt) !== createdAt || current.callId !== call.callId || now < createdAt + 60_000) return;
    return null;
  }, undefined, false);
  return { deleted: result.committed && !result.snapshot.exists(), reason: "unanswered-voice-call-expired" };
}

/** Delete a complete expired room only after a trusted, generation-checked closure. */
export async function permanentlyDeleteRetiredRoomHistory({ database = db(), roomId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, deadlineAt = Number.POSITIVE_INFINITY, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof roomId !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(roomId)) return { deleted: false, reason: "invalid-room-id" };
  const [markerSnapshot, statusSnapshot, pendingSnapshot] = await Promise.all([
    database.ref(`retentionFences/roomHistory/${roomId}`).get(),
    database.ref(`rooms/${roomId}/status`).get(), database.ref(`rooms/${roomId}/pendingEvent`).get()
  ]);
  const marker = markerSnapshot.val();
  const generation = lifecycleGenerationFor("roomHistory", roomId, marker);
  const retiredAt = validTimestamp(marker?.retiredAt);
  if (!generation || !retiredAt || !["cancelled", "expired", "rejected", "ended"].includes(marker.status)
    || statusSnapshot.val() !== marker.status || pendingSnapshot.exists()) return { deleted: false, reason: "room-retirement-unverified" };
  if (expectedGeneration && generation !== expectedGeneration) return { deleted: false, reason: "generation-mismatch" };
  let room = (await database.ref(`rooms/${roomId}`).get()).val();
  const replay = room ? countRoomLegalPlies(room) : { status: "unverified", reason: "missing-room" };
  const retainCancelledForReview = marker.status === "cancelled" && (replay.status !== "verified" || replay.legalPlies >= LEFT_RETENTION_MIN_PLIES);
  const activityAt = roomLifecycleActivityAt(room) || retiredAt;
  const baseAt = marker.status === "ended" || retainCancelledForReview
    ? Math.max(retiredAt, activityAt) : retiredAt;
  const expiresAt = marker.status === "ended" || retainCancelledForReview
    ? eligibleAtFromVerifiedTimestamp(baseAt) : retiredAt;
  if (!expiresAt || (manualCutoff ? baseAt > manualCutoff : expiresAt > now)) return { deleted: false, reason: "not-eligible" };

  if (marker.status === "ended") {
    const roomRef = database.ref(`rooms/${roomId}`);
    const lock = await roomRef.transaction((current) => {
      if (current == null) return null;
      if (current.status !== "ended" || current.pendingEvent
        || Number(current.meta?.retentionEndedAt) !== retiredAt) return;
      if (current.meta?.retentionLockGeneration === generation) return current;
      if (current.meta?.retentionLockGeneration) return;
      const meta = { ...(current.meta || {}), retentionLockGeneration: generation, retentionLockedAt: now };
      return { ...current, meta };
    }, undefined, false);
    if (lock.snapshot.val()?.meta?.retentionLockGeneration !== generation) {
      return { deleted: false, reason: "room-rematch-lock-conflict" };
    }
  }

  if (Date.now() >= deadlineAt) return { deleted: false, reason: "room-history-execution-budget" };
  const roomRef = database.ref(`rooms/${roomId}`);
  room = (await roomRef.get()).val();
  if (!room || bytes(room) > 512 * 1024 || room.status !== marker.status || room.pendingEvent
    || (marker.status === "ended" && room.meta?.retentionLockGeneration !== generation)) {
    return { deleted: false, reason: "room-root-unbounded-or-changed" };
  }
  const roomHash = sha256(room);
  const deletion = await roomRef.transaction((current) => {
    if (current == null) return null;
    if (!current || bytes(current) > 512 * 1024 || sha256(current) !== roomHash
      || current.status !== marker.status || current.pendingEvent
      || (marker.status === "ended" && current.meta?.retentionLockGeneration !== generation)) return;
    return null;
  }, undefined, false);
  if (!deletion.committed) return { deleted: false, reason: "room-changed-at-delete" };

  const referenceUids = new Set([
    ...Object.keys(room.participants || {}),
    ...Object.values(room.meta?.matchSeats || {}).map((seat) => seat?.uid),
    room.ownerUid,
    room.gameConfig?.whiteUid,
    room.gameConfig?.blackUid
  ].filter((uid) => typeof uid === "string" && /^[A-Za-z0-9_:-]{1,128}$/.test(uid)));
  for (const uid of referenceUids) {
    await database.ref(`userRooms/${uid}`).transaction((current) => current?.roomId === roomId ? null : current, undefined, false);
    await database.ref(`playRoomClaims/${uid}`).transaction((current) => current?.roomId === roomId ? null : current, undefined, false);
  }
  if (room.ownerUid && /^[A-Za-z0-9_:-]{1,128}$/.test(room.ownerUid)) {
    await database.ref(`authorization/teacherRooms/${room.ownerUid}/${roomId}`).remove();
  }
  // Links to a deleted room become invalid at the same point as the room.
  // The indexed query stays scoped to the deleted room instead of scanning all links.
  for (let page = 0; page < 100 && Date.now() < deadlineAt; page += 1) {
    const roomLinks = await database.ref("roomLinks").orderByChild("roomId").equalTo(roomId).limitToFirst(200).get();
    const roomLinkUpdates = {};
    roomLinks.forEach((child) => {
      roomLinkUpdates[`roomLinks/${child.key}`] = null;
      const linkVal = child.val();
      const linkExp = validTimestamp(linkVal?.expiresAt);
      if (linkExp && linkVal?.roomId) {
        const lq = expiryQueueKey("roomLinks", child.key, `${child.key}:${linkExp}:${linkVal.roomId}`);
        if (lq) roomLinkUpdates[`expiryQueue/${lq}`] = null;
      }
    });
    if (!Object.keys(roomLinkUpdates).length) break;
    await database.ref("/").update(roomLinkUpdates);
    if (Object.keys(roomLinkUpdates).length < 200) break;
  }
  const roomLifecycleGeneration = Number.isSafeInteger(Number(room.meta?.createdAt))
    ? `${roomId}:${Number(room.meta.createdAt)}` : null;
  const roomLifecycleKey = roomLifecycleGeneration
    ? expiryQueueKey("roomLifecycle", roomId, roomLifecycleGeneration) : null;
  await database.ref("/").update({
    [`managementDirectory/rooms/${roomId}`]: null,
    ...(expiryQueueKey("roomHistory", roomId, generation)
      ? { [`expiryQueue/${expiryQueueKey("roomHistory", roomId, generation)}`]: null } : {}),
    ...(roomLifecycleKey ? { [`expiryQueue/${roomLifecycleKey}`]: null } : {})
  });
  return { deleted: !(await roomRef.get()).exists(), reason: "expired-complete-room" };
}

/** Delete an expired Tactics Trainer puzzle review attempt while preserving permanent puzzleStats. */
export async function permanentlyDeleteTacticsReview({ database = db(), uid, attemptId, now = Date.now(), deleteEnabled = RETENTION_DELETE_ENABLED, expectedGeneration = null, deadlineAt = Number.POSITIVE_INFINITY, manualCutoff = null }) {
  if (!deleteEnabled) return { deleted: false, reason: "deletion-disabled" };
  if (typeof uid !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(uid)
    || typeof attemptId !== "string" || !/^[A-Za-z0-9_:-]{1,128}$/.test(attemptId)) {
    return { deleted: false, reason: "invalid-id" };
  }
  const path = `users/${uid}/tacticsReview/${attemptId}`;
  const ref = database.ref(path);
  const initialSource = (await ref.get()).val();
  if (!initialSource) {
    const staleKey = expectedGeneration ? expiryQueueKey("tacticsReview", attemptId, expectedGeneration, uid) : null;
    if (staleKey) await database.ref(`expiryQueue/${staleKey}`).remove();
    return { deleted: true, alreadyAbsent: true, reason: "tactics-review-already-absent" };
  }
  if (!isBoundedTacticsReview(initialSource, attemptId) || initialSource.uid !== uid
    || (initialSource.retentionHash && computeRecordHash(initialSource) !== initialSource.retentionHash)) {
    return { deleted: false, reason: "unverified-or-unbounded" };
  }
  const initialGeneration = lifecycleGenerationFor("tacticsReview", attemptId, initialSource);
  if (!initialGeneration || (expectedGeneration && initialGeneration !== expectedGeneration)) {
    return { deleted: false, reason: "generation-mismatch" };
  }
  const dueAt = validTimestamp(initialSource.expiresAt) || eligibleAtFromVerifiedTimestamp(initialSource.retentionLifecycleAt || initialSource.completedAt);
  if (!dueAt || (manualCutoff ? (validTimestamp(initialSource.retentionLifecycleAt || initialSource.completedAt) || 0) > manualCutoff : dueAt > now)) return { deleted: false, reason: "not-eligible" };
  if (Date.now() >= deadlineAt) return { deleted: false, reason: "execution-budget" };
  const initialHash = sha256(initialSource);
  const fenceRef = database.ref(`retentionFences/tacticsReview/${uid}/${attemptId}`);
  const fence = await fenceRef.transaction((current) => {
    if (current?.status === "deleted") return current;
    if (current && current.generation !== initialGeneration) return;
    return current || { completedAt: initialSource.completedAt, generation: initialGeneration, fencedAt: now, status: "permanent" };
  }, undefined, false);
  if (!fence.snapshot.exists()) return { deleted: false, reason: "fence-conflict" };
  let changed = false;
  const deletion = await ref.transaction((current) => {
    changed = false;
    if (current == null) return null;
    if (sha256(current) !== initialHash || current.attemptId !== attemptId || current.uid !== uid) {
      changed = true;
      return;
    }
    return null;
  }, undefined, false);
  if (!deletion.committed) {
    if (!fence.snapshot.val()?.deletedAt) await fenceRef.remove();
    return { deleted: false, reason: changed ? "source-changed-at-delete" : "delete-conflict" };
  }
  await fenceRef.update({ deletedAt: now, status: "deleted" });
  const qKey = expiryQueueKey("tacticsReview", attemptId, initialGeneration, uid);
  await database.ref("/").update({
    [`adminWatchIndex/tacticsReviews/${uid}/${attemptId}`]: null,
    ...(qKey ? { [`expiryQueue/${qKey}`]: null } : {})
  });
  return { deleted: true, reason: "expired-tactics-review" };
}
