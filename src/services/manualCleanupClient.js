import { httpsCallable } from "firebase/functions";
import { callableFunctions } from "./firebase.js";

async function callManualCleanup(name, data = {}) {
  const result = await httpsCallable(callableFunctions, name)(data);
  return result.data;
}

export async function manualCleanupPreview({ selectedHours, maxPages }) {
  const result = await callManualCleanup("manualCleanupPreviewCallable", { selectedHours, maxPages });
  if (!result || result.ok !== true) throw new Error("Manual cleanup preview returned an invalid response.");
  return result;
}

export async function manualCleanupRun({ selectedHours, maxPages }) {
  const result = await callManualCleanup("manualCleanupRunCallable", { selectedHours, maxPages });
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
