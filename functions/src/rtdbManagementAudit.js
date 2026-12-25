import { db, RETENTION_MS } from "./shared.js";

const PAGE_SIZE = 100;
const MAX_PAGES_PER_RUN = 100;
const MAX_AUTH_HISTORY_DELETES = 10_000;

const AUTH_HISTORY_48H = Object.freeze([
  ["authorization/roomOperations", "completedAt", 1],
  ["authorization/roomAudit", "createdAt", 1],
  ["authorization/assignmentOperations", "completedAt", 1],
  ["authorization/controlOperations", "completedAt", 1],
  ["authorization/roleOperations", "completedAt", 1],
  ["authorization/sessionOperationReceipts", "completedAt", 1],
  ["authorization/accountLifecycleReceipts", "completedAt", 1],
  ["authorization/assignmentAudit", "createdAt", 2],
  ["authorization/sessionAudit", "createdAt", 1]
]);
const SECURITY_AUDIT_90D = Object.freeze([
  ["authorization/roleAudit", "createdAt", 1],
  ["authorization/accountLifecycleAudit", "createdAt", 1],
  ["authorization/lessonPermissionAudit", "createdAt", 1]
]);

const BRANCH_PAGE_SIZE = 100;
const CHILD_PAGE_SIZE = 250;
const MAX_BRANCH_BYTES = 2 * 1024 * 1024;
const PER_TASK_DELETE_SHARE = 1_500;

function collectTaskRecords(branchPath, depth, value, records) {
  if (depth === 2 && value && typeof value === "object" && !Array.isArray(value)) {
    for (const [groupKey, groupValue] of Object.entries(value)) {
      if (!groupValue || typeof groupValue !== "object" || Array.isArray(groupValue)) continue;
      for (const [recordKey, leafValue] of Object.entries(groupValue)) {
        records.push({ path: `${branchPath}/${groupKey}/${recordKey}`, value: leafValue });
      }
    }
    return;
  }
  if (depth === 1 && value && typeof value === "object" && !Array.isArray(value)) {
    for (const [recordKey, leafValue] of Object.entries(value)) {
      records.push({ path: `${branchPath}/${recordKey}`, value: leafValue });
    }
    return;
  }
  records.push({ path: branchPath, value });
}

async function pruneOversizedBranchChildren({ database, branchPath, depth, timeField, cutoff, bucket, counters, maxDeletes }) {
  let subCursor = null;
  let deletes = 0;
  let inspected = 0;
  for (let page = 0; page < 40 && deletes < maxDeletes; page += 1) {
    let query = database.ref(branchPath).orderByKey().limitToFirst(CHILD_PAGE_SIZE);
    if (subCursor) query = database.ref(branchPath).orderByKey().startAfter(subCursor).limitToFirst(CHILD_PAGE_SIZE);
    const snap = await query.get();
    const rows = [];
    snap.forEach((child) => { rows.push([child.key, child.val()]); });
    if (!rows.length) break;
    const updates = {};
    for (const [childKey, childValue] of rows) {
      subCursor = childKey;
      const records = [];
      collectTaskRecords(`${branchPath}/${childKey}`, Math.max(0, depth - 1), childValue, records);
      for (const { path, value } of records) {
        inspected += 1;
        counters.inspected += 1;
        if (deletes >= maxDeletes) break;
        const timestamp = Number(value?.[timeField]);
        const unresolved = value?.status === "pending" || value?.status === "in-progress" || value?.state === "pending";
        if (!unresolved && Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp < cutoff) {
          updates[path] = null;
          deletes += 1;
          counters[bucket === "48h" ? "deleted48h" : "deleted90d"] += 1;
        }
      }
    }
    if (Object.keys(updates).length) await database.ref().update(updates);
    if (rows.length < CHILD_PAGE_SIZE) break;
  }
  return { deletes, inspected };
}

