import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { applicationDefault, initializeApp, deleteApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

// One-time, record-scoped game-data removal. It intentionally does not import
// or enable the expiry scheduler. A dry run stores only exact paths and hashes;
// apply requires the reviewed plan hash and writer quiescence.
const PROJECT_ID = "iq-4u-chess-classroom";
const DATABASE_URL = "https://iq-4u-chess-classroom-default-rtdb.asia-southeast1.firebasedatabase.app";
const PAGE_SIZE = 20;
const MAX_PATHS_PER_UPDATE = 150;
const MAX_UPDATE_BYTES = 512 * 1024;
const PRESENCE_ACTIVE_WINDOW_MS = 90 * 1000;

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  return i < 0 ? fallback : process.argv[i + 1] || fallback;
}
const apply = process.argv.includes("--apply");
const writersQuiesced = process.argv.includes("--writers-quiesced");
const noActiveGamesConfirmed = process.argv.includes("--no-active-games-confirmed");
const projectId = arg("--project", PROJECT_ID);
if (projectId !== PROJECT_ID) throw new Error(`Refusing project ${projectId}; expected ${PROJECT_ID}.`);
if (process.env.FIREBASE_DATABASE_EMULATOR_HOST) throw new Error("Emulator host is set; refusing this production-only script.");
if (apply && !writersQuiesced) throw new Error("Apply requires --writers-quiesced after the operator has stopped and drained all relevant writers.");

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}
function sha256(value) { return createHash("sha256").update(value).digest("hex"); }
function byteLength(value) { return Buffer.byteLength(canonicalJson(value), "utf8"); }
function safePath(path) {
  return typeof path === "string" && path.length > 0 && !path.startsWith("/") && !path.endsWith("/")
    && path.split("/").every((part) => part && !/[.#$\[\]]/.test(part));
}
async function writeLine(stream, value) {
  if (!stream.write(`${JSON.stringify(value)}\n`)) await once(stream, "drain");
}
async function finishStream(stream) {
  stream.end();
  await once(stream, "finish");
}
async function fileHash(path) {
  const { createReadStream } = await import("node:fs");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

const credential = applicationDefault();
const app = initializeApp({ projectId: PROJECT_ID, databaseURL: DATABASE_URL, credential }, `one-time-game-cleanup-${Date.now()}`);
const database = getDatabase(app);
let accessToken = null;
let accessTokenAt = 0;
async function getAccessToken() {
  if (!accessToken || Date.now() - accessTokenAt > 45 * 60 * 1000) {
    const token = await credential.getAccessToken();
    accessToken = token.access_token;
    accessTokenAt = Date.now();
  }
  return accessToken;
}

// RTDB's shallow REST response returns keys without downloading unrelated
// subtrees. Record contents and all writes still use the Firebase Admin SDK.
async function childKeys(path) {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${DATABASE_URL}/${encoded}.json?shallow=true`, {
    headers: { Authorization: `Bearer ${await getAccessToken()}` }
  });
  if (!response.ok) throw new Error(`RTDB key listing failed (${response.status}) at ${path}.`);
  const value = await response.json();
  return value && typeof value === "object" ? Object.keys(value).sort() : [];
}
async function forEachKey(path, callback) {
  const allKeys = await childKeys(path);
  for (let offset = 0; offset < allKeys.length; offset += PAGE_SIZE) {
    for (const key of allKeys.slice(offset, offset + PAGE_SIZE)) await callback(key);
  }
}

const tag = new Date().toISOString().replace(/[:.]/g, "-");
const defaultOutputDir = join(process.env.LOCALAPPDATA || tmpdir(), "IQ4U", `rtdb-game-cleanup-${tag}`);
const outputDir = arg("--output-dir", defaultOutputDir);
const planPath = arg("--plan", join(outputDir, "delete-plan.jsonl"));
const manifestPath = join(outputDir, "manifest.json");
const pathsPath = join(outputDir, "deletion-paths.txt");

if (apply) {
  const approval = arg("--approval", "");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  if (manifest.schemaVersion !== 1 || manifest.projectId !== PROJECT_ID || manifest.databaseUrl !== DATABASE_URL || manifest.mode !== "dry-run") {
    throw new Error("Plan manifest does not match the pinned production project/database or is not a dry-run.");
  }
  const actualPlanHash = await fileHash(planPath);
  if (actualPlanHash !== manifest.planSha256 || approval !== manifest.planSha256) {
    throw new Error("Approval hash mismatch. Review the exact deletion list and approve its current SHA-256 before retrying.");
  }
  if (manifest.safety.recentPresenceRecords || manifest.safety.activeLocalSessionMarkers || manifest.safety.recentLocalActivity48h
    || ((manifest.safety.activeLocalStatusRecords || manifest.safety.activeRoomRecords || manifest.safety.pendingRoomRecords)
      && !noActiveGamesConfirmed)
    || manifest.safety.pendingInvitations || manifest.safety.pendingChallenges) {
    throw new Error("The approved dry-run found online users, active sessions, or unresolved game activity. Stop all relevant writers and make a new plan after quiescence.");
  }

  const { createReadStream } = await import("node:fs");
  const readline = await import("node:readline");
  const groups = [];
  const rl = readline.createInterface({ input: createReadStream(planPath), crlfDelay: Infinity });
  for await (const line of rl) if (line) groups.push(JSON.parse(line));
  const pending = [];
  for (const group of groups) {
    let found = 0;
    let absent = 0;
    for (const entry of group.paths) {
      const snapshot = await database.ref(entry.path).get();
      if (!snapshot.exists()) absent += 1;
      else if (sha256(canonicalJson(snapshot.val())) === entry.sha256) found += 1;
      else throw new Error(`Record changed since path inventory at ${entry.path}; no deletion was started.`);
    }
    if (absent && found) throw new Error(`Partially changed reference group ${group.groupId}; no deletion was started.`);
    if (found) pending.push(group);
  }

  let batch = {};
  let batchPaths = 0;
  let batchBytes = 0;
  let deletedGroups = 0;
  let deletedPaths = 0;
  const flush = async () => {
    if (!batchPaths) return;
    await database.ref("/").update(batch);
    deletedGroups += 1;
    deletedPaths += batchPaths;
    batch = {};
    batchPaths = 0;
    batchBytes = 0;
  };
  for (const group of pending) {
    const groupBytes = group.paths.reduce((sum, entry) => sum + Buffer.byteLength(entry.path, "utf8") + 8, 0);
    if (group.paths.length > MAX_PATHS_PER_UPDATE || groupBytes > MAX_UPDATE_BYTES) {
      throw new Error(`Atomic group exceeds the configured batch bound: ${group.groupId}.`);
    }
    if (batchPaths && (batchPaths + group.paths.length > MAX_PATHS_PER_UPDATE || batchBytes + groupBytes > MAX_UPDATE_BYTES)) await flush();
    for (const entry of group.paths) {
      if (!safePath(entry.path) || Object.hasOwn(batch, entry.path)) throw new Error(`Invalid or duplicate path ${entry.path}.`);
      batch[entry.path] = null;
    }
    batchPaths += group.paths.length;
    batchBytes += groupBytes;
  }
  await flush();
  await writeFile(join(outputDir, "apply-result.json"), JSON.stringify({ projectId: PROJECT_ID, databaseUrl: DATABASE_URL,
    planSha256: manifest.planSha256, completedAt: new Date().toISOString(), atomicBatches: deletedGroups, deletedPaths }, null, 2));
  console.log(JSON.stringify({ mode: "apply", projectId: PROJECT_ID, planSha256: manifest.planSha256,
    atomicBatches: deletedGroups, deletedPaths, resultFile: join(outputDir, "apply-result.json") }));
  await deleteApp(app);
  process.exit(0);
}

await mkdir(outputDir, { recursive: true });
const pathStream = createWriteStream(pathsPath, { flags: "wx" });
const groups = new Map();
const seenPaths = new Set();
const primaryCategories = ["localGames", "savedGames", "savedPlay", "rooms", "playInvites", "challenges", "studentAnnotations", "roomAnnotations"];
const primaryCounts = Object.fromEntries(primaryCategories.map((category) => [category, 0]));
const primaryBytes = Object.fromEntries(primaryCategories.map((category) => [category, 0]));
const safety = { onlinePresenceRecords: 0, recentPresenceRecords: 0, stalePresenceRecords: 0,
  activeLocalStatusRecords: 0, activeLocalSessionMarkers: 0, recentLocalActivity48h: 0,
  activeRoomRecords: 0, pendingRoomRecords: 0, pendingInvitations: 0, pendingChallenges: 0, unverifiableActivityRecords: 0 };
const records = { localGames: new Map(), savedGames: new Map(), rooms: new Map(), invites: new Map(), challenges: new Map(), studentAnnotations: new Set(), roomAnnotations: new Set() };
function getGroup(groupId, category) {
  if (!groups.has(groupId)) groups.set(groupId, { groupId, category, paths: [] });
  return groups.get(groupId);
}
async function addPath(path, groupId, category, role, value) {
  if (value === null || value === undefined) return false;
  if (!safePath(path)) throw new Error(`Unsafe RTDB path from data: ${path}`);
  if (seenPaths.has(path)) return false;
  seenPaths.add(path);
  const serialized = canonicalJson(value);
  const size = Buffer.byteLength(serialized, "utf8");
  const hash = sha256(serialized);
  const group = getGroup(groupId, category);
  group.paths.push({ path, role, bytes: size, sha256: hash });
  await writeLine(pathStream, path);
  if (role === "canonical") {
    primaryCounts[category] = Number(primaryCounts[category] || 0) + 1;
    primaryBytes[category] = Number(primaryBytes[category] || 0) + size;
  }
  return true;
}
async function addExistingPath(path, groupId, category, role = "reference") {
  const snapshot = await database.ref(path).get();
  if (snapshot.exists()) await addPath(path, groupId, category, role, snapshot.val());
}
async function scanRecords(path, category, keyToMeta, callback) {
  await forEachKey(path, async (key) => {
    const recordPath = `${path}/${key}`;
    const value = (await database.ref(recordPath).get()).val();
    if (value == null) return;
    const meta = keyToMeta(key, value);
    const groupId = `${category}:${meta.groupKey || key}`;
    await addPath(recordPath, groupId, category, "canonical", value);
    if (meta.unverifiable) safety.unverifiableActivityRecords += 1;
    if (meta.active) safety[meta.active] += 1;
    if (meta.pending) safety[meta.pending] += 1;
    if (meta.localStatusActive) safety.activeLocalStatusRecords += 1;
    if (meta.localRecentActivity) safety.recentLocalActivity48h += 1;
    if (meta.pendingRoom) safety.pendingRoomRecords += 1;
    await callback?.({ key, value, path: recordPath, groupId, ...meta });
  });
}

try {
  // Treat any online client as a possible RTDB writer; this is a conservative
  // stop signal only while its application heartbeat remains fresh. The
  // 90-second threshold matches the app's online-peer liveness check.
  await forEachKey("presence", async (uid) => {
    const row = (await database.ref(`presence/${uid}`).get()).val();
    if (row?.online !== true) return;
    safety.onlinePresenceRecords += 1;
    if (Number(row.lastActive || 0) >= Date.now() - PRESENCE_ACTIVE_WINDOW_MS) safety.recentPresenceRecords += 1;
    else safety.stalePresenceRecords += 1;
  });

  // User-owned local games.
  await forEachKey("users", async (uid) => {
    await scanRecords(`users/${uid}/playTraining/localGames`, "localGames", (gameId, value) => {
      const status = value?.meta?.status;
      const sessions = value?.activeSessions && typeof value.activeSessions === "object" ? Object.keys(value.activeSessions).length : 0;
      const lastActivityAt = Number(value?.meta?.lastActivityAt || 0);
      return { groupKey: `${uid}/${gameId}`, uid, recordId: gameId,
        active: sessions ? "activeLocalSessionMarkers" : null,
        localStatusActive: status === "active",
        localRecentActivity: lastActivityAt > Date.now() - 48 * 60 * 60 * 1000,
        unverifiable: !["active", "ended", "abandoned"].includes(status) ? true : false };
    }, async ({ key, value, uid, groupId }) => {
      records.localGames.set(`${uid}\u0000${key}`, { uid, key, groupId });
      const currentGameId = await database.ref(`users/${uid}/playTraining/index/currentLocalGameId`).get();
      if (currentGameId.val() === key) {
        await addPath(`users/${uid}/playTraining/index/currentLocalGameId`, groupId, "localGames", "temporary-pointer", key);
      }
      await addExistingPath(`retentionIndex/localGames/${uid}__${key}`, groupId, "localGames");
    });
  });

  // Saved game records and the compact indexes that point to each game.
  await forEachKey("liveBoards", async (uid) => {
    await scanRecords(`liveBoards/${uid}/savedPlayGames`, "savedGames", (gameId, value) => ({
      groupKey: `${uid}/${gameId}`, uid, recordId: gameId,
      unverifiable: !value || typeof value !== "object" || !value.gameId || value.gameId !== gameId
    }), async ({ key, uid, groupId }) => {
      records.savedGames.set(`${uid}\u0000${key}`, { uid, key, groupId });
      await addExistingPath(`managementDirectory/savedPlayGames/${uid}/${key}`, groupId, "savedGames");
      await addExistingPath(`adminWatchIndex/savedGames/${uid}/${key}`, groupId, "savedGames");
      await addExistingPath(`retentionIndex/savedPlayGames/${uid}__${key}`, groupId, "savedGames");
    });
    const snapshotPath = `liveBoards/${uid}/savedPlay`;
    const saved = (await database.ref(snapshotPath).get());
    if (saved.exists()) await addPath(snapshotPath, `savedPlay:${uid}`, "savedPlay", "canonical", saved.val());
  });

  // All online room records, including history and redo stacks.
  await scanRecords("rooms", "rooms", (roomId, value) => {
    const status = value?.status || value?.meta?.status;
    const active = status === "active" || !!value?.pendingEvent;
    return { groupKey: roomId, recordId: roomId, active: active ? "activeRoomRecords" : null,
      pendingRoom: status === "pending",
      unverifiable: !status ? true : false };
  }, async ({ key, groupId }) => {
    records.rooms.set(key, { key, groupId });
    await addExistingPath(`retentionIndex/rooms/${key}`, groupId, "rooms");
    await addExistingPath(`retentionIndex/roomHistory/${key}`, groupId, "rooms");
    await addExistingPath(`playRoomClaims/${key}`, groupId, "rooms", "temporary-pointer");
  });

  await scanRecords("playInvites", "playInvites", (inviteId, value) => ({
    groupKey: inviteId, recordId: inviteId,
    pending: value?.status === "pending" && Number(value?.expiresAt || 0) > Date.now() ? "pendingInvitations" : null,
    unverifiable: !value || typeof value !== "object" || !value.inviteId || value.inviteId !== inviteId
  }), async ({ key, value, groupId }) => {
    records.invites.set(key, { key, value, groupId });
    for (const uid of new Set([value.senderUid, value.targetUid].filter(Boolean))) {
      await addExistingPath(`playInviteAccounts/${uid}/${key}`, groupId, "playInvites");
      const active = await database.ref(`activePlayInvites/${uid}`).get();
      if (active.val()?.inviteId === key) await addPath(`activePlayInvites/${uid}`, groupId, "playInvites", "temporary-pointer", active.val());
      const pointer = await database.ref(`userRooms/${uid}`).get();
      if (pointer.val()?.inviteId === key) await addPath(`userRooms/${uid}`, groupId, "playInvites", "room-reference", pointer.val());
    }
    await addExistingPath(`managementDirectory/playInvites/${key}`, groupId, "playInvites");
    await addExistingPath(`retentionIndex/playInvites/${key}`, groupId, "playInvites");
    await addExistingPath(`playInvitationClaims/${key}`, groupId, "playInvites", "temporary-pointer");
  });

  await forEachKey("challenges", async (targetUid) => {
    await scanRecords(`challenges/${targetUid}`, "challenges", (fromUid, value) => ({
      groupKey: `${targetUid}/${fromUid}`, targetUid, recordId: fromUid,
      pending: value?.status === "pending" && Number(value?.expiresAt || 0) > Date.now() ? "pendingChallenges" : null,
      unverifiable: !value || typeof value !== "object"
    }), async ({ key, targetUid, groupId }) => {
      records.challenges.set(`${targetUid}\u0000${key}`, { targetUid, key, groupId });
      await addExistingPath(`retentionIndex/challenges/${targetUid}__${key}`, groupId, "challenges");
    });
  });

  await scanRecords("boardAnnotations/students", "studentAnnotations", (uid, value) => ({
    groupKey: uid, recordId: uid, unverifiable: !value || typeof value !== "object"
  }), async ({ key, groupId }) => {
    records.studentAnnotations.add(key);
    await addExistingPath(`managementDirectory/boardAnnotations/student_${key}`, groupId, "studentAnnotations");
    await addExistingPath(`retentionIndex/boardAnnotations/student__${key}`, groupId, "studentAnnotations");
  });
  await scanRecords("boardAnnotations/rooms", "roomAnnotations", (roomId, value) => ({
    groupKey: roomId, recordId: roomId, unverifiable: !value || typeof value !== "object"
  }), async ({ key, groupId }) => {
    records.roomAnnotations.add(key);
    await addExistingPath(`managementDirectory/boardAnnotations/room_${key}`, groupId, "roomAnnotations");
    await addExistingPath(`retentionIndex/boardAnnotations/room__${key}`, groupId, "roomAnnotations");
  });

  // Shared room pointers are single-row references, not per-room subtrees.
  const roomIds = new Set(records.rooms.keys());
  const inviteIds = new Set(records.invites.keys());
  await forEachKey("liveBoards", async (uid) => {
    for (const fieldPath of [`liveBoards/${uid}/roomId`, `liveBoards/${uid}/state/roomId`]) {
      const roomId = (await database.ref(fieldPath).get()).val();
      if (typeof roomId === "string" && roomIds.has(roomId)) {
        await addPath(fieldPath, records.rooms.get(roomId).groupId, "rooms", "room-reference", roomId);
      }
    }
  });
  await forEachKey("userRooms", async (uid) => {
    const pointer = (await database.ref(`userRooms/${uid}`).get()).val();
    if (!pointer || typeof pointer !== "object") return;
    let groupId = null;
    if (roomIds.has(pointer.roomId)) groupId = records.rooms.get(pointer.roomId)?.groupId;
    else if (inviteIds.has(pointer.inviteId)) groupId = records.invites.get(pointer.inviteId)?.groupId;
    if (groupId) await addPath(`userRooms/${uid}`, groupId, "roomReferences", "room-reference", pointer);
  });

  // The queue and compact retention indexes are references only. Remove exact
  // entries that point at a canonical record in this plan; preserve fences,
  // run state, user indexes, and every unrelated retention entry.
  const isQueueMatch = (value) => {
    if (!value || typeof value !== "object") return false;
    const { category, identity, ownerUid } = value;
    if (category === "playInvites") return records.invites.has(identity);
    if (category === "challenges") return records.challenges.has(`${ownerUid}\u0000${identity}`);
    if (category === "localGames") return records.localGames.has(`${ownerUid}\u0000${identity}`);
    if (category === "savedPlayGames") return records.savedGames.has(`${ownerUid}\u0000${identity}`);
    if (category === "studentAnnotations") return records.studentAnnotations.has(identity);
    if (category === "roomAnnotations") return records.roomAnnotations.has(identity);
    if (category === "roomHistory") return roomIds.has(identity);
    return false;
  };
  await forEachKey("expiryQueue", async (key) => {
    const value = (await database.ref(`expiryQueue/${key}`).get()).val();
    if (!isQueueMatch(value)) return;
    const groupId = value.category === "playInvites" ? records.invites.get(value.identity)?.groupId
      : value.category === "challenges" ? records.challenges.get(`${value.ownerUid}\u0000${value.identity}`)?.groupId
        : value.category === "localGames" ? records.localGames.get(`${value.ownerUid}\u0000${value.identity}`)?.groupId
          : value.category === "savedPlayGames" ? records.savedGames.get(`${value.ownerUid}\u0000${value.identity}`)?.groupId
            : value.category === "studentAnnotations" ? `studentAnnotations:${value.identity}`
              : value.category === "roomAnnotations" ? `roomAnnotations:${value.identity}` : records.rooms.get(value.identity)?.groupId;
    if (groupId) await addPath(`expiryQueue/${key}`, groupId, value.category, "expiry-queue", value);
  });

  await finishStream(pathStream);
  const planStream = createWriteStream(planPath, { flags: "wx" });
  for (const group of groups.values()) {
    group.paths.sort((a, b) => a.path.localeCompare(b.path));
    await writeLine(planStream, group);
  }
  await finishStream(planStream);
  const planSha256 = await fileHash(planPath);
  const primaryRecordCount = Object.values(primaryCounts).reduce((a, b) => a + b, 0);
  const referenceBytes = [...groups.values()].flatMap((group) => group.paths)
    .filter((entry) => entry.role !== "canonical").reduce((sum, entry) => sum + entry.bytes, 0);
  const manifest = {
    schemaVersion: 1, mode: "dry-run", projectId: PROJECT_ID, databaseUrl: DATABASE_URL, createdAt: new Date().toISOString(),
    planFile: planPath, planSha256, exactPathsFile: pathsPath,
    primaryCounts, primaryRecordCount, primaryBytes, referencePathCount: seenPaths.size - primaryRecordCount, referenceBytes,
    estimatedTargetJsonBytes: Object.values(primaryBytes).reduce((a, b) => a + b, 0),
    estimatedAllDeletedJsonBytes: Object.values(primaryBytes).reduce((a, b) => a + b, 0) + referenceBytes,
    safety,
    groups: groups.size, deletionPaths: seenPaths.size,
    note: "No gameplay content is backed up or exported. Plan hashes are used only to detect changes after inventory. Byte estimates are UTF-8 JSON sizes, not Firebase billed-storage measurements. This script cannot attest writer quiescence; the operator must stop clients and Admin SDK writers, drain in-flight operations, then generate a fresh plan."
  };
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ mode: "dry-run", ...manifest, outputDir }));
} finally {
  if (!pathStream.closed) pathStream.destroy();
  await deleteApp(app);
}
