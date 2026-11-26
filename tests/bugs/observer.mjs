// Observer + opponent harness for online-play bug reproduction.
// argv: [1]=outJsonl [2]=optsJson
// opts: { roomId, studentUid, opponentEmail, opponentPassword, firebaseConfig }
import { writeFileSync, appendFileSync } from "fs";
import { initializeApp } from "firebase/app";
import {
  getAuth,
  signInWithEmailAndPassword,
} from "firebase/auth";
import {
  getDatabase,
  ref,
  onValue,
  get,
  set,
  update,
} from "firebase/database";

const outFile = process.argv[2];
const opts = JSON.parse(process.argv[3] || "{}");
const {
  roomId,
  studentUid,
  opponentEmail,
  opponentPassword,
  firebaseConfig,
  // When set, the room (board + initial history entry) is created with this FEN
  // instead of the full starting FEN. Used to reproduce the production
  // `createRoom` path that stores `fen: "startpos"`.
  fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1",
} = opts;

const log = (type, data) => {
  try {
    appendFileSync(outFile, JSON.stringify({ ts: Date.now(), type, ...data }) + "\n");
  } catch (e) {}
};

log("start", { roomId, studentUid });

const app = initializeApp(firebaseConfig, "observer");
const auth = getAuth(app);
const db = getDatabase(app);

const roomBoardRef = ref(db, `rooms/${roomId}/board`);
const liveBoardsRef = ref(db, `liveBoards`);
const presenceRef = ref(db, `presence`);
const requestsRef = ref(db, `rooms/${roomId}/requests`);

(async () => {
  try {
    const cred = await signInWithEmailAndPassword(auth, opponentEmail, opponentPassword);
    log("opponent-auth", { uid: cred.user.uid });

    // Create the room with opponent as first participant.
    const roomObject = {
      meta: {
        createdBy: cred.user.uid,
        createdByEmail: cred.user.email,
        createdAt: { ".sv": "timestamp" },
      },
      participants: { [cred.user.uid]: cred.user.email },
      spectators: {},
      board: {
        fen,
        lastActionBy: null,
        rev: 0,
      },
      history: {},
    };
    await set(ref(db, `rooms/${roomId}`), roomObject);
    console.log("[ROOM DEBUG] ROOM CREATED", JSON.stringify({
      roomId,
      timestamp: Date.now(),
      objectWritten: roomObject
    }));
    await set(ref(db, `rooms/${roomId}/history/h0`), {
      fen,
      by: cred.user.uid,
      ts: { ".sv": "timestamp" },
    });
    log("room-created", { roomId });

    // Observe room board writes.
    onValue(roomBoardRef, (snap) => {
      if (!snap.exists()) {
        log("roomBoard", { exists: false });
        return;
      }
      const v = snap.val();
      log("roomBoard", {
        fen: v.fen,
        rev: v.rev,
        lastActionBy: v.lastActionBy,
        lastMove: v.lastMove || null,
      });
    });

    // Observe liveBoards writes (mirror to participants).
    onValue(liveBoardsRef, (snap) => {
      if (!snap.exists()) return;
      const val = snap.val() || {};
      const keys = Object.keys(val).filter((k) => k === studentUid || k === cred.user.uid);
      for (const k of keys) {
        const v = val[k] || {};
        log("liveBoard", {
          uid: k,
          fen: v.fen,
          source: v.source,
          roomId: v.roomId,
          lastActionBy: v.lastActionBy,
        });
      }
    });

    // Observe presence writes.
    onValue(presenceRef, (snap) => {
      if (!snap.exists()) return;
      const val = snap.val() || {};
      const keys = Object.keys(val).filter((k) => k === studentUid || k === cred.user.uid);
      for (const k of keys) {
        const v = val[k] || {};
        log("presence", {
          uid: k,
          online: v.online,
          lastActive: v.lastActive ? "ts" : v.lastActive,
        });
      }
    });

    // Auto-approve undo/redo requests from the student (opponent side).
    onValue(requestsRef, (snap) => {
      if (!snap.exists()) return;
      const reqs = snap.val() || {};
      for (const type of ["undo", "redo"]) {
        const req = reqs[type];
        if (!req) continue;
        const approvals = req.approvals || {};
        if (approvals[cred.user.uid]) continue; // already approved
        if (req.by === cred.user.uid) continue;
        log("request-seen", { type, by: req.by });
        update(ref(db, `rooms/${roomId}/requests/${type}/approvals`), {
          [cred.user.uid]: true,
        }).catch((e) => log("approve-fail", { type, err: e?.code || String(e) }));
        log("approve-written", { type });
      }
    });

    log("ready", { uid: cred.user.uid });
  } catch (e) {
    log("fatal", { err: e?.code || e?.message || String(e) });
    process.exit(1);
  }
})();

// Keep alive until killed by parent.
setInterval(() => {}, 100000);
