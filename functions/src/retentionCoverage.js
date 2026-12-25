import { RETENTION_MS, sha256 } from "./shared.js";
import { contextFor, eligibleAtFromVerifiedTimestamp, expiryQueueEntryFor,
  expiryQueueKey, lifecycleGenerationFor, roomLifecycleActivityAt } from "./rtdbRetention.js";
import { isBoundedSavedPlayGame, isShellSavedRecord } from "./retentionSchemas.js";

export { isShellSavedRecord };

// Bounded automatic enrollment for records written before retention lifecycle
// triggers/stamps existed. This pass only adds lifecycle stamps where the
// gameplay backfill rules already allow them and writes set-if-absent expiry
// queue entries; it never deletes a source record. Deletion still goes
// through the per-category permanentlyDelete* gates on a later pass.

export const COVERAGE_BUDGET_PER_CATEGORY = 100;
export const COVERAGE_OWNER_PAGE = 25;
export const MUTATION_LOCK_SWEEP_BUDGET = 100;

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const SAFE_ID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const PRESENCE_FRESH_MS = 90_000;
const MAX_SAVED_BYTES = 400 * 1024;
const MAX_LOCAL_BYTES = 512 * 1024;

function validTs(value) {
  const ts = Number(value);
  return Number.isSafeInteger(ts) && ts > 0 ? ts : null;
}
function byteLen(value) { return Buffer.byteLength(JSON.stringify(value), "utf8"); }
function isPlainObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

export function freshPresenceAt(presence, now) {
  const connectionFresh = Object.values(presence?.connections || {}).some((connection) => {
    const lastActive = validTs(connection?.lastActive ?? connection?.lastActiveAt);
    return connection?.online !== false && lastActive !== null
      && lastActive <= now && now - lastActive <= PRESENCE_FRESH_MS;
  });
  if (connectionFresh) return true;
  const own = validTs(presence?.lastActive ?? presence?.lastActiveAt);
  return presence?.online === true && own !== null && own <= now && now - own <= PRESENCE_FRESH_MS;
}

