// Observer that records every write to liveBoards/{uid} for the three
// watched students (the authoritative Firebase-side recorder, independent of
// any client console logging). Logs the fields called out in the bug report:
//   page, puzzlesCount, incorrectCount, rating, balance,
//   currentSet, currentPuzzle, updatedAt
// plus source/fen so we can see what the Admin actually receives.
//
// argv: [1]=outJsonl [2]=optsJson
// opts: { studentUids: string[], opponentEmail, opponentPassword, firebaseConfig }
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
} from "firebase/database";

const outFile = process.argv[2];
const opts = JSON.parse(process.argv[3] || "{}");
const {
  studentUids = [],
  opponentEmail,
  opponentPassword,
  firebaseConfig,
} = opts;

const uidSet = new Set(studentUids);

const log = (type, data) => {
  try {
    appendFileSync(outFile, JSON.stringify({ ts: Date.now(), type, ...data }) + "\n");
  } catch (e) {}
};

log("start", { studentUids });

const app = initializeApp(firebaseConfig, "observer-lps");
const auth = getAuth(app);
const db = getDatabase(app);

const liveBoardsRef = ref(db, `liveBoards`);

(async () => {
  try {
    const cred = await signInWithEmailAndPassword(auth, opponentEmail, opponentPassword);
    log("auth", { uid: cred.user.uid });

    onValue(liveBoardsRef, (snap) => {
      if (!snap.exists()) return;
      const val = snap.val() || {};
      for (const uid of Object.keys(val)) {
        if (!uidSet.has(uid)) continue;
        const v = val[uid] || {};
        log("liveBoard", {
          uid,
          page: v.page ?? null,
          puzzlesCount: v.puzzlesCount ?? null,
          incorrectCount: v.incorrectCount ?? null,
          rating: v.rating ?? null,
          balance: v.balance ?? null,
          currentSet: v.currentSet ?? null,
          currentPuzzle: v.currentPuzzle ?? null,
          source: v.source ?? null,
          roomId: v.roomId ?? null,
          updatedAt: v.updatedAt ?? null,
          fen: typeof v.fen === "string" ? v.fen : null,
        });
      }
    });

    log("ready", {});
  } catch (e) {
    log("fatal", { err: e?.code || e?.message || String(e) });
    process.exit(1);
  }
})();

setInterval(() => {}, 100000);
