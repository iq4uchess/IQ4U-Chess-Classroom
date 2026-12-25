import { createHash } from "node:crypto";
import { expiryQueueEntryFor } from "./rtdbRetention.js";
import { RETENTION_MS } from "./shared.js";
import { summarizeAdminSavedGame, summarizeAdminStudent } from "./adminWatchIndex.js";

const UID_RE = /^[A-Za-z0-9_:-]{1,128}$/;
const timestamp = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null;
const MIGRATION_GRACE_MS = RETENTION_MS;

function byteLength(value) {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/**
 * Build a bounded, non-destructive backfill patch from one page of already-read
 * records. Existing server lifecycle markers win; otherwise an inactive row
 * receives an explicitly tagged, rollout-time migration grace deadline.
 */
export function planGameplayBackfillPage({ users = {}, liveBoards = {}, presence = {}, migrationAt, now = Date.now(), maxRecords = 250 } = {}) {
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 1000) {
    throw new RangeError("maxRecords must be between 1 and 1000");
  }
  migrationAt = timestamp(migrationAt);
  if (!migrationAt || migrationAt > now) throw new TypeError("A verified migrationAt timestamp at or before now is required");
  const updates = {};
  const counts = { scanned: 0, queued: 0, indexed: 0, metadataUpdated: 0, migrationStamped: 0,
    activeProtected: 0, unverifiedLifecycle: 0, oversized: 0 };
  const consider = (category, identity, ownerUid, record) => {
    counts.scanned += 1;
    if (counts.scanned > maxRecords) throw new RangeError("page exceeds maxRecords");
    const entry = expiryQueueEntryFor(category, identity, ownerUid, record, { now });
    if (entry) {
      updates[`expiryQueue/${entry.key}`] = entry.value;
      counts.queued += 1;
    } else if (category === "savedPlayGames" && (record?.status === "finished" || record?.finished === true)) {
      if (byteLength(record) > 400 * 1024) counts.oversized += 1;
    }
  };

  for (const [uid, user] of Object.entries(users)) {
    if (!UID_RE.test(uid)) continue;
    const games = user?.playTraining?.localGames || {};
    for (const [gameId, source] of Object.entries(games)) {
      let game = source;
      const lifecycleAt = timestamp(source?.meta?.retentionCompletedAt)
        || (source?.meta?.retentionGeneration ? timestamp(source?.meta?.lastActivityAt) : null);
      const sessionMarkers = Object.keys(source?.activeSessions || {}).length > 0;
      const activeStatus = source?.meta?.status === "active";
      const accountPresence = presence[uid] || {};
      const freshPresence = Object.values(accountPresence.connections || {}).some((connection) => {
        const lastActive = timestamp(connection?.lastActive);
        return connection?.online !== false && lastActive && lastActive <= now && now - lastActive <= 90_000;
      }) || (accountPresence.online === true && timestamp(accountPresence.lastActive) <= now
        && now - Number(accountPresence.lastActive) <= 90_000);
      const inactive = !sessionMarkers && !(activeStatus && freshPresence);
      const validLocal = source?.meta?.kind === "local" && source?.meta?.gameId === gameId && source?.uid === uid
        && ["active", "ended", "abandoned"].includes(source?.meta?.status);
      const canMigrate = validLocal && inactive && !lifecycleAt
        && (!source?.meta?.retentionMigrationAt || source.meta.retentionMigrationVersion === 1);
      const canStampActualLifecycle = validLocal && inactive && !!lifecycleAt
        && !(typeof source?.meta?.retentionGeneration === "string" && source.meta.retentionGeneration.length);
      const migrationTimestamp = timestamp(source?.meta?.retentionMigrationAt) || migrationAt;
      if (canMigrate || canStampActualLifecycle || (validLocal && inactive && lifecycleAt && source?.meta?.retentionGeneration)) {
        game = structuredClone(source);
        if (canMigrate && !timestamp(game.meta.retentionMigrationAt)) {
          const digest = createHash("sha256").update(`${uid}\n${gameId}\n${migrationTimestamp}`).digest("hex").slice(0, 24);
          game.meta.retentionMigrationAt = migrationTimestamp;
          game.meta.retentionMigrationVersion = 1;
          game.meta.retentionGeneration = `mg_${migrationTimestamp}_${digest}`;
          updates[`users/${uid}/playTraining/localGames/${gameId}/meta/retentionMigrationAt`] = migrationTimestamp;
          updates[`users/${uid}/playTraining/localGames/${gameId}/meta/retentionMigrationVersion`] = 1;
          updates[`users/${uid}/playTraining/localGames/${gameId}/meta/retentionGeneration`] = game.meta.retentionGeneration;
          counts.migrationStamped += 1;
        }
        if (canStampActualLifecycle && !game.meta.retentionGeneration) {
          const digest = createHash("sha256").update(`${uid}\n${gameId}\n${lifecycleAt}`).digest("hex").slice(0, 24);
          game.meta.retentionGeneration = `lg_${lifecycleAt}_${digest}`;
          updates[`users/${uid}/playTraining/localGames/${gameId}/meta/retentionGeneration`] = game.meta.retentionGeneration;
        }
        game.meta.retentionSchemaVersion = 1;
        game.meta.retentionBytes = 0;
        for (let index = 0; index < 4; index += 1) {
          const size = byteLength(game);
          if (game.meta.retentionBytes === size) break;
          game.meta.retentionBytes = size;
        }
        if (byteLength(game) <= 512 * 1024) {
          const metaPath = `users/${uid}/playTraining/localGames/${gameId}/meta`;
          if (source.meta?.retentionSchemaVersion !== 1) updates[`${metaPath}/retentionSchemaVersion`] = 1;
          if (source.meta?.retentionBytes !== game.meta.retentionBytes) updates[`${metaPath}/retentionBytes`] = game.meta.retentionBytes;
          if (source.meta?.retentionGeneration !== game.meta.retentionGeneration) updates[`${metaPath}/retentionGeneration`] = game.meta.retentionGeneration;
          if (source.meta?.retentionSchemaVersion !== 1 || source.meta?.retentionBytes !== game.meta.retentionBytes
            || source.meta?.retentionGeneration !== game.meta.retentionGeneration) counts.metadataUpdated += 1;
        } else {
          game = source;
          counts.oversized += 1;
        }
      } else if (sessionMarkers || (activeStatus && freshPresence)) {
        counts.activeProtected += 1;
      } else if (!lifecycleAt && !timestamp(source?.meta?.retentionMigrationAt)) {
        counts.unverifiedLifecycle += 1;
      }
      consider("localGames", gameId, uid, game);
    }
  }
  for (const [uid, board] of Object.entries(liveBoards)) {
    if (!UID_RE.test(uid)) continue;
    const savedGames = board?.savedPlayGames || {};
    const compact = {};
    const preparedGames = {};
    for (const [gameId, source] of Object.entries(savedGames)) {
      let game = source;
      if (source?.retentionSchemaVersion === 2) {
        preparedGames[gameId] = game;
        consider("savedPlayGames", gameId, uid, game);
        const summary = summarizeAdminSavedGame(uid, gameId, game, board.updatedAt, board.email, board.label);
        if (summary) compact[gameId] = summary;
        continue;
      }
      const validFinished = source?.status === "finished" && source?.finished === true;
      const actualCompletionAt = timestamp(source?.retentionLifecycleAt);
      const migrationTimestamp = timestamp(source?.retentionMigrationAt) || migrationAt;
      if (validFinished && (actualCompletionAt || !source?.retentionMigrationAt)) {
        game = structuredClone(source);
        if (!actualCompletionAt && !timestamp(game.retentionMigrationAt)) {
          game.retentionMigrationAt = migrationTimestamp;
          game.retentionMigrationVersion = 1;
          updates[`liveBoards/${uid}/savedPlayGames/${gameId}/retentionMigrationAt`] = migrationTimestamp;
          updates[`liveBoards/${uid}/savedPlayGames/${gameId}/retentionMigrationVersion`] = 1;
          counts.migrationStamped += 1;
        }
        game.retentionSchemaVersion = 1;
        game.retentionBytes = 0;
        for (let index = 0; index < 4; index += 1) {
          const size = byteLength(game);
          if (game.retentionBytes === size) break;
          game.retentionBytes = size;
        }
        if (byteLength(game) <= 400 * 1024) {
          const basePath = `liveBoards/${uid}/savedPlayGames/${gameId}`;
          if (source.retentionSchemaVersion !== 1) updates[`${basePath}/retentionSchemaVersion`] = 1;
          if (source.retentionBytes !== game.retentionBytes) updates[`${basePath}/retentionBytes`] = game.retentionBytes;
          if (source.retentionSchemaVersion !== 1 || source.retentionBytes !== game.retentionBytes) counts.metadataUpdated += 1;
        } else {
          game = source;
          counts.oversized += 1;
        }
      }
      preparedGames[gameId] = game;
      consider("savedPlayGames", gameId, uid, game);
      const summary = summarizeAdminSavedGame(uid, gameId, game, board.updatedAt, board.email, board.label);
      if (summary) {
          const reviewLifecycleAt = timestamp(game?.retentionLifecycleAt)
            || (game?.retentionMigrationVersion === 1 ? timestamp(game.retentionMigrationAt) : null);
          summary.reviewExpiresAt = reviewLifecycleAt ? reviewLifecycleAt + MIGRATION_GRACE_MS : null;
        compact[gameId] = summary;
      }
    }
    const singleton = board?.savedPlay;
    const singletonGame = singleton?.gameId ? preparedGames[singleton.gameId] : null;
    const singletonMatches = singleton && singletonGame && singleton.status === "finished" && singleton.finished === true
      && singletonGame.status === "finished" && singletonGame.finished === true
      && singleton.fen === singletonGame.fen && Number(singleton.updatedAt) === Number(singletonGame.updatedAt)
      && JSON.stringify(singleton.moveHistory || []) === JSON.stringify(singletonGame.moveHistory || []);
    if (singletonMatches && (timestamp(singletonGame.retentionLifecycleAt)
      || singletonGame.retentionMigrationVersion === 1)) {
      const next = structuredClone(singleton);
      if (timestamp(singletonGame.retentionLifecycleAt)) next.retentionLifecycleAt = singletonGame.retentionLifecycleAt;
      else {
        next.retentionMigrationAt = singletonGame.retentionMigrationAt;
        next.retentionMigrationVersion = 1;
      }
      next.retentionSchemaVersion = 1;
      next.retentionBytes = 0;
      for (let index = 0; index < 4; index += 1) {
        const size = byteLength(next);
        if (next.retentionBytes === size) break;
        next.retentionBytes = size;
      }
      if (byteLength(next) <= 400 * 1024) {
        const basePath = `liveBoards/${uid}/savedPlay`;
        for (const field of ["retentionLifecycleAt", "retentionMigrationAt", "retentionMigrationVersion", "retentionSchemaVersion", "retentionBytes"]) {
          if (next[field] !== undefined && singleton[field] !== next[field]) updates[`${basePath}/${field}`] = next[field];
        }
        if (["retentionLifecycleAt", "retentionMigrationAt", "retentionMigrationVersion", "retentionSchemaVersion", "retentionBytes"]
          .some((field) => singleton[field] !== next[field])) counts.metadataUpdated += 1;
      } else counts.oversized += 1;
    }
    // Rebuild only compact indexes. The full saved game remains at its existing
    // canonical path; this never copies or archives gameplay.
    const studentSummary = summarizeAdminStudent(uid, board);
    if (Object.keys(studentSummary).length > 1) updates[`adminWatchIndex/students/${uid}`] = studentSummary;
    if (Object.keys(compact).length) updates[`adminWatchIndex/savedGames/${uid}`] = compact;
    if (Object.keys(compact).length || Object.keys(studentSummary).length > 1) counts.indexed += 1;
  }
  return { updates, counts, generatedAt: now };
}

