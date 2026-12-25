import { useEffect } from "react";
import { onValue, ref } from "firebase/database";
import { db, listenBoardControlsLock } from "../../services/firebase.js";
import { evaluateRealtimeBoardControlsLock, isPresenceRecordOnline } from "../../utils/boardControlsLockEval.js";

export { evaluateRealtimeBoardControlsLock, isPresenceRecordOnline };

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Shared fail-open realtime Board Controls Lock hook used identically by Play and Tactics.
 * Reacts immediately to lock changes, Admin disconnect/offline, teaching-session end,
 * student switch/deselection (watch disabled), and client-side watch-lease expiry.
 */
export function useRealtimeBoardControlsLock({
  user,
  boardControlsLocked,
  setBoardControlsLocked,
  boardControlsLockedRef
}) {
  useEffect(() => {
    boardControlsLockedRef.current = boardControlsLocked;
  }, [boardControlsLocked]);

  useEffect(() => {
    const applyState = (locked) => {
      const next = locked === true;
      boardControlsLockedRef.current = next;
      setBoardControlsLocked(next);
    };

    if (!user?.uid) {
      applyState(false);
      return;
    }

    const studentUid = user.uid;
    let disposed = false;
    let currentLock = null;
    let currentPresence = null;
    let currentSession = null;
    let currentPair = null;
    let subscribedAdminUid = null;
    let leaseTimer = null;
    let presenceUnsub = null;
    let sessionStatusUnsub = null;
    let sessionIdUnsub = null;
    let sessionGenUnsub = null;
    let sessionTeacherUnsub = null;
    let pairAssignUnsub = null;
    let pairWatchUnsub = null;

    const clearLeaseTimer = () => {
      if (leaseTimer !== null) {
        clearTimeout(leaseTimer);
        leaseTimer = null;
      }
    };

    const clearAdminWatchers = () => {
      try { presenceUnsub?.(); } catch {}
      try { sessionStatusUnsub?.(); } catch {}
      try { sessionIdUnsub?.(); } catch {}
      try { sessionGenUnsub?.(); } catch {}
      try { sessionTeacherUnsub?.(); } catch {}
      try { pairAssignUnsub?.(); } catch {}
      try { pairWatchUnsub?.(); } catch {}
      presenceUnsub = null;
      sessionStatusUnsub = null;
      sessionIdUnsub = null;
      sessionGenUnsub = null;
      sessionTeacherUnsub = null;
      pairAssignUnsub = null;
      pairWatchUnsub = null;
      subscribedAdminUid = null;
      currentPresence = null;
      currentSession = null;
      currentPair = null;
    };

    const recompute = () => {
      if (disposed) return;
      clearLeaseTimer();
      const now = Date.now();
      const adminOnline = isPresenceRecordOnline(currentPresence, now);
      const evaluation = evaluateRealtimeBoardControlsLock({
        lockVal: currentLock,
        studentUid,
        adminOnline,
        session: currentSession,
        pair: currentPair,
        now
      });
      applyState(evaluation.locked);
      if (evaluation.locked && Number.isFinite(evaluation.remainingMs) && evaluation.remainingMs > 0) {
        leaseTimer = setTimeout(() => {
          leaseTimer = null;
          recompute();
        }, Math.min(MAX_TIMEOUT_MS, evaluation.remainingMs + 25));
      }
    };

    const unsubLock = listenBoardControlsLock(studentUid, (rawLock) => {
      if (disposed) return;
      currentLock = rawLock;
      const nextAdminUid = rawLock && typeof rawLock === "object" && rawLock.enabled === true && typeof rawLock.adminUid === "string"
        ? rawLock.adminUid
        : null;

      if (!nextAdminUid) {
        clearAdminWatchers();
        recompute();
        return;
      }

      if (subscribedAdminUid !== nextAdminUid) {
        clearAdminWatchers();
        subscribedAdminUid = nextAdminUid;
        currentSession = {};
        currentPair = { assignment: {}, watch: null };
        presenceUnsub = onValue(
          ref(db, `presence/${nextAdminUid}`),
          (snap) => { currentPresence = snap.exists() ? snap.val() : null; recompute(); },
          () => { currentPresence = null; recompute(); }
        );
        const setSessionField = (field, fallback) => (snap) => {
          currentSession = { ...(currentSession || {}), [field]: snap.exists() ? snap.val() : fallback };
          recompute();
        };
        const resetSession = () => { currentSession = null; recompute(); };
        sessionStatusUnsub = onValue(ref(db, `studentTeachingControl/${studentUid}/status`), setSessionField("status", null), resetSession);
        sessionIdUnsub = onValue(ref(db, `studentTeachingControl/${studentUid}/activeSessionId`), setSessionField("activeSessionId", null), resetSession);
        sessionGenUnsub = onValue(ref(db, `studentTeachingControl/${studentUid}/generation`), setSessionField("generation", 0), resetSession);
        sessionTeacherUnsub = onValue(ref(db, `studentTeachingControl/${studentUid}/primaryTeacherUid`), setSessionField("primaryTeacherUid", null), resetSession);

        pairAssignUnsub = onValue(
          ref(db, `authorization/teacherStudentPairs/${nextAdminUid}/${studentUid}/assignment/active`),
          (snap) => {
            currentPair = { ...(currentPair || {}), assignment: { active: snap.exists() && snap.val() === true } };
            recompute();
          },
          () => { currentPair = null; recompute(); }
        );
        pairWatchUnsub = onValue(
          ref(db, `authorization/teacherStudentPairs/${nextAdminUid}/${studentUid}/watch`),
          (snap) => {
            currentPair = { ...(currentPair || {}), watch: snap.exists() ? snap.val() : null };
            recompute();
          },
          () => { currentPair = null; recompute(); }
        );
      }

      recompute();
    });

    return () => {
      disposed = true;
      clearLeaseTimer();
      try { unsubLock?.(); } catch {}
      clearAdminWatchers();
    };
  }, [user?.uid]);
}
