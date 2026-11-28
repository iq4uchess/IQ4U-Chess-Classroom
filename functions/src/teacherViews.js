import { onValueWritten } from "firebase-functions/v2/database";
import { db } from "./shared.js";

const MAX_HISTORY = 120;
const MAX_DRAWINGS = 48;
const MAX_VIEW_BYTES = 20 * 1024;

function compactHistory(value) {
  const entries = Array.isArray(value)
    ? value
    : value && typeof value === "object" ? Object.values(value) : [];
  return entries.slice(-MAX_HISTORY).map((entry) => ({
    fen: typeof entry?.fen === "string" ? entry.fen.slice(0, 180) : null,
    san: typeof entry?.san === "string" ? entry.san.slice(0, 32) : null,
    uci: typeof entry?.uci === "string" ? entry.uci.slice(0, 16) : null,
    ts: Number(entry?.ts || 0),
    lastMove: Array.isArray(entry?.lastMove) ? entry.lastMove.slice(0, 2).map((v) => String(v).slice(0, 3)) : null
  }));
}

function compactSavedPlay(saved) {
  if (!saved || typeof saved !== "object") return null;
  return {
    fen: typeof saved.fen === "string" ? saved.fen.slice(0, 180) : null,
    moveHistory: compactHistory(saved.moveHistory),
    updatedAt: Number(saved.updatedAt || 0),
    roomId: typeof saved.roomId === "string" ? saved.roomId.slice(0, 128) : null
  };
}

function sanitizeDrawings(value) {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_DRAWINGS).map((shape) => ({
    orig: typeof shape?.orig === "string" ? shape.orig.slice(0, 2) : null,
    dest: typeof shape?.dest === "string" ? shape.dest.slice(0, 2) : null,
    brush: typeof shape?.brush === "string" ? shape.brush.slice(0, 24) : null,
    modifier: typeof shape?.modifier === "string" ? shape.modifier.slice(0, 24) : null
  }));
}

export function sanitizeTeacherView(source) {
  const view = {
    fen: typeof source?.fen === "string" ? source.fen.slice(0, 180) : null,
    lastMove: Array.isArray(source?.lastMove) ? source.lastMove.slice(0, 2).map((v) => String(v).slice(0, 3)) : null,
    lastSan: typeof source?.lastSan === "string" ? source.lastSan.slice(0, 32) : null,
    lastUci: typeof source?.lastUci === "string" ? source.lastUci.slice(0, 16) : null,
    drawings: sanitizeDrawings(source?.drawings),
    page: typeof source?.page === "string" ? source.page.slice(0, 32) : null,
    moveHistory: compactHistory(source?.moveHistory),
    savedPlay: compactSavedPlay(source?.savedPlay),
    state: source?.state && typeof source.state === "object" ? {
      fen: typeof source.state.fen === "string" ? source.state.fen.slice(0, 180) : null,
      updatedAt: Number(source.state.updatedAt || 0)
    } : null,
    roomId: typeof source?.roomId === "string" ? source.roomId.slice(0, 128) : null,
    source: typeof source?.source === "string" ? source.source.slice(0, 24) : null,
    adminAction: typeof source?.adminAction === "string" ? source.adminAction.slice(0, 24) : null,
    updatedAt: Number(source?.updatedAt || 0),
    puzzlesCount: Number(source?.puzzlesCount || 0),
    incorrectCount: Number(source?.incorrectCount || 0),
    rating: typeof source?.rating === "string" || typeof source?.rating === "number" ? source.rating : null,
    balance: Number(source?.balance || 0),
    playTraining: source?.playTraining?.adminScore ? {
      adminScore: source.playTraining.adminScore,
      session: source.playTraining.session ? {
        topic: String(source.playTraining.session.topic || "").slice(0, 64),
        updatedAt: Number(source.playTraining.session.updatedAt || 0),
        status: String(source.playTraining.session.status || "").slice(0, 32)
      } : null
    } : null
  };
  if (Buffer.byteLength(JSON.stringify(view), "utf8") > MAX_VIEW_BYTES) {
    view.drawings = [];
    view.savedPlay = null;
    view.moveHistory = view.moveHistory.slice(-40);
  }
  return view;
}

export async function publishStudentView(studentUid, source) {
  if (!studentUid || !source) return;
  const authz = (await db().ref(`authorization/users/${studentUid}`).get()).val() || {};
  if (authz.accountStatus !== "active" || authz.roles?.student !== true) return;
  const version = Number(authz.accountLifecycleVersion || 0);
  const teachers = (await db().ref(`authorization/studentTeacherIndex/${studentUid}`).get()).val() || {};
  const data = sanitizeTeacherView(source);
  await Promise.all(Object.entries(teachers).map(async ([teacherUid, indexRow]) => {
    if (indexRow?.active !== true) return;
    const pairRef = db().ref(`authorization/teacherStudentPairs/${teacherUid}/${studentUid}`);
    const initial = (await pairRef.get()).val() || {};
    const generation = Number(initial.assignment?.generation || 0);
    const watchGeneration = Number(initial.watch?.watchGeneration || 0);
    if (!initial.assignment?.active || !initial.watch?.enabled || initial.watch.leaseUntil <= Date.now()) return;
    if (Number(initial.studentLifecycleVersion || 0) !== version) return;
    await pairRef.transaction((current) => {
      const pair = current || {};
      if (pair.pendingAudit
        || pair.assignment?.active !== true
        || Number(pair.assignment?.generation || 0) !== generation
        || pair.watch?.enabled !== true
        || Number(pair.watch?.watchGeneration || 0) !== watchGeneration
        || Number(pair.studentLifecycleVersion || 0) !== version) return;
      const generations = { ...(pair.teacherView?.generations || {}) };
      const priorData = generations[generation]?.data || {};
      generations[generation] = { data: { ...data, controls: priorData.controls || {} } };
      return {
        ...pair,
        teacherView: { activeGeneration: generation, generations },
        watch: { ...pair.watch, lastPublishedAt: Date.now(), publishRevision: Number(pair.watch.publishRevision || 0) + 1 }
      };
    }, undefined, false);
  }));
}

export const onStudentLiveBoardWritten = onValueWritten("/liveBoards/{studentUid}", async (event) => {
  const source = event.data.after.val();
  if (!source) return;
  await publishStudentView(event.params.studentUid, source);
});