// Fetch one bounded page of children. The RTDB query bounds the response in
// production; keys are additionally sorted/filtered/sliced in memory so the
// unit-test fake (whose query chain returns the full aggregate) behaves the
// same way.
async function pageChildren(database, path, { cursorKey = null, pageSize = 1000, startAtCursor = false } = {}) {
  let query = database.ref(path);
  if (typeof query.orderByKey === "function") query = query.orderByKey();
  if (cursorKey) {
    if (startAtCursor && typeof query.startAt === "function") query = query.startAt(cursorKey);
    else if (typeof query.startAfter === "function") query = query.startAfter(cursorKey);
  }
  if (typeof query.limitToFirst === "function") query = query.limitToFirst(pageSize);
  const snap = await query.get();
  const entries = [];
  if (snap && typeof snap.forEach === "function") {
    snap.forEach((child) => { entries.push([child.key, child.val()]); });
  } else {
    for (const [key, value] of Object.entries(snap?.val?.() || {})) entries.push([key, value]);
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (!cursorKey) return entries;
  return startAtCursor
    ? entries.filter(([key]) => key >= cursorKey)
    : entries.filter(([key]) => key > cursorKey);
}

async function enrollQueueEntry(database, entry) {
  const ref = database.ref(`expiryQueue/${entry.key}`);
  const prior = (await ref.get()).val();
  if (prior) return "exists";
  const tx = await ref.transaction((current) => (current ? current : entry.value), undefined, false);
  return tx.committed ? "enrolled" : "exists";
}

async function hashStamp(database, path, observed, fields) {
  const observedHash = sha256(observed);
  let applied = false;
  const tx = await database.ref(path).transaction((current) => {
    if (current == null) return null;
    if (sha256(current) !== observedHash) { applied = false; return current; }
    applied = true;
    return { ...current, ...fields };
  }, undefined, false);
  return tx.committed && applied;
}

// Stamp a saved-play record the way gameplayBackfill does: existing lifecycle
// stamps win, otherwise a migration stamp at `now`; schema/bytes always fixed
// to the exact serialized size. Returns null when the record is unbounded.
async function stampSavedRecord(database, path, gameId, record, now, { normalizeAbandoned = false } = {}) {
  const clone = structuredClone(record);
  if (clone.gameId === undefined) clone.gameId = gameId;
  if (normalizeAbandoned) {
    if (clone.status === undefined) clone.status = "left";
    if (clone.finished === undefined) clone.finished = false;
  }
  if (clone.retentionSchemaVersion === 2) {
    return byteLen(clone) <= MAX_SAVED_BYTES ? { record: clone, changed: false, fields: {} } : null;
  }
  const lifecycleAt = validTs(clone.retentionLifecycleAt);
  const completedAt = validTs(clone.completedAt);
  const migrationAt = clone.retentionMigrationVersion === 1 ? validTs(clone.retentionMigrationAt) : null;
  if (!lifecycleAt && !migrationAt) {
    if (clone.status === "finished" && clone.finished === true && completedAt) {
      clone.retentionLifecycleAt = completedAt;
    } else {
      clone.retentionMigrationAt = now;
      clone.retentionMigrationVersion = 1;
    }
  }
  clone.retentionSchemaVersion = 1;
  clone.retentionBytes = 0;
  for (let i = 0; i < 4; i += 1) {
    const size = byteLen(clone);
    if (clone.retentionBytes === size) break;
    clone.retentionBytes = size;
  }
  if (byteLen(clone) > MAX_SAVED_BYTES) return null;
  if (sha256(record) === sha256(clone)) return { record: clone, changed: false, fields: {} };
  const fields = {};
  for (const key of ["gameId", "status", "finished", "retentionLifecycleAt", "retentionMigrationAt", "retentionMigrationVersion",
    "retentionSchemaVersion", "retentionBytes"]) {
    if (clone[key] !== undefined && record[key] !== clone[key]) fields[key] = clone[key];
  }
  if (!Object.keys(fields).length) return { record: clone, changed: false, fields };
  const committed = await hashStamp(database, path, record, fields);
  return committed ? { record: clone, changed: true, fields } : null;
}

export function abandonedSavedQueueEntry(uid, gameId, record) {
  if (!isPlainObject(record) || record.gameId !== undefined && record.gameId !== gameId) return null;
  if (![1, 2].includes(record.retentionSchemaVersion)) return null;
  if (!["active", "left"].includes(record.status) || record.finished !== false) return null;
  if (!isBoundedSavedPlayGame(record, gameId)) return null;
  const migrationAt = record.retentionMigrationVersion === 1 ? validTs(record.retentionMigrationAt) : null;
  const lifecycleAt = validTs(record.retentionLifecycleAt);
  const startedAt = validTs(record.startedAt);
  if (record.retentionSchemaVersion === 2 && record.status === "left" && lifecycleAt) {
    const expiresAt = validTs(record.expiresAt) || eligibleAtFromVerifiedTimestamp(validTs(record.leftAt) || lifecycleAt);
    const generation = lifecycleGenerationFor("savedPlayGames", gameId, record);
    const key = generation && expiresAt ? expiryQueueKey("savedPlayGames", gameId, generation, uid) : null;
    if (!key) return null;
    return { key, value: { schemaVersion: 1, category: "savedPlayGames", identity: gameId,
      ownerUid: uid, expiresAt, generation, phase: "retention" } };
  }
  const boundAt = migrationAt || (!lifecycleAt ? startedAt : null);
  if (!boundAt) return null;
  if (lifecycleAt && lifecycleAt !== boundAt) return null;
  if (record.retentionBytes !== undefined && (!Number.isSafeInteger(record.retentionBytes) || record.retentionBytes <= 0
    || record.retentionBytes > MAX_SAVED_BYTES)) return null;
  if (byteLen(record) > MAX_SAVED_BYTES) return null;
  if (migrationAt && Number(record.updatedAt || 0) > migrationAt) return null;
  const generation = lifecycleGenerationFor("savedPlayGames", gameId, record);
  const activityAt = migrationAt
    ? (validTs(record.updatedAt) || migrationAt)
    : (validTs(record.updatedAt) && Number(record.updatedAt) >= boundAt ? Number(record.updatedAt) : boundAt);
  const expiresAt = eligibleAtFromVerifiedTimestamp(activityAt);
  const key = generation && expiresAt ? expiryQueueKey("savedPlayGames", gameId, generation, uid) : null;
  if (!key) return null;
  return { key, value: { schemaVersion: 1, category: "savedPlayGames", identity: gameId,
    ownerUid: uid, expiresAt, generation, phase: "retention" } };
}

function newCounts() { return { scanned: 0, enrolled: 0, alreadyQueued: 0, stamped: 0, skipped: 0, errors: 0 }; }

export function shellSavedQueueEntry(uid, gameId, record) {
  if (!isShellSavedRecord(record) || !UID_RE.test(uid || "") || !SAFE_ID_RE.test(gameId)) return null;
  if (record.gameId !== undefined && record.gameId !== gameId) return null;
  if (![1, 2].includes(record.retentionSchemaVersion)) return null;
  const migrationAt = record.retentionMigrationVersion === 1 ? validTs(record.retentionMigrationAt) : null;
  const lifecycleAt = validTs(record.retentionLifecycleAt);
  const startedAt = validTs(record.startedAt);
  const boundAt = migrationAt || (!lifecycleAt ? startedAt : null);
  if (!boundAt) return null;
  if (lifecycleAt && lifecycleAt !== boundAt) return null;
  if (record.retentionBytes !== undefined && (!Number.isSafeInteger(record.retentionBytes) || record.retentionBytes <= 0
    || record.retentionBytes > MAX_SAVED_BYTES)) return null;
  if (byteLen(record) > MAX_SAVED_BYTES) return null;
  const generation = migrationAt ? `${gameId}:migration:${migrationAt}` : `${gameId}:started:${startedAt}`;
  const expiresAt = eligibleAtFromVerifiedTimestamp(boundAt);
  const key = expiresAt ? expiryQueueKey("savedPlayGames", gameId, generation, uid) : null;
  if (!key) return null;
  return { key, value: { schemaVersion: 1, category: "savedPlayGames", identity: gameId,
    ownerUid: uid, expiresAt, generation, phase: "retention" } };
}

async function processFlat({ database, deadlineAt, cursor, counts, path, pageSize, budget, handle }) {
  const queryCap = pageSize + 5;
  const entries = await pageChildren(database, path, { cursorKey: cursor || null, pageSize: queryCap });
  let lastExamined = null;
  let stopped = false;
  for (const [key, value] of entries) {
    if (counts.scanned >= budget) break;
    if (Date.now() >= deadlineAt) { stopped = true; break; }
    counts.scanned += 1;
    lastExamined = key;
    try { await handle(key, value); } catch { counts.errors += 1; }
  }
  const moreBeyondExamined = entries.length > counts.scanned;
  const exhausted = !stopped && !moreBeyondExamined && entries.length < queryCap;
  if (counts.scanned === 0 && stopped) return { cursor: cursor ?? null, active: false };
  return { cursor: exhausted ? null : (lastExamined ?? cursor ?? null), active: true };
}

async function processTwoLevel({ database, deadlineAt, cursor, counts, parentPath, budget, getChildren, handle }) {
  const cursorComposite = cursor || null;
  const cursorOwner = cursorComposite ? cursorComposite.split("/")[0] : null;
  const owners = await pageChildren(database, parentPath,
    { cursorKey: cursorOwner, pageSize: COVERAGE_OWNER_PAGE, startAtCursor: true });
  const ownersExhausted = owners.length < COVERAGE_OWNER_PAGE;
  let lastExamined = cursorComposite;
  let stopped = false;
  outer: for (const [ownerKey, ownerValue] of owners) {
    const children = getChildren(ownerValue) || {};
    const childIds = Object.keys(children).sort();
    for (const childId of childIds) {
      const composite = `${ownerKey}/${childId}`;
      if (cursorComposite && composite <= cursorComposite) continue;
      if (counts.scanned >= budget) { stopped = true; break outer; }
      if (Date.now() >= deadlineAt) { stopped = true; break outer; }
      counts.scanned += 1;
      lastExamined = composite;
      try { await handle(ownerKey, childId, children[childId], ownerValue); } catch { counts.errors += 1; }
    }
  }
  if (counts.scanned === 0 && stopped) return { cursor: cursorComposite, active: false };
  if (stopped) return { cursor: lastExamined, active: true };
  if (ownersExhausted) return { cursor: null, active: true };
  if (lastExamined === cursorComposite && owners.length) return { cursor: owners.at(-1)[0], active: true };
  return { cursor: lastExamined, active: true };
}

export async function synthesizeMissingRoomHistoryFence(database, roomId, room) {
  if (!SAFE_ID_RE.test(roomId || "") || !isPlainObject(room) || room.pendingEvent) return null;
  let retiredAt = null;
  let retentionGeneration = null;
  if (room.status === "ended") {
    // Mirrors rooms.js markEndedRoomLifecycle: only the verified ended stamp
    // without an existing retention lock generation can be fenced.
    retiredAt = validTs(room.meta?.retentionEndedAt);
    if (!retiredAt || room.meta?.retentionLockGeneration) return null;
    retentionGeneration = `re_${sha256(`${roomId}\nended\n${retiredAt}`).slice(0, 32)}`;
  } else if (["cancelled", "expired", "rejected"].includes(room.status)) {
    const candidates = [roomLifecycleActivityAt(room), validTs(room.meta?.retentionEndedAt),
      validTs(room.meta?.retentionExpiredAt),
      ...Object.values(room.history || {}).map((entry) => validTs(entry?.ts))];
    const verified = candidates.filter(Boolean);
    if (!verified.length) return null;
    retiredAt = Math.max(...verified);
    retentionGeneration = `rh_${sha256(`${roomId}\n${room.status}\n${retiredAt}`).slice(0, 32)}`;
  } else return null;
  const value = { schemaVersion: 1, roomId, status: room.status, retiredAt, retentionGeneration };
  const fenceRef = database.ref(`retentionFences/roomHistory/${roomId}`);
  if ((await fenceRef.get()).val()) return null;
  const tx = await fenceRef.transaction((current) => (current ? current : value), undefined, false);
  return tx.committed && tx.snapshot.val()?.retentionGeneration === retentionGeneration ? value : null;
}

export async function enrollMissingRetentionCoverage({ database, now = Date.now(), deadlineAt = Number.POSITIVE_INFINITY, cursors = {} } = {}) {
  const counts = {};
  const nextCursors = {};
  const presenceCache = new Map();
  const presenceFor = async (uid) => {
    if (!presenceCache.has(uid)) {
      presenceCache.set(uid, (async () => {
        try { return (await database.ref(`presence/${uid}`).get()).val(); } catch { return null; }
      })());
    }
    return presenceCache.get(uid);
  };
  const recordOutcome = (category, outcome) => {
    if (outcome === "enrolled") counts[category].enrolled += 1;
    else if (outcome === "exists") counts[category].alreadyQueued += 1;
    else counts[category].skipped += 1;
  };
  const enroll = async (category, entry) => {
    if (!entry) { counts[category].skipped += 1; return; }
    recordOutcome(category, await enrollQueueEntry(database, entry));
  };

  const runCategory = async (category, runner) => {
    counts[category] = newCounts();
    try {
      const result = await runner();
      if (result?.active) nextCursors[category] = result.cursor ?? null;
    } catch {
      counts[category].errors += 1;
    }
  };

  await runCategory("playInvites", () => processFlat({ database, deadlineAt, cursor: cursors.playInvites,
    counts: counts.playInvites, path: "playInvites", pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1,
    budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (inviteId, record) => {
      const context = await contextFor(database, "playInvites", record, inviteId);
      await enroll("playInvites", expiryQueueEntryFor("playInvites", inviteId, null, record, context));
    } }));

  await runCategory("challenges", () => processTwoLevel({ database, deadlineAt, cursor: cursors.challenges,
    counts: counts.challenges, parentPath: "challenges", budget: COVERAGE_BUDGET_PER_CATEGORY,
    getChildren: (ownerValue) => ownerValue,
    handle: async (targetUid, fromUid, record) => {
      const context = await contextFor(database, "challenges", record, fromUid, targetUid);
      await enroll("challenges", expiryQueueEntryFor("challenges", fromUid, targetUid, record, context));
    } }));

  await runCategory("localGames", () => processTwoLevel({ database, deadlineAt, cursor: cursors.localGames,
    counts: counts.localGames, parentPath: "users", budget: COVERAGE_BUDGET_PER_CATEGORY,
    getChildren: (userValue) => userValue?.playTraining?.localGames,
    handle: async (uid, gameId, source) => {
      const countsFor = counts.localGames;
      if (!UID_RE.test(uid) || !SAFE_ID_RE.test(gameId)) { countsFor.skipped += 1; return; }
      const meta = source?.meta;
      const validLocal = meta?.kind === "local" && meta.gameId === gameId && source.uid === uid
        && ["active", "ended", "abandoned"].includes(meta.status);
      if (!validLocal) { countsFor.skipped += 1; return; }
      const alreadyStamped = meta.retentionSchemaVersion === 1 && typeof meta.retentionGeneration === "string"
        && meta.retentionGeneration.length > 0 && Number.isSafeInteger(meta.retentionBytes)
        && meta.retentionBytes === byteLen(source);
      let record = source;
      if (!alreadyStamped) {
        const presence = await presenceFor(uid);
        const sessionMarkers = Object.keys(source.activeSessions || {}).length > 0;
        const inactive = !sessionMarkers && !(meta.status === "active" && freshPresenceAt(presence, now));
        const lifecycleAt = validTs(meta.retentionCompletedAt)
          || ((meta.retentionGeneration || meta.status === "active") ? validTs(meta.lastActivityAt) : null);
        const canMigrate = inactive && !lifecycleAt
          && (!validTs(meta.retentionMigrationAt) || meta.retentionMigrationVersion === 1);
        const canStampActual = inactive && !!lifecycleAt && !meta.retentionGeneration;
        const hasGenerationLifecycle = inactive && !!lifecycleAt && !!meta.retentionGeneration;
        if (!(canMigrate || canStampActual || hasGenerationLifecycle)) { countsFor.skipped += 1; return; }
        const clone = structuredClone(source);
        if (canMigrate && !validTs(clone.meta.retentionMigrationAt)) {
          const digest = sha256(`${uid}\n${gameId}\n${now}`).slice(0, 24);
          clone.meta.retentionMigrationAt = now;
          clone.meta.retentionMigrationVersion = 1;
          clone.meta.retentionGeneration = `mg_${now}_${digest}`;
        }
        if (canStampActual && !clone.meta.retentionGeneration) {
          const digest = sha256(`${uid}\n${gameId}\n${lifecycleAt}`).slice(0, 24);
          clone.meta.retentionGeneration = `lg_${lifecycleAt}_${digest}`;
        }
        clone.meta.retentionSchemaVersion = 1;
        clone.meta.retentionBytes = 0;
        for (let i = 0; i < 4; i += 1) {
          const size = byteLen(clone);
          if (clone.meta.retentionBytes === size) break;
          clone.meta.retentionBytes = size;
        }
        if (byteLen(clone) > MAX_LOCAL_BYTES) { countsFor.skipped += 1; return; }
        const fields = {};
        for (const key of ["retentionMigrationAt", "retentionMigrationVersion", "retentionGeneration",
          "retentionSchemaVersion", "retentionBytes"]) {
          if (clone.meta[key] !== undefined && source.meta[key] !== clone.meta[key]) fields[key] = clone.meta[key];
        }
        if (Object.keys(fields).length) {
          const path = `users/${uid}/playTraining/localGames/${gameId}`;
          const observedHash = sha256(source);
          let applied = false;
          const tx = await database.ref(path).transaction((current) => {
            if (current == null) return null;
            if (sha256(current) !== observedHash) { applied = false; return current; }
            applied = true;
            return { ...current, meta: { ...(current.meta || {}), ...fields } };
          }, undefined, false);
          if (!tx.committed || !applied) { countsFor.skipped += 1; return; }
          countsFor.stamped += 1;
        }
        record = clone;
      }
      await enroll("localGames", expiryQueueEntryFor("localGames", gameId, uid, record, {}));
    } }));

  await runCategory("savedPlayGames", async () => {
    let cursor = cursors.savedPlayGames ?? null;
    let result = null;
    // One parent page can contain fewer than 25 owners even when more owners
    // remain. Continue bounded owner pages in this run so overdue archives
    // are not left unqueued until the next alternate-day cleanup slot.
    const ownerPageLimit = Math.ceil(COVERAGE_BUDGET_PER_CATEGORY / COVERAGE_OWNER_PAGE);
    for (let page = 0; page < ownerPageLimit; page += 1) {
      result = await processTwoLevel({ database, deadlineAt, cursor,
        counts: counts.savedPlayGames, parentPath: "liveBoards", budget: COVERAGE_BUDGET_PER_CATEGORY,
        getChildren: (board) => board?.savedPlayGames,
        handle: async (uid, gameId, source, board) => {
          const countsFor = counts.savedPlayGames;
          if (!UID_RE.test(uid) || !SAFE_ID_RE.test(gameId) || !isPlainObject(source)) { countsFor.skipped += 1; return; }
          const path = `liveBoards/${uid}/savedPlayGames/${gameId}`;
          if (isShellSavedRecord(source)) {
            const clone = structuredClone(source);
            if (clone.gameId === undefined) clone.gameId = gameId;
            const existingMigrationAt = clone.retentionMigrationVersion === 1 ? validTs(clone.retentionMigrationAt) : null;
            if (!validTs(clone.retentionLifecycleAt) && !existingMigrationAt) {
              clone.retentionMigrationAt = now;
              clone.retentionMigrationVersion = 1;
            }
            clone.retentionSchemaVersion = 1;
            clone.retentionBytes = 0;
            for (let i = 0; i < 4; i += 1) {
              const size = byteLen(clone);
              if (clone.retentionBytes === size) break;
              clone.retentionBytes = size;
            }
            if (byteLen(clone) > MAX_SAVED_BYTES) { countsFor.skipped += 1; return; }
            const fields = {};
            for (const key of ["gameId", "retentionMigrationAt", "retentionMigrationVersion",
              "retentionSchemaVersion", "retentionBytes"]) {
              if (clone[key] !== undefined && source[key] !== clone[key]) fields[key] = clone[key];
            }
            if (Object.keys(fields).length) {
              if (!await hashStamp(database, path, source, fields)) { countsFor.skipped += 1; return; }
              if (sha256(source) !== sha256(clone)) countsFor.stamped += 1;
            }
            await enroll("savedPlayGames", shellSavedQueueEntry(uid, gameId, clone));
            return;
          }
          const isFinished = source.status === "finished" && source.finished === true;
          const isStatuslessFull = source.status === undefined && source.finished === undefined
            && typeof source.fen === "string" && validTs(source.updatedAt) !== null;
          const isAbandoned = (["active", "left"].includes(source.status) && source.finished !== true) || isStatuslessFull;
          if (!isFinished && !isAbandoned) { countsFor.skipped += 1; return; }
          const stamped = await stampSavedRecord(database, path, gameId, source, now, { normalizeAbandoned: isAbandoned });
          if (!stamped) { countsFor.skipped += 1; return; }
          if (stamped.changed) countsFor.stamped += 1;
          const record = stamped.record;
          const migrationAt = record.retentionMigrationVersion === 1
            ? validTs(record.retentionMigrationAt) : validTs(stamped.fields?.retentionMigrationAt);
          // Stamp the singleton resume snapshot when it provably matches this game.
          const singleton = board?.savedPlay;
          if (singleton && singleton.gameId === gameId) {
            let singletonFields = null;
            if (isFinished && singleton.status === "finished" && singleton.finished === true
              && record.status === "finished" && record.finished === true
              && singleton.fen === record.fen
              && Number(singleton.updatedAt) === Number(record.updatedAt)
              && JSON.stringify(singleton.moveHistory || []) === JSON.stringify(record.moveHistory || [])
              && (validTs(record.retentionLifecycleAt) || record.retentionMigrationVersion === 1)) {
              singletonFields = {};
              if (validTs(record.retentionLifecycleAt)) singletonFields.retentionLifecycleAt = record.retentionLifecycleAt;
              else {
                singletonFields.retentionMigrationAt = record.retentionMigrationAt;
                singletonFields.retentionMigrationVersion = 1;
              }
            } else if (isAbandoned && migrationAt && Number(singleton.updatedAt || 0) <= migrationAt) {
              singletonFields = { retentionMigrationAt: migrationAt, retentionMigrationVersion: 1 };
            }
            if (singletonFields) {
              const next = { ...structuredClone(singleton), ...singletonFields, retentionSchemaVersion: 1, retentionBytes: 0 };
              for (let i = 0; i < 4; i += 1) {
                const size = byteLen(next);
                if (next.retentionBytes === size) break;
                next.retentionBytes = size;
              }
              if (byteLen(next) <= MAX_SAVED_BYTES && isBoundedSavedPlayGame(next, gameId)) {
                const fields = {};
                for (const key of ["retentionLifecycleAt", "retentionMigrationAt", "retentionMigrationVersion",
                  "retentionSchemaVersion", "retentionBytes"]) {
                  if (next[key] !== undefined && singleton[key] !== next[key]) fields[key] = next[key];
                }
                if (Object.keys(fields).length) {
                  await hashStamp(database, `liveBoards/${uid}/savedPlay`, singleton, fields);
                }
              }
            }
          }
          if (isFinished || record.retentionSchemaVersion === 2) {
            await enroll("savedPlayGames", expiryQueueEntryFor("savedPlayGames", gameId, uid, record, { now }));
          } else {
            await enroll("savedPlayGames", abandonedSavedQueueEntry(uid, gameId, record));
          }
        }
      });
      if (!result?.active || result.cursor == null
        || counts.savedPlayGames.scanned >= COVERAGE_BUDGET_PER_CATEGORY || Date.now() >= deadlineAt) return result;
      cursor = result.cursor;
    }
    return result;
  });

  await runCategory("studentAnnotations", () => processFlat({ database, deadlineAt, cursor: cursors.studentAnnotations,
    counts: counts.studentAnnotations, path: "boardAnnotations/students",
    pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (uid, record) => {
      await enroll("studentAnnotations", expiryQueueEntryFor("studentAnnotations", uid, uid, record, {}));
    } }));

  await runCategory("roomAnnotations", () => processFlat({ database, deadlineAt, cursor: cursors.roomAnnotations,
    counts: counts.roomAnnotations, path: "boardAnnotations/rooms",
    pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (roomId, record) => {
      const context = await contextFor(database, "roomAnnotations", record, roomId);
      if (!validTs(context.roomRetiredAt) && context.room && !context.room.pendingEvent
        && ["ended", "cancelled", "expired", "rejected"].includes(context.room.status)) {
        context.roomRetiredAt = validTs(context.room.meta?.retentionEndedAt)
          || validTs(context.room.meta?.retentionExpiredAt);
      }
      await enroll("roomAnnotations", expiryQueueEntryFor("roomAnnotations", roomId, null, record, context));
    } }));

  await runCategory("roomHistory", () => processFlat({ database, deadlineAt, cursor: cursors.roomHistory,
    counts: counts.roomHistory, path: "retentionFences/roomHistory",
    pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (roomId, record) => {
      const context = await contextFor(database, "roomHistory", record, roomId);
      await enroll("roomHistory", expiryQueueEntryFor("roomHistory", roomId, null, record, context));
    } }));

  await runCategory("roomLifecycle", () => processFlat({ database, deadlineAt, cursor: cursors.roomLifecycle,
    counts: counts.roomLifecycle, path: "rooms", pageSize: COVERAGE_OWNER_PAGE,
    budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (roomId, record) => {
      // Terminal rooms written before room-history fences existed have no
      // marker, so neither the roomHistory queue nor annotation cleanup can
      // ever cover them. Synthesize the same fence rooms.js would have
      // written (set-if-absent, generation formula mirrored) and enroll.
      const fence = await synthesizeMissingRoomHistoryFence(database, roomId, record);
      if (fence) {
        await enroll("roomHistory", expiryQueueEntryFor("roomHistory", roomId, null, fence,
          { roomRetiredAt: fence.retiredAt, room: record }));
      }
      await enroll("roomLifecycle", expiryQueueEntryFor("roomLifecycle", roomId, null, record, {}));
    } }));

  await runCategory("roomLinks", () => processFlat({ database, deadlineAt, cursor: cursors.roomLinks,
    counts: counts.roomLinks, path: "roomLinks",
    pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
    handle: async (linkId, record) => {
      await enroll("roomLinks", expiryQueueEntryFor("roomLinks", linkId, null, record, {}));
    } }));

  await runCategory("tacticsReview", () => processTwoLevel({ database, deadlineAt, cursor: cursors.tacticsReview,
    counts: counts.tacticsReview, parentPath: "users", budget: COVERAGE_BUDGET_PER_CATEGORY,
    getChildren: (userValue) => userValue?.tacticsReview,
    handle: async (uid, attemptId, record) => {
      await enroll("tacticsReview", expiryQueueEntryFor("tacticsReview", attemptId, uid, record, { now }));
    } }));

  if (Object.keys(nextCursors).length) {
    try {
      await database.ref("retentionRuns/coverageCursors").update(nextCursors);
    } catch {
      for (const category of Object.keys(counts)) counts[category].errors += 1;
    }
  }
  return { counts, cursors: nextCursors };
}

export async function cleanupExpiredMutationLocks({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursor = null } = {}) {
  const counts = { scanned: 0, removed: 0, kept: 0, errors: 0 };
  const cursorComposite = cursor || null;
  const cursorOwner = cursorComposite ? cursorComposite.split("/")[0] : null;
  let owners = [];
  try {
    owners = await pageChildren(database, "retentionLocks/localGames",
      { cursorKey: cursorOwner, pageSize: COVERAGE_OWNER_PAGE, startAtCursor: true });
  } catch {
    counts.errors += 1;
    return { ...counts, cursor: cursorComposite };
  }
  const ownersExhausted = owners.length < COVERAGE_OWNER_PAGE;
  let lastExamined = cursorComposite;
  let stopped = false;
  outer: for (const [uid, locks] of owners) {
    const gameIds = isPlainObject(locks) ? Object.keys(locks).sort() : [];
    for (const gameId of gameIds) {
      const composite = `${uid}/${gameId}`;
      if (cursorComposite && composite <= cursorComposite) continue;
      if (counts.scanned >= MUTATION_LOCK_SWEEP_BUDGET) { stopped = true; break outer; }
      if (Date.now() >= deadlineAt) { stopped = true; break outer; }
      counts.scanned += 1;
      lastExamined = composite;
      const observed = locks[gameId];
      const leaseUntil = observed?.leaseUntil;
      if (!isPlainObject(observed) || !Number.isSafeInteger(Number(leaseUntil)) || Number(leaseUntil) > now) {
        counts.kept += 1;
        continue;
      }
      try {
        let applied = false;
        const tx = await database.ref(`retentionLocks/localGames/${uid}/${gameId}`)
          .transaction((current) => {
            if (current == null) return null;
            if (current.leaseUntil !== leaseUntil || Number(current.leaseUntil) > now) { applied = false; return current; }
            applied = true;
            return null;
          }, undefined, false);
        if (tx.committed && applied) counts.removed += 1;
        else counts.kept += 1;
      } catch {
        counts.errors += 1;
      }
    }
  }
  let nextCursor;
  if (counts.scanned === 0 && stopped) nextCursor = cursorComposite;
  else if (stopped) nextCursor = lastExamined;
  else if (ownersExhausted) nextCursor = null;
  else if (lastExamined === cursorComposite && owners.length) nextCursor = owners.at(-1)[0];
  else nextCursor = lastExamined;
  try {
    await database.ref("retentionRuns/coverageCursors").update({ mutationLocks: nextCursor });
  } catch {
    counts.errors += 1;
  }
  return { ...counts, cursor: nextCursor };
}

export async function cleanupDanglingLocalGameIndexPointers({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursor = null } = {}) {
  const counts = { scanned: 0, cleared: 0, kept: 0, errors: 0 };
  let result;
  try {
    result = await processTwoLevel({ database, deadlineAt, cursor, counts, parentPath: "users",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (userValue) => {
        const gid = userValue?.playTraining?.index?.currentLocalGameId;
        return gid ? { [gid]: userValue.playTraining.index } : {};
      },
      handle: async (uid, gameId, index) => {
        if (!UID_RE.test(uid) || !SAFE_ID_RE.test(gameId)) { counts.kept += 1; return; }
        const basis = validTs(index?.updatedAt) ?? validTs(index?.lastActivityAt);
        if (!basis || now - basis < RETENTION_MS) { counts.kept += 1; return; }
        const exists = (await database.ref(`users/${uid}/playTraining/localGames/${gameId}`).get()).exists();
        if (exists) { counts.kept += 1; return; }
        let applied = false;
        const tx = await database.ref(`users/${uid}/playTraining/index`).transaction((current) => {
          if (current == null) return null;
          if (current.currentLocalGameId !== gameId) { applied = false; return current; }
          applied = true;
          return { ...current, currentLocalGameId: null };
        }, undefined, false);
        if (tx.committed && applied) counts.cleared += 1;
        else counts.kept += 1;
      } });
  } catch {
    counts.errors += 1;
    return { ...counts, cursor };
  }
  if (result.active) {
    try {
      await database.ref("retentionRuns/coverageCursors").update({ localGameIndex: result.cursor ?? null });
    } catch {
      counts.errors += 1;
    }
  }
  return { ...counts, cursor: result.cursor };
}

// Presence connection children left by crashed/closed tabs never receive a
// disconnect write and would otherwise accumulate forever (Decision 6). A
// connection is stale only after far longer than the 90-second freshness
// validity; removal is value-matched so a resumed tab's heartbeat rewrite
// (same child, newer lastActive) is never deleted.
export async function cleanupStalePresenceConnections({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursor = null } = {}) {
  const counts = { scanned: 0, removed: 0, kept: 0, errors: 0 };
  const staleBefore = now - Math.max(RETENTION_MS, 3600000);
  let result;
  try {
    result = await processTwoLevel({ database, deadlineAt, cursor, counts, parentPath: "presence",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (presenceValue) => presenceValue?.connections,
      handle: async (uid, connectionId, connection) => {
        if (!UID_RE.test(uid) || !SAFE_ID_RE.test(connectionId)) { counts.kept += 1; return; }
        const lastActive = validTs(connection?.lastActive ?? connection?.lastActiveAt);
        if (!lastActive || lastActive > staleBefore) { counts.kept += 1; return; }
        const observedHash = sha256(connection);
        let applied = false;
        const tx = await database.ref(`presence/${uid}/connections/${connectionId}`)
          .transaction((current) => {
            if (current == null) return null;
            const currentLastActive = validTs(current.lastActive ?? current.lastActiveAt);
            if (sha256(current) !== observedHash || !currentLastActive || currentLastActive > staleBefore) {
              applied = false;
              return current;
            }
            applied = true;
            return null;
          }, undefined, false);
        if (tx.committed && applied) counts.removed += 1;
        else counts.kept += 1;
      } });
  } catch {
    counts.errors += 1;
    return { ...counts, cursor };
  }
  if (result.active) {
    try {
      await database.ref("retentionRuns/coverageCursors").update({ presenceConnections: result.cursor ?? null });
    } catch {
      counts.errors += 1;
    }
  }
  return { ...counts, cursor: result.cursor };
}

async function removeIfCanonicalAbsent({ database, counts, path, canonicalPath, observed }) {
  if ((await database.ref(canonicalPath).get()).exists()) { counts.kept += 1; return; }
  const observedHash = sha256(observed);
  let applied = false;
  const tx = await database.ref(path).transaction((current) => {
    if (current == null) return null;
    if (sha256(current) !== observedHash) { applied = false; return current; }
    applied = true;
    return null;
  }, undefined, false);
  if (tx.committed && applied) counts.removed += 1;
  else counts.kept += 1;
}

// Derived views (teacher room copies, admin-watch saved-game summaries,
// management directory rows) whose canonical record has been deleted are
// obsolete references (Decisions 11/12). Removal is value-matched and only
// after the canonical absence is verified; a recreated canonical record
// republishes its derived views through the existing triggers.
export async function cleanupStaleRoomReferences({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursors = {} } = {}) {
  const counts = { scanned: 0, removed: 0, kept: 0, errors: 0,
    removedTeacherRooms: 0, removedAdminWatchSavedGames: 0, removedManagementDirectory: 0 };
  const passes = [
    { cursorKey: "staleTeacherRooms", run: () => processTwoLevel({ database, deadlineAt,
      cursor: cursors.staleTeacherRooms, counts, parentPath: "authorization/teacherRooms",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (teacherValue) => teacherValue,
      handle: async (teacherUid, roomId, entry) => {
        const canonicalRoomId = typeof entry?.roomId === "string" ? entry.roomId : roomId;
        if (!UID_RE.test(teacherUid) || !SAFE_ID_RE.test(canonicalRoomId) || !SAFE_ID_RE.test(roomId)) { counts.kept += 1; return; }
        const before = counts.removed;
        await removeIfCanonicalAbsent({ database, counts,
          path: `authorization/teacherRooms/${teacherUid}/${roomId}`, canonicalPath: `rooms/${canonicalRoomId}`, observed: entry });
        if (counts.removed > before) counts.removedTeacherRooms += 1;
      } }) },
    { cursorKey: "staleAdminWatchSavedGames", run: () => processTwoLevel({ database, deadlineAt,
      cursor: cursors.staleAdminWatchSavedGames, counts, parentPath: "adminWatchIndex/savedGames",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (ownerValue) => ownerValue,
      handle: async (uid, gameId, entry) => {
        if (!UID_RE.test(uid) || !SAFE_ID_RE.test(gameId)) { counts.kept += 1; return; }
        const before = counts.removed;
        await removeIfCanonicalAbsent({ database, counts,
          path: `adminWatchIndex/savedGames/${uid}/${gameId}`,
          canonicalPath: `liveBoards/${uid}/savedPlayGames/${gameId}`, observed: entry });
        if (counts.removed > before) counts.removedAdminWatchSavedGames += 1;
      } }) },
    { cursorKey: "staleManagementSavedGames", run: () => processTwoLevel({ database, deadlineAt,
      cursor: cursors.staleManagementSavedGames, counts, parentPath: "managementDirectory/savedPlayGames",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (ownerValue) => ownerValue,
      handle: async (uid, gameId, entry) => {
        if (!UID_RE.test(uid) || !SAFE_ID_RE.test(gameId)) { counts.kept += 1; return; }
        const before = counts.removed;
        await removeIfCanonicalAbsent({ database, counts,
          path: `managementDirectory/savedPlayGames/${uid}/${gameId}`,
          canonicalPath: `liveBoards/${uid}/savedPlayGames/${gameId}`, observed: entry });
        if (counts.removed > before) counts.removedManagementDirectory += 1;
      } }) },
    { cursorKey: "staleManagementInvites", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleManagementInvites, counts, path: "managementDirectory/playInvites",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (inviteId, entry) => {
        if (!SAFE_ID_RE.test(inviteId)) { counts.kept += 1; return; }
        const before = counts.removed;
        await removeIfCanonicalAbsent({ database, counts,
          path: `managementDirectory/playInvites/${inviteId}`, canonicalPath: `playInvites/${inviteId}`, observed: entry });
        if (counts.removed > before) counts.removedManagementDirectory += 1;
      } }) },
    { cursorKey: "staleManagementRooms", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleManagementRooms, counts, path: "managementDirectory/rooms",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (roomId, entry) => {
        if (!SAFE_ID_RE.test(roomId)) { counts.kept += 1; return; }
        const before = counts.removed;
        await removeIfCanonicalAbsent({ database, counts,
          path: `managementDirectory/rooms/${roomId}`, canonicalPath: `rooms/${roomId}`, observed: entry });
        if (counts.removed > before) counts.removedManagementDirectory += 1;
      } }) },
    { cursorKey: "staleUserRooms", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleUserRooms, counts, path: "userRooms",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (uid, entry) => {
        if (!UID_RE.test(uid)) { counts.kept += 1; return; }
        const roomId = typeof entry?.roomId === "string" ? entry.roomId : "";
        if (!SAFE_ID_RE.test(roomId)) { counts.kept += 1; return; }
        await removeIfCanonicalAbsent({ database, counts,
          path: `userRooms/${uid}`, canonicalPath: `rooms/${roomId}`, observed: entry });
      } }) },
    { cursorKey: "staleInviteClaims", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleInviteClaims, counts, path: "playInvitationClaims",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (claimKey, entry) => {
        if (!SAFE_ID_RE.test(claimKey) || !isPlainObject(entry)) { counts.kept += 1; return; }
        const expiresAt = validTs(entry.expiresAt);
        if (!expiresAt || expiresAt > now) { counts.kept += 1; return; }
        const observedHash = sha256(entry);
        const tx = await database.ref(`playInvitationClaims/${claimKey}`).transaction((curr) => (
          curr && sha256(curr) === observedHash && validTs(curr.expiresAt) <= now ? null : curr
        ), undefined, false);
        if (tx.committed && !tx.snapshot.exists()) counts.removed += 1;
        else counts.kept += 1;
      } }) },
    { cursorKey: "staleRoomClaims", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleRoomClaims, counts, path: "playRoomClaims",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (claimKey, entry) => {
        if (!SAFE_ID_RE.test(claimKey) || !isPlainObject(entry)) { counts.kept += 1; return; }
        const expiresAt = validTs(entry.expiresAt);
        const roomId = typeof entry.roomId === "string" ? entry.roomId : "";
        if (expiresAt && expiresAt <= now) {
          const observedHash = sha256(entry);
          const tx = await database.ref(`playRoomClaims/${claimKey}`).transaction((curr) => (
            curr && sha256(curr) === observedHash ? null : curr
          ), undefined, false);
          if (tx.committed && !tx.snapshot.exists()) counts.removed += 1;
          else counts.kept += 1;
          return;
        }
        if (SAFE_ID_RE.test(roomId)) {
          await removeIfCanonicalAbsent({ database, counts,
            path: `playRoomClaims/${claimKey}`, canonicalPath: `rooms/${roomId}`, observed: entry });
        } else counts.kept += 1;
      } }) },
    { cursorKey: "staleAdminTacticsReviews", run: () => processTwoLevel({ database, deadlineAt,
      cursor: cursors.staleAdminTacticsReviews, counts, parentPath: "adminWatchIndex/tacticsReviews",
      budget: COVERAGE_BUDGET_PER_CATEGORY,
      getChildren: (userValue) => userValue,
      handle: async (uid, attemptId, entry) => {
        if (!UID_RE.test(uid) || !SAFE_ID_RE.test(attemptId)) { counts.kept += 1; return; }
        const exp = validTs(entry?.reviewExpiresAt);
        if (exp && exp <= now) {
          const observedHash = sha256(entry);
          const tx = await database.ref(`adminWatchIndex/tacticsReviews/${uid}/${attemptId}`).transaction((curr) => (
            curr && sha256(curr) === observedHash ? null : curr
          ), undefined, false);
          if (tx.committed && !tx.snapshot.exists()) counts.removed += 1;
          else counts.kept += 1;
          return;
        }
        await removeIfCanonicalAbsent({ database, counts,
          path: `adminWatchIndex/tacticsReviews/${uid}/${attemptId}`,
          canonicalPath: `users/${uid}/tacticsReview/${attemptId}`, observed: entry });
      } }) },
    { cursorKey: "staleLegacyPresence", run: () => processFlat({ database, deadlineAt,
      cursor: cursors.staleLegacyPresence, counts, path: "presence",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (uid, entry) => {
        if (!UID_RE.test(uid) || !isPlainObject(entry)) { counts.kept += 1; return; }
        if (entry.connections && Object.keys(entry.connections).length > 0) { counts.kept += 1; return; }
        if (freshPresenceAt(entry, now)) { counts.kept += 1; return; }
        const lastActive = validTs(entry.lastActive ?? entry.lastActiveAt);
        if (!lastActive || lastActive > now - RETENTION_MS) { counts.kept += 1; return; }
        const observedHash = sha256(entry);
        const tx = await database.ref(`presence/${uid}`).transaction((curr) => (
          curr && sha256(curr) === observedHash && (!curr.connections || !Object.keys(curr.connections).length) ? null : curr
        ), undefined, false);
        if (tx.committed && !tx.snapshot.exists()) counts.removed += 1;
        else counts.kept += 1;
      } }) }
  ];
  const nextCursors = {};
  for (const pass of passes) {
    try {
      const result = await pass.run();
      if (result?.active) nextCursors[pass.cursorKey] = result.cursor ?? null;
    } catch {
      counts.errors += 1;
    }
  }
  if (Object.keys(nextCursors).length) {
    try {
      await database.ref("retentionRuns/coverageCursors").update(nextCursors);
    } catch {
      counts.errors += 1;
    }
  }
  return { ...counts, cursors: nextCursors };
}

