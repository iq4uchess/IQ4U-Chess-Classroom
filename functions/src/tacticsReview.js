import { onCall, HttpsError } from "firebase-functions/v2/https";
import { db, requireCaller } from "./shared.js";
import { compactTacticsAttemptToReview } from "./retentionLifecycle.js";
import { isBoundedTacticsReview } from "./retentionSchemas.js";
import { refreshTacticsReviewExpiryQueue } from "./rtdbRetention.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const ATTEMPT_ID_RE = /^[A-Za-z0-9_:-]{4,128}$/;

export async function recordTacticsReview({
  database = db(),
  uid,
  attemptId,
  puzzleId,
  rating = null,
  startingFen,
  moves = [],
  result,
  incorrectAttempts = 0,
  solvedDelta = 0,
  incorrectDelta = 0,
  now = Date.now()
}) {
  if (!UID_RE.test(String(uid || "")) || !ATTEMPT_ID_RE.test(String(attemptId || ""))) {
    throw new HttpsError("invalid-argument", "Valid student and attempt identifiers are required.");
  }
  const fence = (await database.ref(`retentionFences/tacticsReview/${uid}/${attemptId}`).get()).val();
  if (fence?.status === "deleted") {
    return { ok: true, saved: false, reason: "deleted-record-fenced" };
  }
  const record = compactTacticsAttemptToReview({
    uid,
    attemptId,
    puzzleId,
    rating,
    startingFen,
    moves,
    result,
    incorrectAttempts,
    solvedDelta,
    incorrectDelta,
    now
  });
  if (!record || !isBoundedTacticsReview(record, attemptId)) {
    throw new HttpsError("invalid-argument", "The Tactics review record exceeds bounds or is invalid.");
  }
  const [emailSnap, labelSnap] = await Promise.all([
    database.ref(`liveBoards/${uid}/email`).get(),
    database.ref(`liveBoards/${uid}/label`).get()
  ]);
  const email = typeof emailSnap.val() === "string" ? emailSnap.val().trim().slice(0, 320) : "";
  const label = typeof labelSnap.val() === "string" ? labelSnap.val().trim().slice(0, 120) : "";
  const moveCount = record.moves ? record.moves.trim().split(/\s+/).filter(Boolean).length : 0;
  const indexEntry = {
    attemptId,
    uid,
    puzzleId: record.puzzleId,
    ...(record.rating !== undefined ? { rating: record.rating } : {}),
    result: record.result,
    solvedDelta: record.score.solvedDelta,
    incorrectDelta: record.score.incorrectDelta,
    incorrectAttempts: record.score.incorrectAttempts,
    accuracy: Number.isFinite(Number(record.score.accuracy)) ? Number(record.score.accuracy) : 0,
    moveCount,
    completedAt: record.completedAt,
    reviewExpiresAt: record.expiresAt,
    ...(email ? { email } : {}),
    ...(label ? { label } : {})
  };
  await database.ref("/").update({
    [`users/${uid}/tacticsReview/${attemptId}`]: record,
    [`adminWatchIndex/tacticsReviews/${uid}/${attemptId}`]: indexEntry
  });
  await refreshTacticsReviewExpiryQueue(uid, attemptId, record, database);
  return { ok: true, saved: true, attemptId, record, indexEntry };
}

export const recordTacticsReviewCallable = onCall({ region: "asia-southeast1", timeoutSeconds: 30 }, async (request) => {
  const uid = requireCaller(request);
  const data = request.data || {};
  return recordTacticsReview({
    uid,
    attemptId: data.attemptId,
    puzzleId: data.puzzleId,
    rating: data.rating ?? null,
    startingFen: data.startingFen,
    moves: data.moves ?? [],
    result: data.result,
    incorrectAttempts: data.incorrectAttempts ?? 0,
    solvedDelta: data.solvedDelta ?? 0,
    incorrectDelta: data.incorrectDelta ?? 0
  });
});
