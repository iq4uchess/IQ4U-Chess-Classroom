// Mirrors functions/src/shared.js RETENTION_MS (48-hour policy, restored
// 2026-12-13; RTDB_RETENTION_MS env override wins when set). Kept local so
// this pure summarizer stays importable without Firebase dependencies.
const RETENTION_MS = (() => {
  const parsed = Number(globalThis.process?.env?.RTDB_RETENTION_MS);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 48 * 60 * 60 * 1000;
})();

const SUMMARY_FIELDS = [
  "fen", "drawings", "lastMove", "lastSan", "lastUci", "page", "roomId",
  "source", "adminAction", "updatedAt", "email", "label", "gameId", "puzzlesCount",
  "incorrectCount", "rating", "balance"
];

function timestampNumber(value) {
  if (typeof value === "number") return value;
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
  return Number(value || 0) || 0;
}

export function summarizeAdminStudent(uid, source = {}) {
  const summary = { uid: String(uid || "") };
  for (const field of SUMMARY_FIELDS) {
    if (source[field] !== undefined) summary[field] = source[field];
  }
  summary.updatedAt = timestampNumber(source.updatedAt);
  if (source.state?.fen && !summary.fen) summary.fen = source.state.fen;
  if (source.playTraining?.adminScore || source.playTraining?.session) {
    summary.playTraining = { adminScore: source.playTraining.adminScore || null };
    const session = source.playTraining.session;
    if (session && typeof session === "object") {
      summary.playTraining.session = {
        enabled: session.enabled === true,
        scoreOnly: session.scoreOnly === true,
        opportunityValidationEnabled: session.opportunityValidationEnabled === true,
        studentOpportunityDetectionEnabled: session.studentOpportunityDetectionEnabled === true,
        trainingColor: session.trainingColor === "white" || session.trainingColor === "black" ? session.trainingColor : null,
        gameId: session.gameId || null,
        roomId: session.roomId || null,
        level: session.level || null,
        originalFen: session.originalFen || null,
        phase: session.phase || null,
        stageLabel: String(session.stageLabel || "").slice(0, 128),
        topic: String(session.topic || "").slice(0, 64),
        status: String(session.status || "").slice(0, 32),
        updatedAt: timestampNumber(session.updatedAt),
        opportunities: Array.isArray(session.opportunities)
          ? session.opportunities.map((opportunity) => ({
              id: opportunity?.id || "",
              name: opportunity?.name || ""
            }))
          : [],
        submissions: Array.isArray(session.submissions)
          ? session.submissions.map((submission) => ({
              submissionId: submission?.submissionId || null,
              topicId: submission?.topicId || null,
              opportunityName: submission?.opportunityName || null,
              from: submission?.from || null,
              to: submission?.to || null,
              promotion: submission?.promotion || null,
              san: submission?.san || null,
              attemptedSan: submission?.attemptedSan || null,
              chessLegal: submission?.chessLegal ?? null,
              resultStatus: submission?.resultStatus || null
            }))
          : [],
        engineAnalysis: session.engineAnalysis || null,
        scores: session.scores || null,
        scoresByPly: session.scoresByPly || null,
        turnKey: session.turnKey || null,
        currentOpportunity: session.currentOpportunity || null,
        decisionMove: session.decisionMove || null,
        decisionCandidate: session.decisionCandidate || null,
        decisionTurnKey: session.decisionTurnKey || null,
        decisionOriginalFen: session.decisionOriginalFen || null
      };
    }
  }
  return summary;
}

function countSavedMoves(game = {}) {
  if (Number.isInteger(game.legalPlies) && game.legalPlies >= 0) return game.legalPlies;
  if (typeof game.moves === "string") return game.moves.trim() ? game.moves.trim().split(/\s+/).filter(Boolean).length : 0;
  if (Array.isArray(game.moves)) return game.moves.filter(Boolean).length;
  return Array.isArray(game.moveHistory)
    ? game.moveHistory.length
    : Object.keys(game.moveHistory || {}).length;
}