// Live-board fields are session state cleared at teaching-session end
// (teachingSessions.js). Sessions that ended without that cleanup (closed
// tab, superseded generation) leave the fields behind indefinitely. They
// are obsolete only when the board has been inactive for the full retention
// period AND the owner has no fresh presence; canonical savedPlayGames are
// never touched. A savedPlay snapshot is removed only when a deleted fence
// for its game predates the snapshot, proving it is a leftover copy of an
// already-deleted canonical game rather than resumable state.
const LIVE_BOARD_SESSION_FIELDS = ["fen", "drawings", "lastMove", "lastSan", "lastUci", "moveHistory",
  "page", "roomId", "source", "gameId", "adminAction", "playTraining", "state", "updatedAt"];

export async function cleanupStaleLiveBoardState({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursor = null } = {}) {
  const counts = { scanned: 0, cleared: 0, savedPlayRemoved: 0, studentsIndexRemoved: 0, kept: 0, errors: 0 };
  let result;
  try {
    result = await processFlat({ database, deadlineAt, cursor, counts, path: "liveBoards",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (uid, board) => {
        if (!UID_RE.test(uid) || !isPlainObject(board)) { counts.kept += 1; return; }
        const updatedAt = validTs(board.updatedAt);
        if (!updatedAt || updatedAt > now - RETENTION_MS) { counts.kept += 1; return; }
        const presence = (await database.ref(`presence/${uid}`).get()).val();
        if (freshPresenceAt(presence, now)) { counts.kept += 1; return; }
        let removeSavedPlay = false;
        const snapshot = board.savedPlay;
        if (isPlainObject(snapshot) && SAFE_ID_RE.test(snapshot.gameId || "")) {
          const fence = (await database.ref(`retentionFences/savedPlayGames/${uid}/${snapshot.gameId}`).get()).val();
          const deletedAt = validTs(fence?.deletedAt);
          const snapshotUpdatedAt = validTs(snapshot.updatedAt);
          if (fence?.status === "deleted" && deletedAt && snapshotUpdatedAt && snapshotUpdatedAt <= deletedAt) {
            removeSavedPlay = true;
          }
        }
        let applied = false;
        const tx = await database.ref(`liveBoards/${uid}`).transaction((current) => {
          if (current == null) return null;
          if (validTs(current.updatedAt) !== updatedAt) { applied = false; return current; }
          applied = true;
          const next = { ...current };
          for (const field of LIVE_BOARD_SESSION_FIELDS) delete next[field];
          if (removeSavedPlay) delete next.savedPlay;
          return next;
        }, undefined, false);
        if (tx.committed && applied) {
          counts.cleared += 1;
          if (removeSavedPlay) counts.savedPlayRemoved += 1;
          // Wave 4: the AdminWatch students index is derived session state
          // (fen/lastMove/playTraining snapshot) written from this board.
          // Once the board itself is stale-cleared, remove the derived entry
          // when it still carries the cleared board's activity stamp; a
          // newer index write (fresh mirror activity) keeps it.
          try {
            const indexRef = database.ref(`adminWatchIndex/students/${uid}`);
            const indexValue = (await indexRef.get()).val();
            const indexUpdatedAt = validTs(indexValue?.updatedAt);
            if (isPlainObject(indexValue) && indexUpdatedAt && indexUpdatedAt <= updatedAt) {
              const indexHash = sha256(indexValue);
              const indexTx = await indexRef.transaction((current) => {
                if (current == null) return null;
                if (sha256(current) !== indexHash) return current;
                return null;
              }, undefined, false);
              if (indexTx.committed) counts.studentsIndexRemoved += 1;
            }
          } catch { counts.errors += 1; }
        } else counts.kept += 1;
      } });
  } catch {
    counts.errors += 1;
    return { ...counts, cursor };
  }
  if (result.active) {
    try {
      await database.ref("retentionRuns/coverageCursors").update({ liveBoardState: result.cursor ?? null });
    } catch {
      counts.errors += 1;
    }
  }
  return { ...counts, cursor: result.cursor };
}

