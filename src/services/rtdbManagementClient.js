import { httpsCallable } from "firebase/functions";
import { callableFunctions } from "./firebase.js";

async function callManagement(name, data = {}) {
  const result = await httpsCallable(callableFunctions, name)(data);
  return result.data;
}

export async function listRtdbManagementRoots() {
  const result = await callManagement("listRtdbManagementRootsCallable");
  if (!Array.isArray(result?.roots)) throw new Error("The RTDB management root registry is invalid.");
  return result;
}

export async function listRtdbManagementDirectory(options) {
  const result = await callManagement("listRtdbManagementDirectoryCallable", options);
  if (!Array.isArray(result?.entries)) throw new Error("The RTDB management directory returned an invalid response.");
  return result;
}

export async function readRtdbManagementRecord(options) {
  const result = await callManagement("readRtdbManagementRecordCallable", options);
  if (!result?.record || result.rootId !== options.rootId) throw new Error("The RTDB management record returned an invalid response.");
  return result;
}

export async function editRtdbManagementRecord(options) {
  return callManagement("editRtdbManagementRecordCallable", options);
}

export async function deleteRtdbManagementRecords(options) {
  return callManagement("deleteRtdbManagementRecordsCallable", options);
}

export async function listSavedPlayGames(options) {
  return callManagement("listSavedPlayGamesCallable", options);
}

export async function listRtdbManagementAudit(options = {}) {
  return callManagement("listRtdbManagementAuditCallable", options);
}

export async function resumeRtdbManagementOperation(operationId) {
  return callManagement("resumeRtdbManagementOperationCallable", { operationId });
}