export function summarizeAdminSavedGame(uid, gameId, game = {}, fallbackUpdatedAt = 0, fallbackEmail = "", fallbackLabel = "") {
  const moveCount = countSavedMoves(game);
  if (!game.fen || moveCount === 0) return null;
  const email = game.email || fallbackEmail || "";
  const label = game.label || fallbackLabel || "";
  const status = game.status || (game.finished ? "finished" : "left");
  const finished = game.finished === true || game.status === "finished";
  const trustedRetentionAt = timestampNumber(game.retentionLifecycleAt);
  const completedAt = timestampNumber(game.completedAt);
  const leftAt = timestampNumber(game.leftAt);
  const explicitExpiresAt = timestampNumber(game.expiresAt);
  const migrationAt = game.retentionMigrationVersion === 1 ? timestampNumber(game.retentionMigrationAt) : 0;
  let reviewBaseAt = 0;
  let reviewExpiresAt = null;
  if (status === "active" && !finished) {
    // Active games are always resumable/reviewable while within their 48h activity window.
    reviewExpiresAt = null;
  } else if (explicitExpiresAt > 0) {
    reviewExpiresAt = explicitExpiresAt;
  } else if (finished) {
    reviewBaseAt = (trustedRetentionAt && completedAt)
      ? Math.max(trustedRetentionAt, completedAt)
      : (trustedRetentionAt || completedAt || migrationAt);
    reviewExpiresAt = reviewBaseAt > 0 ? reviewBaseAt + RETENTION_MS : null;
  } else if (status === "left") {
    const startedAt = timestampNumber(game.startedAt);
    const activityAt = timestampNumber(leftAt || trustedRetentionAt || migrationAt || game.updatedAt || fallbackUpdatedAt);
    reviewBaseAt = activityAt && (!startedAt || activityAt >= startedAt) ? activityAt : startedAt;
    reviewExpiresAt = reviewBaseAt > 0 ? reviewBaseAt + RETENTION_MS : null;
  }
  return {
    uid: String(uid || ""),
    gameId: String(gameId || "latest"),
    fen: game.fen,
    startingFen: game.startingFen || null,
    ...(game.trainingColor === "white" || game.trainingColor === "black" ? { trainingColor: game.trainingColor } : {}),
    finished,
    status,
    result: game.result || null,
    roomId: game.roomId || null,
    moveCount,
    ...(email ? { email: String(email).slice(0, 254) } : {}),
    ...(label ? { label: String(label).slice(0, 120) } : {}),
    updatedAt: timestampNumber(game.updatedAt || fallbackUpdatedAt),
    reviewExpiresAt
  };
}

export function summarizeAdminSavedGames(uid, source = {}) {
  const summaries = {};
  for (const [gameId, game] of Object.entries(source.savedPlayGames || {})) {
    const summary = summarizeAdminSavedGame(uid, gameId, game, source.updatedAt, source.email, source.label);
    if (summary) summaries[gameId] = summary;
  }
  const latest = source.savedPlay;
  if (latest) {
    const gameId = String(latest.gameId || "latest");
    if (!summaries[gameId]) {
      const summary = summarizeAdminSavedGame(uid, gameId, latest, source.updatedAt, source.email, source.label);
      if (summary) summaries[gameId] = summary;
    }
  }
  return summaries;
}

export function buildAdminWatchIndexUpdates(uid, source) {
  if (!source || typeof source !== "object") {
    return {
      [`adminWatchIndex/students/${uid}`]: null,
      [`adminWatchIndex/savedGames/${uid}`]: null
    };
  }
  return {
    [`adminWatchIndex/students/${uid}`]: summarizeAdminStudent(uid, source),
    [`adminWatchIndex/savedGames/${uid}`]: summarizeAdminSavedGames(uid, source)
  };
}

/** Live-board writes must not rescan every saved archive beneath the student. */
export function buildAdminStudentIndexUpdates(uid, source) {
  return {
    [`adminWatchIndex/students/${uid}`]: source && typeof source === "object"
      ? summarizeAdminStudent(uid, source)
      : null
  };
}
