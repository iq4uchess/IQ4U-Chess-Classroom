import { onValueWritten as databaseOnValueWritten } from "firebase-functions/v2/database";
import { Chess } from "chess.js";
import { db, databaseInstanceId, databaseTriggerRegion } from "./shared.js";
import { summarizeAdminSavedGame } from "./adminWatchIndex.js";
import { isBoundedSavedPlayGame } from "./rtdbManagement.js";
import { withLocalGameMutationLock } from "./localGameMutationLock.js";
import { refreshSavedGameExpiryQueue } from "./rtdbRetention.js";
import { shellSavedQueueEntry } from "./retentionCoverage.js";
import { isShellSavedRecord } from "./retentionSchemas.js";

const MAX_DRAWINGS = 48;
const MAX_VIEW_BYTES = 20 * 1024;

const onValueWritten = (ref, handler) => databaseOnValueWritten({
  ref, instance: databaseInstanceId(), region: databaseTriggerRegion()
}, handler);

function sanitizeDrawings(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_DRAWINGS).map((shape) => ({
    orig: typeof shape?.orig === "string" ? shape.orig.slice(0, 2) : null,
    dest: typeof shape?.dest === "string" ? shape.dest.slice(0, 2) : null,
    brush: typeof shape?.brush === "string" ? shape.brush.slice(0, 24) : null,
    modifier: typeof shape?.modifier === "string" ? shape.modifier.slice(0, 24) : null
  }));
}

export function sanitizeTeacherView(source) {
  const view = {
    fen: typeof source?.fen === "string" ? source.fen.slice(0, 180) : null,
    lastMove: Array.isArray(source?.lastMove) ? source.lastMove.slice(0, 2).map((v) => String(v).slice(0, 3)) : null,
    lastSan: typeof source?.lastSan === "string" ? source.lastSan.slice(0, 32) : null,
    lastUci: typeof source?.lastUci === "string" ? source.lastUci.slice(0, 16) : null,
    drawings: sanitizeDrawings(source?.drawings),
    page: typeof source?.page === "string" ? source.page.slice(0, 32) : null,
    state: source?.state && typeof source.state === "object" ? {
      fen: typeof source.state.fen === "string" ? source.state.fen.slice(0, 180) : null,
      updatedAt: Number(source.state.updatedAt || 0)
    } : null,
    roomId: typeof source?.roomId === "string" ? source.roomId.slice(0, 128) : null,
    source: typeof source?.source === "string" ? source.source.slice(0, 24) : null,
    adminAction: typeof source?.adminAction === "string" ? source.adminAction.slice(0, 24) : null,
    updatedAt: Number(source?.updatedAt || 0),
    puzzlesCount: Number(source?.puzzlesCount || 0),
    incorrectCount: Number(source?.incorrectCount || 0),
    rating: typeof source?.rating === "string" || typeof source?.rating === "number" ? source.rating : null,
    balance: Number(source?.balance || 0),
    playTraining: source?.playTraining?.adminScore ? {
      adminScore: source.playTraining.adminScore,
      session: source.playTraining.session ? {
        topic: String(source.playTraining.session.topic || "").slice(0, 64),
        updatedAt: Number(source.playTraining.session.updatedAt || 0),
        status: String(source.playTraining.session.status || "").slice(0, 32)
      } : null
    } : null
  };
  if (Buffer.byteLength(JSON.stringify(view), "utf8") > MAX_VIEW_BYTES) {
    view.drawings = [];
  }
  return view;
}

