import { randomUUID } from "node:crypto";
import { HttpsError } from "firebase-functions/v2/https";
import { db } from "./shared.js";

const GATE_LEASE_MS = 5 * 60 * 1000;
const UID_SEGMENT = /^[A-Za-z0-9_:-]{1,128}$/;

/** Shared, short-lived writer fence for challenge creation and management deletion. */
export async function acquireChallengeGate(targetUid, senderUid, owner = randomUUID(), database = db(), { waitForReleaseMs = 0 } = {}) {
  if (!UID_SEGMENT.test(targetUid || "") || !UID_SEGMENT.test(senderUid || "")) {
    throw new HttpsError("invalid-argument", "The challenge gate identity is invalid.");
  }
  const ref = database.ref(`managementGates/challenges/${targetUid}/${senderUid}`);
  const deadline = Date.now() + Math.max(0, waitForReleaseMs);
  let busy = false;
  let tx;
  do {
    const now = Date.now();
    tx = await ref.transaction((current) => {
      busy = false;
      if (current?.expiresAt > now) { busy = true; return; }
      return {
        owner,
        generation: Number(current?.generation || 0) + 1,
        acquiredAt: now,
        expiresAt: now + GATE_LEASE_MS
      };
    }, undefined, false);
    if (tx.committed && tx.snapshot.val()?.owner === owner) break;
    if (!busy || Date.now() >= deadline) {
      throw new HttpsError(busy ? "aborted" : "unavailable", "This challenge is being changed. Retry shortly.");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (true);
  return { ref, owner, generation: tx.snapshot.val().generation };
}

export async function verifyChallengeGate(gate) {
  const current = (await gate.ref.get()).val();
  if (current?.owner !== gate.owner || current?.generation !== gate.generation || current.expiresAt <= Date.now()) {
    throw new HttpsError("aborted", "The challenge write fence expired or changed owners.");
  }
}

export async function releaseChallengeGate(gate) {
  await gate.ref.transaction((current) =>
    current?.owner === gate.owner && current?.generation === gate.generation ? null : current,
  undefined, false);
}
