// Synthetic adminRealtime for offline Admin profiling.
//
// Replaces src/services/adminRealtime.js when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. Never connects to Firebase Realtime Database. Seeds
// deterministic synthetic students, rooms, profiles, presence, and live boards
// so the Admin page renders real boards with meaningful data instead of empty
// state. Listeners return no-op unsubscribe functions with proper cleanup.

import { recordAdminFirebase } from "../utils/adminPerformanceMetrics.js";

// Deterministic synthetic student data.
const STUDENT_COUNT = 12;
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const NEXT_FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
const ROOM_ID = "synthetic-room-offline";
const ADMIN_UID = "admin-offline-uid";

function makeStudentUid(index) {
  return `student-offline-${String(index + 1).padStart(2, "0")}`;
}

function makeStudentEmail(index) {
  return `student-${String(index + 1).padStart(2, "0")}-offline@iq4u.invalid`;
}

function makeMoveHistory(index) {
  const history = [];
  for (let moveIndex = 0; moveIndex < 40; moveIndex += 1) {
    history.push({
      fen: moveIndex % 2 ? NEXT_FEN : START_FEN,
      ts: Date.now() - ((40 - moveIndex) * 1000),
      by: makeStudentUid(index),
      san: moveIndex % 2 ? "e4" : null,
      uci: moveIndex % 2 ? "e2e4" : null
    });
  }
  return history;
}

function makeLiveBoard(index) {
  const uid = makeStudentUid(index);
  const isFirst = index === 0;
  const moveHistory = makeMoveHistory(index);
  return {
    fen: isFirst ? NEXT_FEN : START_FEN,
    page: "play",
    source: "synthetic-offline",
    email: makeStudentEmail(index),
    updatedAt: Date.now(),
    lastMove: isFirst ? ["e2", "e4"] : null,
    moveHistory,
    savedPlay: {
      fen: NEXT_FEN,
      updatedAt: Date.now(),
      moveHistory
    },
    ...(index < 2 ? { roomId: ROOM_ID } : {})
  };
}

function makePresenceRow(uid, email) {
  return {
    uid,
    email,
    displayName: email,
    status: "online",
    sessionStatus: "available",
    lastActive: Date.now()
  };
}

function makeProfileRow(uid, email) {
  return {
    uid,
    email,
    displayName: email,
    status: "online",
    sessionStatus: null,
    puzzleStats: { solved: 0, incorrect: 0, rating: 1200, balance: 0 }
  };
}

// Build deterministic datasets once at module load.
const students = Array.from({ length: STUDENT_COUNT }, (_, i) => makeStudentUid(i));
const studentEmails = Object.fromEntries(students.map((uid, i) => [uid, makeStudentEmail(i)]));
const liveBoards = Object.fromEntries(students.map((uid, i) => [uid, makeLiveBoard(i)]));
const presenceRows = Object.fromEntries(students.map((uid, i) => [uid, makePresenceRow(uid, studentEmails[uid])]));
const profileRows = Object.fromEntries(students.map((uid, i) => [uid, makeProfileRow(uid, studentEmails[uid])]));

const roomData = {
  roomId: ROOM_ID,
  status: "active",
  participants: [students[0], students[1]],
  participantsMap: { [students[0]]: studentEmails[students[0]], [students[1]]: studentEmails[students[1]] },
  meta: { createdBy: ADMIN_UID, createdAt: Date.now() },
  board: { fen: NEXT_FEN, lastMove: ["e2", "e4"], updatedAt: Date.now() },
  history: Object.fromEntries(Array.from({ length: 40 }, (_, index) => [
    `baseline-${String(index).padStart(3, "0")}`,
    { fen: index % 2 ? NEXT_FEN : START_FEN, ts: Date.now() - ((40 - index) * 1000), by: students[index % 2] }
  ]))
};

export function listenAdminPresence({ user, setOnlineUsers, setOnlineTeachers, setProfileMap }) {
  if (!user?.uid) {
    setOnlineUsers([]);
    setOnlineTeachers?.([]);
    setProfileMap?.({});
    return () => { setOnlineUsers([]); setOnlineTeachers?.([]); setProfileMap?.({}); };
  }
  const rows = Object.values(presenceRows);
  const teacher = { uid: ADMIN_UID, email: "teacher-offline@iq4u.invalid", displayName: "Offline Teacher", status: "online" };
  recordAdminFirebase("subscribe", "online-teaching-directory");
  setOnlineUsers(rows.map((row) => ({ uid: row.uid, email: row.email, displayName: row.displayName, status: "online" })));
  setOnlineTeachers?.([teacher]);
  setProfileMap?.(Object.fromEntries(Object.entries(profileRows).map(([uid, row]) => [uid, { email: row.email, displayName: row.displayName, status: row.status }])));
  return () => {
    recordAdminFirebase("unsubscribe", "online-teaching-directory");
    setOnlineUsers([]);
    setOnlineTeachers?.([]);
    setProfileMap?.({});
  };
}

export function listenAdminRooms({ user, setLiveGames }) {
  if (!user?.uid) {
    setLiveGames([]);
    return () => { setLiveGames([]); };
  }
  recordAdminFirebase("subscribe", "teacher-rooms");
  const list = [roomData];
  setLiveGames(list);
  return () => {
    recordAdminFirebase("unsubscribe", "teacher-rooms");
    setLiveGames([]);
  };
}

export function listenAdminProfiles({ user, setProfileMap }) {
  if (!user?.uid) {
    setProfileMap({});
    return () => { setProfileMap({}); };
  }
  recordAdminFirebase("subscribe", "sanitized-student-directory");
  const profiles = Object.fromEntries(
    Object.entries(profileRows).map(([uid, row]) => [uid, { email: row.email, displayName: row.displayName, status: row.status, sessionStatus: row.sessionStatus }])
  );
  setProfileMap(profiles);
  return () => {
    recordAdminFirebase("unsubscribe", "teacher-assignment-list");
    setProfileMap({});
  };
}

export function listenAdminLiveBoards({ user, setLiveBoardsMap }) {
  if (!user?.uid) {
    setLiveBoardsMap({});
    return () => { setLiveBoardsMap({}); };
  }
  recordAdminFirebase("subscribe", "teacher-view-list");
  setLiveBoardsMap(liveBoards);
  return () => {
    recordAdminFirebase("unsubscribe", "teacher-view-list");
    setLiveBoardsMap({});
  };
}

export function getAdminRoomBoardSnapshot() {
  return roomData.board || null;
}

export function listenRoomBoard(roomId, callback) {
  if (roomId !== ROOM_ID) {
    if (callback) callback(null);
    return () => {};
  }
  recordAdminFirebase("subscribe", `room-board-${roomId}`);
  callback(roomData.board);
  return () => {
    recordAdminFirebase("unsubscribe", `room-board-${roomId}`);
  };
}

export function listenTeacherStudentView(teacherUid, studentUid, generation, callback) {
  if (!students.includes(studentUid)) {
    if (callback) callback(null);
    return () => {};
  }
  const board = { ...liveBoards[studentUid], _generation: generation, _viewGeneration: generation };
  recordAdminFirebase("subscribe", `teacher-student-view-${studentUid}`);
  callback(board);
  return () => {
    recordAdminFirebase("unsubscribe", `teacher-student-view-${studentUid}`);
  };
}

export { students, studentEmails, liveBoards, presenceRows, profileRows, roomData, ROOM_ID, ADMIN_UID, START_FEN, NEXT_FEN };
