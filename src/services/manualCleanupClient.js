import { httpsCallable } from "firebase/functions";
import { callableFunctions } from "./firebase.js";

// Client timeout (330s) exceeds server callable timeout (300s), which exceeds internal 240s budget.
export const MANUAL_CLEANUP_LONG_TIMEOUT_MS = 330_000;
const LONG_RUNNING_CALLABLES = new Set([
  "manualCleanupPreviewCallable",
  "manualCleanupRunCallable",
  "manualCleanupResumeCallable",
]);

async function callManualCleanup(name, data = {}) {
  const options = LONG_RUNNING_CALLABLES.has(name)
    ? { timeout: MANUAL_CLEANUP_LONG_TIMEOUT_MS }
    : undefined;
  const result = await httpsCallable(callableFunctions, name, options)(data);
  return result.data;
}

export async function manualCleanupPreview({ selectedHours, maxPages }) {
  const result = await callManualCleanup("manualCleanupPreviewCallable", { selectedHours, maxPages });
  if (!result || result.ok !== true) throw new Error("Manual cleanup preview returned an invalid response.");
  return result;
}

export async function manualCleanupRun({ selectedHours, previewId, maxPages }) {
  const result = await callManualCleanup("manualCleanupRunCallable", { selectedHours, previewId, maxPages });
  if (!result || result.ok !== true) throw new Error("Manual cleanup run returned an invalid response.");
  return result;
}

export async function manualCleanupStatus({ operationId }) {
  const result = await callManualCleanup("manualCleanupStatusCallable", { operationId });
  if (!result || result.ok !== true) throw new Error("Manual cleanup status returned an invalid response.");
  return result;
}

export async function manualCleanupResume({ operationId, maxPages }) {
  const result = await callManualCleanup("manualCleanupResumeCallable", { operationId, maxPages });
  if (!result || result.ok !== true) throw new Error("Manual cleanup resume returned an invalid response.");
  return result;
}

export async function manualCleanupHistory({ limit }) {
  const result = await callManualCleanup("manualCleanupHistoryCallable", { limit });
  if (!result || result.ok !== true) throw new Error("Manual cleanup history returned an invalid response.");
  return result;
}