/** Apply one reviewed page atomically, only against an explicitly configured emulator. */
function readPath(root, path) {
  return path.split("/").reduce((value, key) => value == null ? undefined : value[key], root);
}

function sameValue(left, right) {
  if (Object.is(left, right)) return true;
  if (left == null || right == null || typeof left !== "object" || typeof right !== "object") return false;
  return JSON.stringify(left) === JSON.stringify(right);
}

export async function applyGameplayBackfillPage({ database, plan, current, env = process.env } = {}) {
  if (!env.FIREBASE_DATABASE_EMULATOR_HOST || !database?.ref || !plan?.updates) {
    throw new Error("Gameplay backfill writes are restricted to an RTDB emulator.");
  }
  if (!current || typeof current !== "object") {
    throw new TypeError("A bounded current snapshot is required to make backfill writes idempotent");
  }
  const entries = Object.entries(plan.updates).filter(([path, value]) => !sameValue(readPath(current, path), value));
  if (entries.length > 1000 || byteLength(plan.updates) > 900 * 1024) {
    throw new RangeError("Backfill patch exceeds the bounded page limit");
  }
  if (!entries.length) return { applied: 0, skipped: Object.keys(plan.updates).length };
  await database.ref().update(Object.fromEntries(entries));
  return { applied: entries.length, skipped: Object.keys(plan.updates).length - entries.length };
}
