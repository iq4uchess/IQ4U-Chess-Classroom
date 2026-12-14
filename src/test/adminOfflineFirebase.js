// Synthetic Firebase service module for offline Admin profiling.
//
// Replaces src/services/firebase.js when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. Never connects to production Firebase. No
// initializeApp() runs at module scope. All functions are no-op stubs that
// return safe defaults so the Admin UI, Chessground, and Stockfish run with
// synthetic identity/data while preserving normal application behavior.

export const auth = {
  currentUser: null,
  onAuthStateChanged: () => () => {}
};

export const app = {};
export const db = {};
export const callableFunctions = {};
export const functionsRegion = "us-central1";
export const useFirebaseEmulators = false;

export const DEFAULT_START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

export const studentSummaries = {};
export const legacyStudentBoards = {};

export const serverTimestamp = () => ({ __server_timestamp__: true });

export function listenToAuth(callback) {
  return () => {};
}

export async function ensureUserProfile(uid, email) {}

export async function setUserOnline(uid, email) {}

export async function updateLastActive(uid, email) {}
export async function disconnectUserPresence(uid) {}

export async function setPresencePage(uid, page) {}

export async function getOnlineUsers() {
  return {};
}

export async function createRoom() {
  return { key: "synthetic-room-offline" };
}

export async function joinRoom() {}

export async function leaveRoom() {}

export async function addSpectator() {}

export async function removeSpectator() {}

export async function updateRoomBoard() {}

export function normalizeFen(fen) {
  return fen;
}

export async function applyRoomMove() {}

export async function startRoomClock() {}

export async function resetRoomClock() {}

export async function updateRoomDrawings() {}

export async function writeBoardAnnotations() {
  return;
}

export function listenBoardAnnotations() {
  return () => {};
}

export function listenRoomBoard() {
  return () => {};
}

export async function updateLiveBoard() {}

export async function saveMoveHistory() {}

export async function updateProfilePuzzleStats() {}

export function listenLiveBoard() {
  return () => {};
}

export async function getSavedPlayGame() { return null; }
export function listenSavedPlayGameScores(_uid, _gameId, callback) {
  callback?.({});
  return () => {};
}

export function listenTeacherStudentView() {
  return () => {};
}

export async function setUndoLock() {}

export function listenUndoLock() {
  return () => {};
}

export function listenUndoLocks() {
  return () => {};
}

export function listenLocksForUids() {
  return () => {};
}

export async function setAnswerLock() {}

export function listenAnswerLock() {
  return () => {};
}

export function listenAnswerLocks() {
  return () => {};
}

export async function setBoardControlsLock() {}

export function listenBoardControlsLock() {
  return () => {};
}

export function listenBoardControlsLocks() {
  return () => {};
}

export function listenRoomHistory() {
  return () => {};
}

export async function requestAction() {}

export async function approveAction() {}

export async function clearRequest() {}

export async function rejectAction() {}

export function listenMoveHistory() {
  return () => {};
}

export async function performUndo() {}

export async function performRedo() {}

export async function grantPermission() {}

export async function revokePermission() {}

export async function getLiveRooms() {
  return [];
}

export async function createInviteLink() {
  return "";
}

export async function resolveInviteLink() {
  return null;
}

export async function getUserProgress() {
  return {};
}

export async function saveLessonProgress() {}

export async function getUserLocks() {
  return {};
}