const ADMIN_STUDENT_BOARD_ACTIVITY_FIELDS = ["fen", "moveHistory", "playTraining", "state", "page",
  "roomId", "gameId", "source", "drawings", "lastMove", "lastSan", "lastUci"];

export async function cleanupStaleAdminWatchStudents({ database, now = Date.now(),
  deadlineAt = Number.POSITIVE_INFINITY, cursor = null } = {}) {
  const counts = { scanned: 0, removed: 0, removedOrphaned: 0, removedStaleBoard: 0, kept: 0, errors: 0 };
  const staleBefore = now - RETENTION_MS;
  let result;
  try {
    result = await processFlat({ database, deadlineAt, cursor, counts, path: "adminWatchIndex/students",
      pageSize: COVERAGE_BUDGET_PER_CATEGORY + 1, budget: COVERAGE_BUDGET_PER_CATEGORY,
      handle: async (uid, entry) => {
        if (!UID_RE.test(uid) || !isPlainObject(entry) || (entry.uid !== undefined && entry.uid !== uid)) {
          counts.kept += 1; return;
        }
        const entryUpdatedAt = validTs(entry.updatedAt);
        if (!entryUpdatedAt || entryUpdatedAt > staleBefore) { counts.kept += 1; return; }
        const board = (await database.ref(`liveBoards/${uid}`).get()).val();
        let orphaned = false;
        if (isPlainObject(board)) {
          const boardUpdatedAt = validTs(board.updatedAt);
          if (boardUpdatedAt) {
            if (boardUpdatedAt > entryUpdatedAt || boardUpdatedAt > staleBefore) { counts.kept += 1; return; }
          } else if (ADMIN_STUDENT_BOARD_ACTIVITY_FIELDS.some((field) => board[field] !== undefined)) {
            counts.kept += 1; return;
          } else {
            orphaned = true;
          }
        } else {
          orphaned = true;
        }
        const presence = (await database.ref(`presence/${uid}`).get()).val();
        if (freshPresenceAt(presence, now)) { counts.kept += 1; return; }
        const observedHash = sha256(entry);
        let applied = false;
        const tx = await database.ref(`adminWatchIndex/students/${uid}`).transaction((current) => {
          if (current == null) return null;
          if (sha256(current) !== observedHash) { applied = false; return current; }
          applied = true;
          return null;
        }, undefined, false);
        if (tx.committed && applied) {
          counts.removed += 1;
          if (orphaned) counts.removedOrphaned += 1;
          else counts.removedStaleBoard += 1;
        } else counts.kept += 1;
      } });
  } catch {
    counts.errors += 1;
    return { ...counts, cursor };
  }
  if (result.active) {
    try {
      await database.ref("retentionRuns/coverageCursors").update({ adminWatchStudents: result.cursor ?? null });
    } catch {
      counts.errors += 1;
    }
  }
  return { ...counts, cursor: result.cursor };
}
