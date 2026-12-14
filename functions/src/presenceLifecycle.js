import { onValueDeleted } from "firebase-functions/v2/database";
import { db, databaseInstanceId, databaseTriggerRegion } from "./shared.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;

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
  return { removed: result.committed && !result.snapshot.exists(), reason: "last-connection-removed" };
});

export async function removeEmptyPresenceAfterDisconnectHandler({ database, uid }) {
  if (!UID_RE.test(String(uid || ""))) return { removed: false, reason: "invalid-uid" };
  const presenceRef = database.ref(`presence/${uid}`);
  const result = await presenceRef.transaction((current) => {
    if (!current) return current;
    if (Object.keys(current.connections || {}).length) return current;
    return null;
  }, undefined, false);
  return { removed: result.committed && !result.snapshot.exists(), reason: "last-connection-removed" };
}