export async function pruneAuthorizationHistory(database, now, controlRef) {
  const counters = { inspected: 0, deleted48h: 0, deleted90d: 0, errors: 0 };
  const tasks = [...AUTH_HISTORY_48H.map(([path, timeField, depth = 0]) => ({ path, timeField, depth, cutoff: now - RETENTION_MS, bucket: "48h" })),
    ...SECURITY_AUDIT_90D.map(([path, timeField, depth = 0]) => ({ path, timeField, depth, cutoff: now - 90 * 24 * 60 * 60 * 1000, bucket: "90d" }))];
  let deletes = 0;
  for (const [taskIndex, task] of tasks.entries()) {
    if (deletes >= MAX_AUTH_HISTORY_DELETES) break;
    let taskDeletes = 0;
    const taskCap = Math.min(MAX_AUTH_HISTORY_DELETES - deletes, PER_TASK_DELETE_SHARE);
    try {
      const cursorRef = controlRef.child(`authorizationCursor/${taskIndex}`);
      const cursor = (await cursorRef.get()).val() || null;
      let query = database.ref(task.path).orderByKey();
      if (cursor) query = query.startAfter(cursor);
      const root = await query.limitToFirst(BRANCH_PAGE_SIZE).get();
      const updates = {};
      const branchKeys = [];
      const oversizedBranches = [];
      root.forEach((branch) => {
        branchKeys.push(branch.key);
        const val = branch.val();
        if (Buffer.byteLength(JSON.stringify(val), "utf8") > MAX_BRANCH_BYTES) {
          oversizedBranches.push(`${task.path}/${branch.key}`);
          return;
        }
        const records = [];
        collectTaskRecords(`${task.path}/${branch.key}`, task.depth, val || {}, records);
        for (const { path, value } of records) {
          counters.inspected += 1;
          if (taskDeletes >= taskCap) break;
          const timestamp = Number(value?.[task.timeField]);
          const unresolved = value?.status === "pending" || value?.status === "in-progress" || value?.state === "pending";
          if (!unresolved && Number.isSafeInteger(timestamp) && timestamp > 0 && timestamp < task.cutoff) {
            updates[path] = null;
            taskDeletes += 1;
            deletes += 1;
            counters[task.bucket === "48h" ? "deleted48h" : "deleted90d"] += 1;
          }
        }
      });
      if (Object.keys(updates).length) await database.ref().update(updates);
      for (const branchPath of oversizedBranches) {
        if (taskDeletes >= taskCap) break;
        const subResult = await pruneOversizedBranchChildren({
          database, branchPath, depth: task.depth, timeField: task.timeField,
          cutoff: task.cutoff, bucket: task.bucket, counters,
          maxDeletes: taskCap - taskDeletes
        });
        taskDeletes += subResult.deletes;
        deletes += subResult.deletes;
      }
      const nextCursor = root.numChildren() >= BRANCH_PAGE_SIZE ? (branchKeys.at(-1) || cursor) : null;
      await cursorRef.set(nextCursor);
    } catch (error) {
      counters.errors += 1;
      console.warn("[rtdb-management] authorization-history cleanup failed", {
        root: task.path, code: String(error?.code || error?.name || "unknown").slice(0, 48)
      });
    }
  }
  return counters;
}

/**
 * Deletes only completed audit operations older than 90 days, while retaining
 * the latest 1,000 completed entries and every unresolved operation.
 * The persistent cursor bounds each scheduled run and advances past protected
 * entries instead of letting an old unresolved row starve later cleanup.
 */
export async function runManagementAuditRetention({ now = Date.now(), database = db(), maxPages = MAX_PAGES_PER_RUN } = {}) {
  const recentRef = database.ref("managementAudit/recent");
  const controlRef = database.ref("managementAudit/retention/control");
  let cursor = (await controlRef.child("cursor").get()).val() || null;
  const cutoff = now - RETENTION_MS;
  let inspected = 0;
  let deleted = 0;
  let pages = 0;
  let done = false;

  while (pages < maxPages && !done) {
    let query = recentRef.orderByKey().endAt(`${String(cutoff).padStart(13, "0")}_\uf8ff`).limitToFirst(PAGE_SIZE);
    if (cursor) query = query.startAfter(cursor);
    const snapshot = await query.get();
    const rows = [];
    snapshot.forEach((child) => { rows.push({ key: child.key, value: child.val() }); });
    pages += 1;
    inspected += rows.length;
    if (rows.length === 0) {
      cursor = null;
      done = true;
      break;
    }

    const updates = {};
    for (const { key, value } of rows) {
      cursor = key;
      if (value?.state !== "completed" || Number(value.updatedAt || 0) >= cutoff) continue;
      const operationKey = String(value.operationKey || "");
      if (!/^[a-f0-9]{64}$/.test(operationKey)) continue;
      updates[`managementAudit/recent/${key}`] = null;
      updates[`managementAudit/operationState/${operationKey}`] = null;
      updates[`managementAudit/operations/${operationKey}`] = null;
      deleted += 1;
    }
    if (Object.keys(updates).length) await database.ref().update(updates);
    if (rows.length < PAGE_SIZE) {
      cursor = null;
      done = true;
    }
    await controlRef.update({ cursor, lastRunAt: now, inspected, deleted });
  }

  const authorizationHistory = await pruneAuthorizationHistory(database, now, controlRef);
  const result = { inspected, deleted, pages, cursor, done, retentionMs: RETENTION_MS, authorizationHistory };
  console.info("[rtdb-management] audit retention finished", result);
  return result;
}
