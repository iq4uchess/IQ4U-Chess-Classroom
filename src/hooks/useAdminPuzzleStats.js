import { useRef, useState } from "react";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";

// Auto-detected page of the watched student: "play" | "tactics" | null.
// Replaces the manual Puzzle Mode toggle. The Admin automatically switches
// to Puzzle Statistics when a student is on the Tactic Trainer page.
export function useAdminPuzzleStats() {
  const [studentPage, setStudentPage] = useState(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const studentPageRef = useRef(Array.from({ length: ADMIN_MAX_BOARDS }, () => null));
  const [puzzleStatsByUid, setPuzzleStatsByUid] = useState({});

  const updatePuzzleStatsForUid = (uid, stats) => {
    if (!uid) return;
    setPuzzleStatsByUid((prev) => {
      if (!stats) {
        const next = { ...prev };
        delete next[uid];
        return next;
      }
      return { ...prev, [uid]: stats };
    });
  };

  return {
    studentPage,
    setStudentPage,
    studentPageRef,
    puzzleStatsByUid,
    setPuzzleStatsByUid,
    updatePuzzleStatsForUid
  };
}