export async function publishStudentView(studentUid, source) {
  if (!studentUid || !source) return;
  const authz = (await db().ref(`authorization/users/${studentUid}`).get()).val() || {};
  if (authz.accountStatus !== "active" || authz.roles?.student !== true) return;
  const version = Number(authz.accountLifecycleVersion || 0);
  const teachers = (await db().ref(`authorization/studentTeacherIndex/${studentUid}`).get()).val() || {};
  const data = sanitizeTeacherView(source);
  await Promise.all(Object.entries(teachers).map(async ([teacherUid, indexRow]) => {
    if (indexRow?.active !== true) return;
    const pairRef = db().ref(`authorization/teacherStudentPairs/${teacherUid}/${studentUid}`);
    const initial = (await pairRef.get()).val() || {};
    const generation = Number(initial.assignment?.generation || 0);
    const watchGeneration = Number(initial.watch?.watchGeneration || 0);
    if (!initial.assignment?.active || !initial.watch?.enabled || initial.watch.leaseUntil <= Date.now()) return;
    if (Number(initial.studentLifecycleVersion || 0) !== version) return;
    await pairRef.transaction((current) => {
      // Admin SDK transactions start with a local null when this reference has
      // not been observed by a listener. Returning `undefined` here aborts the
      // transaction before RTDB can compare the server value and retry with
      // the assigned pair. Return null (a harmless candidate delete) so the
      // server performs that compare; if the pair exists the hash mismatch
      // retries this callback with its current generation and the checks below
      // gate publication. If the pair is actually gone, null does not recreate it.
      if (current === null) return null;
      const pair = current || {};
      if (pair.pendingAudit
        || pair.assignment?.active !== true
        || Number(pair.assignment?.generation || 0) !== generation
        || pair.watch?.enabled !== true
        || Number(pair.watch?.watchGeneration || 0) !== watchGeneration
        || Number(pair.studentLifecycleVersion || 0) !== version) return;
      const generations = { ...(pair.teacherView?.generations || {}) };
      const priorData = generations[generation]?.data || {};
      generations[generation] = { data: { ...data, controls: priorData.controls || {} } };
      return {
        ...pair,
        teacherView: { activeGeneration: generation, generations },
        watch: { ...pair.watch, lastPublishedAt: Date.now(), publishRevision: Number(pair.watch.publishRevision || 0) + 1 }
      };
    }, undefined, false);
  }));
}

export const onStudentLiveBoardWritten = onValueWritten("/adminWatchIndex/students/{studentUid}", async (event) => {
  const source = event.data.after.val();
  const studentUid = event.params.studentUid;
  if (source) await publishStudentView(studentUid, source);
});

// Mark an unfinished canonical game as reviewable when its last claimed local
// session disconnects. This is one lifecycle write per session end, rather
// than an invocation for each move; the status trigger below refreshes the
// compact Teacher Panel index with the final offline position.
export const onLocalGameSessionRemoved = onValueWritten(
  "/users/{studentUid}/playTraining/localGames/{gameId}/activeSessions/{sessionId}", async (event) => {
    if (!event.data.before.exists() || event.data.after.exists()) return;
    const { studentUid, gameId } = event.params;
    const localRef = db().ref(`users/${studentUid}/playTraining/localGames/${gameId}`);
    const local = (await localRef.get()).val();
    if (!local || local.meta?.kind !== "local" || local.meta?.gameId !== gameId
      || local.meta?.status !== "active" || Object.keys(local.activeSessions || {}).length) return;
    const reviewRef = db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`);
    await reviewRef.transaction((current) => {
      if (!current || current.gameId !== gameId || current.status !== "active" || current.finished !== false
        || current.fen !== local.gameState?.fen || !Array.isArray(current.moveHistory)) return current;
      const next = { ...current, status: "left", updatedAt: Number(local.meta.lastActivityAt) || Number(current.updatedAt) };
      // Wave 4: re-marking the review copy must keep its byte stamp exact.
      if (next.retentionSchemaVersion === 1 && stampSavedGameRetentionBytes(next) > 400 * 1024) return current;
      return next;
    }, undefined, false);
  }
);

// Wave 4 creation-time coverage: stamp a trusted startedAt on a newly
// created saved game (or scores shell) unless the writer already supplied a
// valid one, and keep retentionBytes exact so the record is queueable. The
// transaction is hash-free field validation: it only fills absent lifecycle
// fields on an active/shell record and never overwrites lifecycle/migration
// stamps, so legacy records keep their existing generation semantics.
export async function stampSavedGameStartedAt({ database, uid, gameId, now = Date.now() }) {
  const ref = database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`);
  let applied = false;
  const tx = await ref.transaction((current) => {
    applied = false;
    if (current === null) return null;
    if (typeof current !== "object" || Array.isArray(current)) return current;
    if (current.gameId !== undefined && current.gameId !== gameId) return current;
    const isFull = current.status === "active" && current.finished === false;
    if (!isFull && !isShellSavedRecord(current)) return current;
    if (current.retentionLifecycleAt) return current;
    if (current.retentionMigrationVersion === 1 && Number.isSafeInteger(Number(current.retentionMigrationAt))) return current;
    const hasStartedAt = Number.isSafeInteger(Number(current.startedAt)) && Number(current.startedAt) > 0;
    const startedAt = hasStartedAt ? Number(current.startedAt) : now;
    const probe = { ...current, gameId, startedAt, retentionSchemaVersion: 1, retentionBytes: 0 };
    const size = stampSavedGameRetentionBytes(probe);
    if (size > 400 * 1024) return current;
    if (hasStartedAt && current.gameId === gameId && current.retentionSchemaVersion === 1
      && current.retentionBytes === probe.retentionBytes) return current;
    applied = true;
    return probe;
  }, undefined, false);
  return { stamped: applied && tx.committed, record: tx.snapshot.val() };
}

