import { onValueWritten as databaseOnValueWritten } from "firebase-functions/v2/database";
import { db, databaseInstanceId, databaseTriggerRegion } from "./shared.js";
import { summarizeAdminSavedGame } from "./adminWatchIndex.js";
import { withLocalGameMutationLock } from "./localGameMutationLock.js";
import { expiryQueueKey, lifecycleGenerationFor, refreshSavedGameExpiryQueue } from "./rtdbRetention.js";
import { shellSavedQueueEntry } from "./retentionCoverage.js";
import { isBoundedSavedPlayGame, isShellSavedRecord } from "./retentionSchemas.js";
import { authoritativeTimestamp, countRecordedLegalPlies, pruneEmptyRtdbObjects, resolveSavedGameLifecycle, stampByteLength } from "./retentionLifecycle.js";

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
    playTraining: source?.playTraining?.adminScore || source?.playTraining?.session ? {
      adminScore: source.playTraining.adminScore || null,
      session: source.playTraining.session ? {
        enabled: source.playTraining.session.enabled === true,
        scoreOnly: source.playTraining.session.scoreOnly === true,
        opportunityValidationEnabled: source.playTraining.session.opportunityValidationEnabled === true,
        studentOpportunityDetectionEnabled: source.playTraining.session.studentOpportunityDetectionEnabled === true,
        trainingColor: source.playTraining.session.trainingColor === "white" || source.playTraining.session.trainingColor === "black" ? source.playTraining.session.trainingColor : null,
        gameId: source.playTraining.session.gameId || null,
        roomId: source.playTraining.session.roomId || null,
        level: source.playTraining.session.level || null,
        originalFen: source.playTraining.session.originalFen || null,
        phase: source.playTraining.session.phase || null,
        stageLabel: String(source.playTraining.session.stageLabel || "").slice(0, 128),
        topic: String(source.playTraining.session.topic || "").slice(0, 64),
        status: String(source.playTraining.session.status || "").slice(0, 32),
        updatedAt: Number(source.playTraining.session.updatedAt || 0),
        opportunities: Array.isArray(source.playTraining.session.opportunities)
          ? source.playTraining.session.opportunities.map((opportunity) => ({
              id: opportunity?.id || "",
              name: opportunity?.name || ""
            }))
          : [],
        submissions: Array.isArray(source.playTraining.session.submissions)
          ? source.playTraining.session.submissions.map((submission) => ({
              submissionId: submission?.submissionId || null,
              topicId: submission?.topicId || null,
              opportunityName: submission?.opportunityName || null,
              from: submission?.from || null,
              to: submission?.to || null,
              promotion: submission?.promotion || null,
              san: submission?.san || null,
              attemptedSan: submission?.attemptedSan || null,
              chessLegal: submission?.chessLegal ?? null,
              resultStatus: submission?.resultStatus || null
            }))
          : [],
        engineAnalysis: source.playTraining.session.engineAnalysis || null,
        scores: source.playTraining.session.scores || null,
        scoresByPly: source.playTraining.session.scoresByPly || null,
        turnKey: source.playTraining.session.turnKey || null,
        currentOpportunity: source.playTraining.session.currentOpportunity || null,
        decisionMove: source.playTraining.session.decisionMove || null,
        decisionCandidate: source.playTraining.session.decisionCandidate || null,
        decisionTurnKey: source.playTraining.session.decisionTurnKey || null,
        decisionOriginalFen: source.playTraining.session.decisionOriginalFen || null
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

// Browser close, refresh, and network disconnect MUST NOT mark the latest
// resumable game as LEFT. Keep this trigger as a harmless no-op rather than
// mutating savedPlayGames status when an active tab disconnects.
export const onLocalGameSessionRemoved = onValueWritten(
  "/users/{studentUid}/playTraining/localGames/{gameId}/activeSessions/{sessionId}", async (event) => {
    if (!event.data.before.exists() || event.data.after.exists()) return;
  }
);

// Wave 4 creation-time coverage: stamp a trusted startedAt on a newly
// created saved game (or scores shell) unless the writer already supplied a
// valid one, and keep retentionBytes exact so the record is queueable.
export async function stampSavedGameStartedAt({ database, uid, gameId, now = Date.now() }) {
  const fence = (await database.ref(`retentionFences/savedPlayGames/${uid}/${gameId}`).get()).val();
  if (fence?.status === "deleted") return { stamped: false, record: null };
  const ref = database.ref(`liveBoards/${uid}/savedPlayGames/${gameId}`);
  let applied = false;
  const tx = await ref.transaction((current) => {
    applied = false;
    if (current === null) return null;
    if (typeof current !== "object" || Array.isArray(current)) return current;
    if (current.gameId !== undefined && current.gameId !== gameId) return current;
    const isFull = current.status === "active" && current.finished === false;
    if (!isFull && !isShellSavedRecord(current)) return current;
    if (current.retentionLifecycleAt || current.retentionSchemaVersion === 2) return current;
    if (current.retentionMigrationVersion === 1 && Number.isSafeInteger(Number(current.retentionMigrationAt))) return current;
    const hasStartedAt = Number.isSafeInteger(Number(current.startedAt)) && Number(current.startedAt) > 0;
    const startedAt = hasStartedAt ? authoritativeTimestamp(current.startedAt, now) : now;
    const probe = pruneEmptyRtdbObjects({ ...current, gameId, startedAt, retentionSchemaVersion: current.retentionSchemaVersion || 1, retentionBytes: 0 }) || { ...current, gameId, startedAt, retentionSchemaVersion: 1, retentionBytes: 0 };
    const size = stampSavedGameRetentionBytes(probe);
    if (size > 400 * 1024) return current;
    if (hasStartedAt && current.gameId === gameId && current.retentionSchemaVersion === probe.retentionSchemaVersion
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
  const sourceRef = db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`);
  let source = (await sourceRef.get()).val();
  const [marker, retentionFence] = await Promise.all([
    db().ref(`managementDeletedPlayGames/${studentUid}/${gameId}`).get(),
    db().ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).get()
  ]);
  if (marker.val()?.status === "deleted" || retentionFence.val()?.status === "deleted" || retentionFence.exists() && source === null
    || !isBoundedGameId(gameId) || !isBoundedSavedPlayGame(source, gameId)) {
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

  const lifecycleAt = authoritativeTimestamp(
    source?.completedAt || source?.leftAt || source?.updatedAt,
    trustedNow,
    validLifecycleTime(source?.startedAt) ? Number(source.startedAt) : 0
  );

  // Convert finished or explicitly LEFT records into canonical compact review records
  // (or immediately delete LEFT games below 30 verified legal plies).
  if ((source?.status === "finished" && source.finished === true && source.retentionSchemaVersion !== 2)
    || (source?.status === "left" && source.finished === false && source.retentionSchemaVersion !== 2)) {
    const targetStatus = source.status === "finished" ? "finished" : "left";
    const disposition = resolveSavedGameLifecycle({ uid: studentUid, gameId, source, targetStatus, now: lifecycleAt });
    const oldGeneration = lifecycleGenerationFor("savedPlayGames", gameId, source);
    const oldQueueKey = oldGeneration ? expiryQueueKey("savedPlayGames", gameId, oldGeneration, studentUid) : null;

    if (disposition.action === "delete-immediately") {
      await withLocalGameMutationLock({ database: db(), uid: studentUid, gameId, waitForReleaseMs: 2_500 }, async () => {
        await db().ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).transaction((curr) => (
          curr?.status === "deleted" ? curr : { status: "deleted", deletedAt: trustedNow, reason: disposition.reason, generation: oldGeneration || `${gameId}:short:${trustedNow}` }
        ), undefined, false);
        const liveSavedPlay = (await db().ref(`liveBoards/${studentUid}/savedPlay/gameId`).get()).val();
        const updates = {
          [`liveBoards/${studentUid}/savedPlayGames/${gameId}`]: null,
          [`users/${studentUid}/playTraining/localGames/${gameId}`]: null,
          [indexPath]: null,
          [directoryPath]: null,
          ...(oldQueueKey ? { [`expiryQueue/${oldQueueKey}`]: null } : {}),
          ...(liveSavedPlay === gameId ? { [`liveBoards/${studentUid}/savedPlay`]: null } : {})
        };
        await db().ref("/").update(updates);
        await db().ref(`users/${studentUid}/playTraining/index`).transaction((curr) => (
          curr?.currentLocalGameId === gameId ? { ...curr, currentLocalGameId: null, updatedAt: trustedNow } : curr
        ), undefined, false);
      });
      return;
    }

    if (disposition.action === "compact-retain") {
      const tx = await sourceRef.transaction((current) => {
        if (current == null) return null;
        if (current.gameId !== gameId || current.status !== source.status) return;
        if (current.retentionSchemaVersion === 2 && current.retentionLifecycleAt) return current;
        const mergedSource = {
          ...current,
          scoresByPly: { ...(source.scoresByPly || {}), ...(current.scoresByPly || {}) }
        };
        const rebuilt = resolveSavedGameLifecycle({ uid: studentUid, gameId, source: mergedSource, targetStatus, now: lifecycleAt });
        return rebuilt.action === "compact-retain" ? rebuilt.reviewRecord : current;
      }, undefined, false);
      if (tx.committed && tx.snapshot.exists()) {
        source = tx.snapshot.val();
        if (oldQueueKey) {
          const newGen = lifecycleGenerationFor("savedPlayGames", gameId, source);
          const newKey = newGen ? expiryQueueKey("savedPlayGames", gameId, newGen, studentUid) : null;
          if (newKey && newKey !== oldQueueKey) {
            await db().ref(`expiryQueue/${oldQueueKey}`).remove();
          }
        }
        // Decision 2: immediately remove redundant localGames record after canonical review verification.
        await withLocalGameMutationLock({ database: db(), uid: studentUid, gameId, waitForReleaseMs: 2_500 }, async () => {
          const liveSavedPlayId = (await db().ref(`liveBoards/${studentUid}/savedPlay/gameId`).get()).val();
          const localSnap = await db().ref(`users/${studentUid}/playTraining/localGames/${gameId}`).get();
          const cleanupUpdates = {};
          if (localSnap.exists()) cleanupUpdates[`users/${studentUid}/playTraining/localGames/${gameId}`] = null;
          if (liveSavedPlayId === gameId) cleanupUpdates[`liveBoards/${studentUid}/savedPlay`] = null;
          if (Object.keys(cleanupUpdates).length) await db().ref("/").update(cleanupUpdates);
          await db().ref(`users/${studentUid}/playTraining/index`).transaction((curr) => (
            curr?.currentLocalGameId === gameId ? { ...curr, currentLocalGameId: null, updatedAt: trustedNow } : curr
          ), undefined, false);
        });
      }
    }
  }

  let boardEmail = source.email || "";
  let boardLabel = source.label || "";
  if (!boardEmail && !boardLabel) {
    const [emailSnap, labelSnap] = await Promise.all([
      db().ref(`liveBoards/${studentUid}/email`).get(),
      db().ref(`liveBoards/${studentUid}/label`).get()
    ]);
    boardEmail = emailSnap.val() || "";
    boardLabel = labelSnap.val() || "";
  }
  const summary = summarizeAdminSavedGame(studentUid, gameId, source, source.updatedAt, boardEmail, boardLabel);
  if (!summary || (Number.isFinite(Number(summary.reviewExpiresAt)) && Number(summary.reviewExpiresAt) > 0 && Number(summary.reviewExpiresAt) <= Date.now())) {
    await db().ref().update({ [indexPath]: null, [directoryPath]: null });
  } else {
    const directoryEntry = {
      gameId,
      finished: source.finished === true,
      status: source.status,
      updatedAt: Number(source.updatedAt || 0),
      moveCount: summary.moveCount
    };
    await db().ref().update({ [indexPath]: summary, [directoryPath]: directoryEntry });
  }
  await refreshSavedGameExpiryQueue(studentUid, gameId, source, db());
});

// Wave 4: scoresByPly mirror writes can create a saved-game shell before (or
// without) the canonical record. Guard against retentionFences to prevent
// delayed writes from resurrecting deleted games.
export const onSavedPlayGameScoresWritten = onValueWritten("/liveBoards/{studentUid}/savedPlayGames/{gameId}/scoresByPly", async (event) => {
  const { studentUid, gameId } = event.params;
  if (!event.data.after.exists()) return;
  const fence = (await db().ref(`retentionFences/savedPlayGames/${studentUid}/${gameId}`).get()).val();
  if (fence?.status === "deleted") {
    await db().ref(`liveBoards/${studentUid}/savedPlayGames/${gameId}`).remove().catch(() => {});
    return;
  }
  const eventTime = Date.parse(event.time);
  const now = Number.isSafeInteger(eventTime) && eventTime > 0 ? eventTime : Date.now();
  const { record } = await stampSavedGameStartedAt({ database: db(), uid: studentUid, gameId, now });
  if (!record) return;
  if (record.retentionSchemaVersion === 2 || record.status === "finished" || record.status === "left") {
    await refreshSavedGameExpiryQueue(studentUid, gameId, record, db());
    return;
  }
  const entry = shellSavedQueueEntry(studentUid, gameId, record);
  if (entry) await db().ref(`expiryQueue/${entry.key}`).set(entry.value);
});

function validLifecycleTime(value) {
  return Number.isSafeInteger(Number(value)) && Number(value) > 0;
}

function stampSavedGameRetentionBytes(record) {
  return stampByteLength(record, record);
}

function verifiedFinishedBoard(record) {
  const replay = countRecordedLegalPlies(record);
  return replay.status === "verified" && replay.isGameOver;
}

function isBoundedGameId(gameId) {
  return typeof gameId === "string" && /^[A-Za-z0-9_:-]{1,128}$/.test(gameId)
    && gameId !== "." && gameId !== "..";
}
