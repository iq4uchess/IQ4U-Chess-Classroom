import { Chess } from "chess.js";
import {
  ALLOW_ALTERNATIVE_MOVES,
  ALT_MOVE_MULTIPV,
  ALT_MOVE_ANALYSIS_TIME_MS
} from "./EngineConstants.js";

export async function validatePuzzleMove({
  game,
  expectedMove,
  studentMove,
  currentFen,
  engine
}) {
  if (!expectedMove || !studentMove) {
    return { accepted: false, reason: "missing_move_data" };
  }

  const expectedUci = `${expectedMove.from}${expectedMove.to}${expectedMove.promotion || ""}`;
  const studentUci = `${studentMove.from}${studentMove.to}${studentMove.promotion || ""}`;

  if (studentUci === expectedUci) {
    return { accepted: true, reason: "exact_match" };
  }

  const cloneForExpected = new Chess();
  try {
    cloneForExpected.load(currentFen);
  } catch {
    return { accepted: false, reason: "invalid_fen" };
  }

  const expectedResult = cloneForExpected.move({
    from: expectedMove.from,
    to: expectedMove.to,
    promotion: expectedMove.promotion
  });

  if (expectedResult && expectedResult.san.includes("#")) {
    const cloneForStudent = new Chess();
    try {
      cloneForStudent.load(currentFen);
    } catch {
      return { accepted: false, reason: "invalid_fen" };
    }
    const studentResult = cloneForStudent.move(studentMove);
    if (studentResult && studentResult.san.includes("#")) {
      return { accepted: true, reason: "alt_mate" };
    }
  }

  if (ALLOW_ALTERNATIVE_MOVES && engine) {
    try {
      const analysis = await engine.analyze(
        currentFen,
        ALT_MOVE_MULTIPV,
        ALT_MOVE_ANALYSIS_TIME_MS
      );
      if (analysis?.error) {
        return { accepted: false, reason: "engine_unavailable", error: analysis.error };
      }
      const topMoveUcis = analysis.lines
        .map((l) => (l.pv || "").split(" ")[0])
        .filter((m) => m.length >= 4);

      if (topMoveUcis.some((m) => m === studentUci)) {
        return { accepted: true, reason: "top_multipv" };
      }
    } catch {
      // fall through to reject
    }
  }

  return { accepted: false, reason: "not_in_multipv" };
}
