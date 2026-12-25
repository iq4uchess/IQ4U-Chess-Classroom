import { randomUUID } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./shared.js";

// Retention deletion and every callable writer serialize on this item lock.
// Its lease exceeds the maximum Functions execution time (300 seconds).
export const LOCAL_GAME_MUTATION_LOCK_MS = 6 * 60 * 1000;

async function withMutationLock({ lockRef, waitForReleaseMs = 0 }, work) {
  const owner = randomUUID();
  const deadline = Date.now() + Math.max(0, waitForReleaseMs);
  let busy = false;
  let claim;
  do {
    const claimAt = Date.now();
    claim = await lockRef.transaction((current) => {
      busy = false;
      if (Number(current?.leaseUntil || 0) > claimAt) { busy = true; return; }
      return { owner, leaseUntil: claimAt + LOCAL_GAME_MUTATION_LOCK_MS };
    }, undefined, false);
    if (claim.committed && claim.snapshot.val()?.owner === owner) break;
    if (!busy || Date.now() >= deadline) {
      throw new HttpsError(busy ? "aborted" : "unavailable", "This saved game is being updated. Retry shortly.");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (true);
  try {
    return await work();
  } finally {
    await lockRef.transaction((current) => current?.owner === owner ? null : current, undefined, false);
  }
}

export function withLocalGameMutationLock({ database = db(), uid, gameId, waitForReleaseMs = 0 }, work) {
  return withMutationLock({
    lockRef: database.ref(`retentionLocks/localGames/${uid}/${gameId}`),
    waitForReleaseMs,
  }, work);
}

// Claims that can change the per-student current game serialize through a
// separate lease. Per-game locks still guard snapshots and retention work.
export function withLocalGameIndexMutationLock({ database = db(), uid, waitForReleaseMs = 0 }, work) {
  return withMutationLock({
    lockRef: database.ref(`retentionLocks/localGameIndex/${uid}`),
    waitForReleaseMs,
  }, work);
}