export const onSavedPlayGameWritten = onValueWritten("/liveBoards/{studentUid}/savedPlayGames/{gameId}/status", async (event) => {
  const { studentUid, gameId } = event.params;
  const indexPath = `adminWatchIndex/savedGames/${studentUid}/${gameId}`;
  const directoryPath = `managementDirectory/savedPlayGames/${studentUid}/${gameId}`;
  let source = (await db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`).get()).val();
  console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} source:`, JSON.stringify(source));
  const [marker, retentionFence] = await Promise.all([
    db().ref(`managementDeletedPlayGames/${studentUid}/${gameId}`).get(),
    db().ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).get()
  ]);
  console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} marker:`, marker.val(), "fence:", retentionFence.exists());
  if (marker.val()?.status === "deleted" || retentionFence.exists() || !isBoundedGameId(gameId) || !isBoundedSavedPlayGame(source, gameId)) {
    console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} early return: marker.deleted=${marker.val()?.status === "deleted"}, fence=${retentionFence.exists()}, boundedId=${isBoundedGameId(gameId)}, boundedGame=${isBoundedSavedPlayGame(source, gameId)}`);
    await db().ref().update({ [indexPath]: null, [directoryPath]: null });
    return;
  }
  const beforeStatus = event.data.before.val();
  const eventTime = Date.parse(event.time);
  const trustedNow = Number.isSafeInteger(eventTime) && eventTime > 0 ? eventTime : Date.now();
  if (beforeStatus === null && source?.status === "active") {
    const stamped = await stampSavedGameStartedAt({ database: db(), uid: studentUid, gameId, now: trustedNow });
    if (stamped.record) source = stamped.record;
  }
  // Priority: completedAt (verified completion) > updatedAt > event.time >
  // Date.now(), except client stamps implausibly far from the trusted event
  // time are clamped to it so a skewed client clock cannot defer expiry.
  const clientLifecycleAt = Number(source?.completedAt || source?.updatedAt || 0);
  const lifecycleAt = clientLifecycleAt > 0 && trustedNow > 0
    && (clientLifecycleAt > trustedNow + 300_000 || clientLifecycleAt < trustedNow - 86_400_000)
    ? trustedNow
    : (clientLifecycleAt || trustedNow);
  console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} beforeStatus=${beforeStatus}, source.status=${source?.status}, source.finished=${source?.finished}, source.retentionLifecycleAt=${source?.retentionLifecycleAt}, lifecycleAt=${lifecycleAt}, verifiedBoard=${verifiedFinishedBoard(source)}`);
  if (source?.status === "finished" && source.finished === true && !source.retentionLifecycleAt
    && beforeStatus !== "finished"
    && Number.isSafeInteger(lifecycleAt) && lifecycleAt > 0 && verifiedFinishedBoard(source)) {
    const sourceRef = db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`);
    let committed = false;
    for (let attempt = 0; attempt < 3 && !committed; attempt += 1) {
      const current = (await sourceRef.get()).val();
      console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} direct read attempt ${attempt}: current=`, current ? "exists" : "null");
      if (!current || current.gameId !== gameId || current.status !== "finished" || current.finished !== true
        || current.retentionLifecycleAt || !verifiedFinishedBoard(current)) {
        console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} direct update abort:`, {
          noCurrent: !current,
          gameIdMismatch: current?.gameId !== gameId,
          statusNotFinished: current?.status !== "finished",
          finishedNotTrue: current?.finished !== true,
          hasLifecycleAt: !!current?.retentionLifecycleAt,
          verifiedBoardFail: current ? !verifiedFinishedBoard(current) : false
        });
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
        }
        continue;
      }
      const next = { ...current, retentionLifecycleAt: lifecycleAt, retentionSchemaVersion: 1, retentionBytes: 0 };
      const size = stampSavedGameRetentionBytes(next);
      if (size > 400 * 1024) {
        console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} direct update abort: size ${size} > 400KB`);
        break;
      }
      await sourceRef.update(next);
      committed = true;
      console.log(`[onSavedPlayGameWritten] ${studentUid}/${gameId} direct update committed`);
      source = (await sourceRef.get()).val() || source;
    }
    if (!committed) {
      console.warn(`onSavedPlayGameWritten: direct update did not commit for ${studentUid}/${gameId} after retries`);
    }
    if (validLifecycleTime(source.retentionLifecycleAt)) {
      if (verifiedFinishedBoard(source)) {
        await withLocalGameMutationLock({ database: db(), uid: studentUid, gameId }, async () => {
          const localRef = db().ref(`users/${studentUid}/playTraining/localGames/${gameId}`);
          await localRef.transaction((current) => {
            if (!current || current.meta?.kind !== "local" || current.meta?.gameId !== gameId
              || current.meta?.status !== "ended" || current.gameState?.fen !== source.fen
              || !Array.isArray(current.gameState?.moveHistory) || !current.gameState.moveHistory.length) return;
            return { ...current, gameState: { ...current.gameState, moveHistory: [] },
              meta: { ...current.meta, reviewGamePath: `liveBoards/${studentUid}/savedPlayGames/${gameId}` } };
          }, undefined, false);
        });
      }
    }
  }
  const summary = summarizeAdminSavedGame(studentUid, gameId, source);
  if (!summary) {
    await db().ref().update({ [indexPath]: null, [directoryPath]: null });
    return;
  }
  const directoryEntry = {
    gameId,
    finished: source.finished === true,
    status: source.status,
    updatedAt: Number(source.updatedAt || 0),
    moveCount: summary.moveCount
  };
  await db().ref().update({ [indexPath]: summary, [directoryPath]: directoryEntry });
  // Wave 4: refreshes creation/finish/left transitions into the expiry queue
  // (active records are queued from startedAt; finished records from the
  // lifecycle stamp written above). No-op for records without coverage.
  await refreshSavedGameExpiryQueue(studentUid, gameId, source, db());
});

// Wave 4: scoresByPly mirror writes can create a saved-game shell before (or
// without) the canonical record. Stamp it at creation and enroll the shell
// expiry entry immediately instead of waiting for scheduled coverage.
export const onSavedPlayGameScoresWritten = onValueWritten("/liveBoards/{studentUid}/savedPlayGames/{gameId}/scoresByPly", async (event) => {
  const { studentUid, gameId } = event.params;
  if (!event.data.after.exists()) return;
  const eventTime = Date.parse(event.time);
  const now = Number.isSafeInteger(eventTime) && eventTime > 0 ? eventTime : Date.now();
  const { record } = await stampSavedGameStartedAt({ database: db(), uid: studentUid, gameId, now });
  if (!record) return;
  const entry = shellSavedQueueEntry(studentUid, gameId, record);
  if (entry) await db().ref(`expiryQueue/${entry.key}`).set(entry.value);
});

function validLifecycleTime(value) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function stampSavedGameRetentionBytes(record) {
  record.retentionBytes = 0;
  for (let index = 0; index < 4; index += 1) {
    const size = Buffer.byteLength(JSON.stringify(record), "utf8");
    if (record.retentionBytes === size) return size;
    record.retentionBytes = size;
  }
  return Buffer.byteLength(JSON.stringify(record), "utf8");
}

function verifiedFinishedBoard(record) {
  const history = Array.isArray(record?.moveHistory) ? record.moveHistory
    : record?.moveHistory && typeof record.moveHistory === "object" ? Object.values(record.moveHistory) : null;
  if (typeof record?.fen !== "string" || typeof record?.startingFen !== "string"
    || !history || history.length > 500) return false;
  try {
    const chess = new Chess(record.startingFen);
    for (const move of history) {
      if (!move || typeof move.from !== "string" || typeof move.to !== "string"
        || !chess.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) })) return false;
    }
    return chess.fen() === record.fen && chess.isGameOver();
  } catch { return false; }
}

function isBoundedGameId(gameId) {
  return typeof gameId === "string" && /^[A-Za-z0-9_:-]{1,128}$/.test(gameId)
    && gameId !== "." && gameId !== "..";
}
