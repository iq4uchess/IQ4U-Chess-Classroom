import { onValueDeleted } from "firebase-functions/v2/database";
import { db, databaseInstanceId, databaseTriggerRegion } from "./shared.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;

async function releaseDisconnectedAdminBoardLocks(database, adminUid) {
  const locksRootRef = database.ref("boardControlsLocks");
  if (!locksRootRef || typeof locksRootRef.orderByChild !== "function") return 0;
  const locksSnap = await locksRootRef
    .orderByChild("adminUid")
    .equalTo(adminUid)
    .limitToFirst(50)
    .get()
    .catch(() => null);
  if (!locksSnap || !locksSnap.exists()) return 0;
  let cleared = 0;
  const studentUids = [];
  locksSnap.forEach((child) => { if (child.key) studentUids.push(child.key); });
  await Promise.all(studentUids.map(async (studentUid) => {
    const tx = await database.ref(`boardControlsLocks/${studentUid}`).transaction((current) => {
      if (!current || typeof current !== "object" || current.adminUid !== adminUid) return current;
      return null;
    }, undefined, false);
    if (tx.committed && !tx.snapshot.exists()) cleared += 1;
  }));
  return cleared;
}

/** Drop the aggregate presence row after the last per-tab connection is gone. */
export const removeEmptyPresenceAfterDisconnect = onValueDeleted({
  ref: "/presence/{uid}/connections/{connectionId}",
  instance: databaseInstanceId(),
  region: databaseTriggerRegion(),
  retry: true
}, async (event) => {
  const { uid } = event.params;
  if (!UID_RE.test(uid)) return { removed: false, reason: "invalid-uid" };
  const presenceRef = db().ref(`presence/${uid}`);
  const result = await presenceRef.transaction((current) => {
    if (!current) return current;
    if (Object.keys(current.connections || {}).length) return current;
    return null;
  }, undefined, false);
  const removed = result.committed && !result.snapshot.exists();
  const clearedLocks = removed || !result.snapshot.exists()
    ? await releaseDisconnectedAdminBoardLocks(db(), uid)
    : 0;
  return { removed, clearedLocks, reason: "last-connection-removed" };
});

export async function removeEmptyPresenceAfterDisconnectHandler({ database, uid }) {
  if (!UID_RE.test(String(uid || ""))) return { removed: false, reason: "invalid-uid" };
  const presenceRef = database.ref(`presence/${uid}`);
  const result = await presenceRef.transaction((current) => {
    if (!current) return current;
    if (Object.keys(current.connections || {}).length) return current;
    return null;
  }, undefined, false);
  const removed = result.committed && !result.snapshot.exists();
  const clearedLocks = removed || !result.snapshot.exists()
    ? await releaseDisconnectedAdminBoardLocks(database, uid)
    : 0;
  return { removed, clearedLocks, reason: "last-connection-removed" };
}
